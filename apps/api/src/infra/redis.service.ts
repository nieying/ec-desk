import {Injectable, OnModuleDestroy} from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis | null;

  constructor() {
    const url = process.env.REDIS_URL;
    if (url) {
      this.client = new Redis(url, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        retryStrategy: () => null,
      });
      this.client.on('error', () => {
        // 允许在无 Redis 环境中安全降级
      });
    } else {
      this.client = null;
    }
  }

  private async ready(): Promise<Redis | null> {
    if (!this.client) return null;
    try {
      if (this.client.status === 'wait') await this.client.connect();
      return this.client;
    } catch {
      return null;
    }
  }

  async ping(): Promise<boolean> {
    const c = await this.ready();
    if (!c) return false;
    try {
      return (await c.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async incrCounter(key: string): Promise<number> {
    const c = await this.ready();
    if (!c) return 0;
    try {
      return await c.incr(key);
    } catch {
      return 0;
    }
  }

  async get(key: string): Promise<string | null> {
    const c = await this.ready();
    if (!c) return null;
    try {
      return await c.get(key);
    } catch {
      return null;
    }
  }

  async setEx(key: string, ttlSeconds: number, value: string): Promise<void> {
    const c = await this.ready();
    if (!c) return;
    try {
      await c.set(key, value, 'EX', ttlSeconds);
    } catch {
      // safe degrade
    }
  }

  async del(key: string): Promise<void> {
    const c = await this.ready();
    if (!c) return;
    try {
      await c.del(key);
    } catch {
      // safe degrade
    }
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
    }
  }
}
