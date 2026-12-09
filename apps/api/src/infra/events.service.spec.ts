import {describe, expect, it, vi} from 'vitest';
import type {AuthUser} from '@ec-desk/shared';
import {EventsService} from './events.service';
import type {PrismaService} from './prisma.service';
import {workspaceKeys} from './workspace-revisions';

describe('工作台通知', () => {
  it('没有读权限时不订阅；财务权限仅订阅所覆盖机构的订单', () => {
    const user = {side: 'desk', roleCode: 'custom:finance', permissions: ['finance:read'], dataScope: 'covered_orgs',
      coveredOrgIds: ['org-a'], canViewInternalPrice: true} as AuthUser;
    expect([...workspaceKeys(user)]).toEqual([[JSON.stringify(['order', 'finance', 'org-a']), 'order']]);
    expect(workspaceKeys({...user, canViewInternalPrice: false}).size).toBe(0);
  });

  it('合并版本跳跃，读取失败时重试，并在权限变化后停止分发', async () => {
    vi.useFakeTimers();
    const versions = new Map<string, bigint>();
    const findMany = vi.fn(async ({where}: {where: {key: {in: string[]}}}) =>
      where.key.in.flatMap((key) => versions.has(key) ? [{key, revision: versions.get(key)}] : []),
    );
    const service = new EventsService({workspaceRevision: {findMany}} as unknown as PrismaService);
    const keys = workspaceKeys({
      side: 'buyer', orgId: 'org-a', roleCode: 'custom:rfq', permissions: ['rfq:read'],
      linkedEndClientId: 'client-a', dataScope: 'self',
    } as AuthUser);
    const k = JSON.stringify(['rfq', 'client', 'org-a', 'client-a']);
    expect([...keys.keys()]).toEqual([k]);
    const authorize = vi.fn(async () => keys);
    const next = vi.fn();
    const complete = vi.fn();
    try {
      service.subscribe(keys, authorize).subscribe({next, complete});
      await vi.advanceTimersByTimeAsync(0);
      expect(next).toHaveBeenLastCalledWith({data: {type: 'workspace.ready', domains: ['rfq']}});
      versions.set(k, 3n);
      findMany.mockRejectedValueOnce(new Error('database temporarily unavailable'));
      await vi.advanceTimersByTimeAsync(1500);
      expect(next).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1500);
      expect(next).toHaveBeenLastCalledWith({data: {type: 'workspace.changed', domains: ['rfq']}});
      await vi.advanceTimersByTimeAsync(1500);
      expect(next).toHaveBeenCalledTimes(2);
      versions.set(k, 4n);
      authorize.mockResolvedValue(new Map());
      await vi.advanceTimersByTimeAsync(1500);
      expect(next).toHaveBeenCalledTimes(2);
      expect(complete).toHaveBeenCalledOnce();
      const polls = findMany.mock.calls.length;
      await vi.advanceTimersByTimeAsync(3000);
      expect(findMany).toHaveBeenCalledTimes(polls);
    } finally {
      service.onModuleDestroy();
      vi.useRealTimers();
    }
  });
});
