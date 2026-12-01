import { describe, expect, it, vi } from 'vitest';

import type { PlanChangeScheduler } from '../../../../ports/outbound/billing/subscription/plan-change-scheduler.port.js';
import type { ActiveUsageReader } from '../../../../ports/outbound/persistence/usage/active-usage-reader.port.js';
import { ScheduleReturnToFree } from './schedule-return-to-free.use-case.js';

const input = {
  organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
  actorId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  idempotencyKey: 'free-return',
  ifMatch: 7,
};
const replay = {
  status: 'response',
  response: { kind: 'ok', status: 200, version: 8, body: {} },
} as const;

describe('ScheduleReturnToFree', () => {
  it('replays a known key without reading usage, even while the baseline is unavailable', async () => {
    const read = vi.fn<ActiveUsageReader['read']>().mockResolvedValue(null);
    const usage: ActiveUsageReader = { read };
    const scheduler: PlanChangeScheduler = { schedule: vi.fn().mockResolvedValue(replay) };

    await expect(new ScheduleReturnToFree(usage, scheduler).execute(input)).resolves.toBe(replay);
    expect(read).not.toHaveBeenCalled();
  });

  it('reads the measured storage when Payments prepares a new key', async () => {
    const usage: ActiveUsageReader = {
      read: vi.fn().mockResolvedValue({ seats: 8, guests: 1, storageBytes: 1_200_000_000 }),
    };
    const scheduler: PlanChangeScheduler = {
      schedule: vi.fn<PlanChangeScheduler['schedule']>(async (request) => {
        await expect(request.readStorageBytesUsed()).resolves.toBe(1_200_000_000);
        return replay;
      }),
    };

    await new ScheduleReturnToFree(usage, scheduler).execute(input);
    expect(scheduler.schedule).toHaveBeenCalledWith(
      expect.objectContaining({ plan: 'free', idempotencyKey: 'free-return' }),
    );
  });
});
