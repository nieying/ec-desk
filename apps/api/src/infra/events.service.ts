import {Inject, Injectable, Logger, MessageEvent, OnModuleDestroy} from '@nestjs/common';
import {createHash, randomBytes} from 'node:crypto';
import {Observable, type Subscriber} from 'rxjs';
import {PrismaService} from './prisma.service';
import type {WorkspaceDomain} from './workspace-revisions';

type Authorize = () => Promise<Map<string, WorkspaceDomain> | null>;
type Connection = {
  stream: Subscriber<MessageEvent>;
  keys: Map<string, WorkspaceDomain>;
  authorize: Authorize;
  versions?: Map<string, bigint>;
  heartbeatAt: number;
  closeAt: number;
};
const TICKET_TTL = 60_000;
const POLL_INTERVAL = 1500;
const HEARTBEAT_INTERVAL = 25_000;
const MAX_CONNECTION_AGE = 5 * 60_000;
const hash = (ticket: string) => createHash('sha256').update(ticket).digest('hex');

@Injectable()
export class EventsService implements OnModuleDestroy {
  private readonly logger = new Logger(EventsService.name);
  private readonly connections = new Set<Connection>();
  private timer?: ReturnType<typeof setInterval>;
  private polling = false;
  private cleanupAt = 0;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  onModuleDestroy() {
    for (const c of this.connections) c.stream.complete();
    this.stopIfIdle();
  }

  async issueTicket(sessionId: string) {
    const now = Date.now();
    if (now >= this.cleanupAt) {
      this.cleanupAt = now + TICKET_TTL;
      try {
        await this.prisma.workspaceTicket.deleteMany({where: {expiresAt: {lte: new Date(now)}}});
      } catch {
        this.cleanupAt = 0;
        this.logger.warn('未能清理过期工作台票据');
      }
    }
    const ticket = randomBytes(32).toString('base64url');
    await this.prisma.workspaceTicket.create({
      data: {hash: hash(ticket), sessionId, expiresAt: new Date(Date.now() + TICKET_TTL)},
    });
    return {ticket, expiresIn: TICKET_TTL / 1000};
  }

  async consumeTicket(ticket: string): Promise<string | null> {
    if (!/^[\w-]{43}$/.test(ticket)) return null;
    // Prisma 的无时区 DateTime 字段存 UTC。用 UTC 墙上时间，避免 PostgreSQL 会话时区造成误判。
    const rows = await this.prisma.$queryRaw<{sessionId: string}[]>`
      DELETE FROM "WorkspaceTicket" WHERE "hash" = ${hash(ticket)} AND "expiresAt" > timezone('UTC', clock_timestamp())
      RETURNING "sessionId"
    `;
    return rows[0]?.sessionId ?? null;
  }

  subscribe(keys: Map<string, WorkspaceDomain>, authorize: Authorize): Observable<MessageEvent> {
    return new Observable((stream) => {
      const now = Date.now();
      const c = {stream, keys, authorize, heartbeatAt: now + HEARTBEAT_INTERVAL, closeAt: now + MAX_CONNECTION_AGE};
      this.connections.add(c);
      this.timer ??= setInterval(() => void this.poll(), POLL_INTERVAL);
      void this.poll();
      return () => {
        this.connections.delete(c);
        this.stopIfIdle();
      };
    });
  }

  private stopIfIdle() {
    if (!this.connections.size && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private async poll() {
    if (this.polling || !this.connections.size) return;
    this.polling = true;
    try {
      const now = Date.now();
      const live = [...this.connections].filter((c) => {
        if (now >= c.closeAt) c.stream.complete();
        return !c.stream.closed;
      });
      const keys = [...new Set(live.flatMap(c => [...c.keys.keys()]))];
      // 每实例批量读取活跃受众，而不为每个连接单独扫描或重放事件。
      const rows = [];
      for (let i = 0; i < keys.length; i += 1000) {
        rows.push(...await this.prisma.workspaceRevision.findMany({where: {key: {in: keys.slice(i, i + 1000)}}}));
      }
      const versions = new Map(rows.map(row => [row.key, row.revision]));
      // 限制同一轮权限校验并发，防止一次活跃写入打满连接池。
      for (let i = 0; i < live.length; i += 16) {
        const checked = await Promise.allSettled(live.slice(i, i + 16).map(async (c) => {
          if (c.stream.closed) return;
          const next = new Map<string, bigint>();
          const changed = new Set<WorkspaceDomain>();
          for (const [key, domain] of c.keys) {
            const version = versions.get(key) ?? 0n;
            next.set(key, version);
            if (c.versions && c.versions.get(key) !== version) changed.add(domain);
          }
          if (c.versions && !changed.size && now < c.heartbeatAt) return;
          const allowed = await c.authorize();
          if (!allowed || c.keys.size !== allowed.size || [...c.keys.keys()].some(key => !allowed.has(key))) {
            c.stream.complete();
            return;
          }
          if (!c.versions) {
            c.stream.next({data: {type: 'workspace.ready', domains: [...new Set(c.keys.values())]}});
          } else if (changed.size) {
            c.stream.next({data: {type: 'workspace.changed', domains: [...changed]}});
          } else {
            c.stream.next({data: {type: 'ping'}});
          }
          c.versions = next;
          c.heartbeatAt = now + HEARTBEAT_INTERVAL;
        }));
        if (checked.some(result => result.status === 'rejected')) {
          this.logger.warn('未能校验部分工作台订阅权限；下次轮询将重试');
        }
      }
    } catch {
      this.logger.warn('工作台版本轮询失败；下次轮询将重试');
    } finally {
      this.polling = false;
    }
  }
}
