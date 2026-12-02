import {
  eventSchemas,
  QUOTA_THRESHOLD_REACHED_V1,
  QUOTA_THRESHOLD_REACHED_V2,
  quotaThresholdReachedV1Schema,
  quotaThresholdReachedV2Schema,
} from '@cadenway/contracts/events/billing-service';
import type { DatabaseSchema, TransactionScope } from '@cadenway/nest-common/database';
import type { OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';
import { describe, expect, it, vi } from 'vitest';

import { QuotaThresholdOutbox } from './quota-threshold-outbox.adapter.js';

const organizationId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const assigned = {
  id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d40',
  occurredAt: '2026-11-20T14:08:00Z',
};
const crossing = { metric: 'seats', thresholdPercent: 80, used: 4, limit: 5 } as const;

function fixture(v2Enabled = false) {
  const append = vi.fn<OutboxWriter['append']>().mockResolvedValue(assigned);
  const scope = {
    kind: 'tenant',
    organizationId,
    client: { query: vi.fn() },
    get db(): never {
      throw new Error('The writer owns the transaction queries.');
    },
  } satisfies TransactionScope<DatabaseSchema>;
  return { append, scope, outbox: new QuotaThresholdOutbox({ append }, v2Enabled) };
}

describe('quota threshold outbox', () => {
  it('uses the supplied scope and the published system actor envelope', async () => {
    const { append, scope, outbox } = fixture();
    await outbox.append(scope, organizationId, 4, crossing);

    const write = append.mock.calls[0];
    expect(write?.[0]).toBe(scope);
    expect(write?.[1]).toBe(eventSchemas);
    expect(write?.[2]).toBe(QUOTA_THRESHOLD_REACHED_V1);
    expect(quotaThresholdReachedV1Schema.parse({ ...write?.[3], ...assigned })).toEqual({
      ...assigned,
      ...crossing,
      organizationId,
      actor: { type: 'system', id: 'billing-service' },
      version: 4,
    });
  });

  it('refuses a different tenant before appending a quota event', async () => {
    const { append, scope, outbox } = fixture();
    await expect(
      outbox.append(scope, '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30', 4, crossing),
    ).rejects.toThrow('Quota threshold events require the organization transaction.');
    expect(append).not.toHaveBeenCalled();
  });

  it('propagates the append failure to the enclosing projection transaction', async () => {
    const { append, scope, outbox } = fixture();
    const failure = new Error('Outbox write failed.');
    append.mockRejectedValueOnce(failure);
    await expect(outbox.append(scope, organizationId, 4, crossing)).rejects.toBe(failure);
  });
  it('appends v1 only while threshold v2 is disabled', async () => {
    const { append, scope, outbox } = fixture();
    await outbox.append(scope, organizationId, 4, crossing);

    expect(append).toHaveBeenCalledOnce();
  });

  it('appends the v2 twin of a seat crossing in the same transaction with the same values', async () => {
    const { append, scope, outbox } = fixture(true);
    await outbox.append(scope, organizationId, 4, crossing);

    expect(append).toHaveBeenCalledTimes(2);
    const [v1, v2] = append.mock.calls;
    expect(v1?.[2]).toBe(QUOTA_THRESHOLD_REACHED_V1);
    expect(v2?.[0]).toBe(scope);
    expect(v2?.[2]).toBe(QUOTA_THRESHOLD_REACHED_V2);
    expect(quotaThresholdReachedV2Schema.parse({ ...v2?.[3], ...assigned })).toEqual({
      ...assigned,
      ...crossing,
      organizationId,
      actor: { type: 'system', id: 'billing-service' },
      version: 4,
      periodStart: null,
    });
  });

  it('appends a monthly crossing as v2 only, with the start of its month', async () => {
    const { append, scope, outbox } = fixture(true);
    await outbox.appendMonthly(scope, organizationId, 1, {
      metric: 'automation-runs',
      used: 8_000,
      limit: 10_000,
      thresholdPercent: 80,
      periodStart: new Date('2026-12-01T00:00:00Z'),
    });

    expect(append).toHaveBeenCalledOnce();
    expect(append.mock.calls[0]?.[2]).toBe(QUOTA_THRESHOLD_REACHED_V2);
    expect(
      quotaThresholdReachedV2Schema.parse({ ...append.mock.calls[0]?.[3], ...assigned }),
    ).toMatchObject({
      metric: 'automation-runs',
      version: 1,
      used: 8_000,
      limit: 10_000,
      periodStart: '2026-12-01T00:00:00.000Z',
    });
  });

  it('refuses a monthly crossing outside its organization transaction', async () => {
    const { append, scope, outbox } = fixture(true);
    await expect(
      outbox.appendMonthly(scope, '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30', 1, {
        metric: 'api-calls',
        used: 8_000,
        limit: 10_000,
        thresholdPercent: 80,
        periodStart: new Date('2026-12-01T00:00:00Z'),
      }),
    ).rejects.toThrow('Quota threshold events require the organization transaction.');
    expect(append).not.toHaveBeenCalled();
  });
});
