import { describe, expect, it, vi } from 'vitest';

import { JetStreamMeteringDurableAdapter } from './jetstream-metering-durable.adapter.js';

const handlers = { 'api-calls': 'count-api-usage', 'automation-runs': 'count-automation-runs' };

function progress(createdAt: string, handler: string): unknown {
  return { consumers: [{ handler, createdAt }] };
}

describe('JetStreamMeteringDurableAdapter', () => {
  it('reuses a confirmed identity for 30 seconds per metric, then asks the broker again', async () => {
    let now = 1_000_000;
    const readProgress = vi.fn((names: readonly string[]) =>
      Promise.resolve(
        progress(`created-${String(readProgress.mock.calls.length)}`, names[0] ?? ''),
      ),
    );
    const adapter = new JetStreamMeteringDurableAdapter(
      { readProgress } as never,
      handlers,
      30_000,
      () => now,
    );

    await expect(adapter.read('api-calls')).resolves.toBe('created-1');
    now += 29_999;
    await expect(adapter.read('api-calls')).resolves.toBe('created-1');
    await expect(adapter.read('automation-runs')).resolves.toBe('created-2');
    now += 1;
    await expect(adapter.read('api-calls')).resolves.toBe('created-3');
    expect(readProgress.mock.calls).toEqual([
      [['count-api-usage']],
      [['count-automation-runs']],
      [['count-api-usage']],
    ]);
  });

  it('answers null without caching when the broker fails or cannot confirm the durable', async () => {
    const readProgress = vi
      .fn()
      .mockRejectedValueOnce(new Error('broker unavailable'))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(progress('created', 'count-api-usage'));
    const adapter = new JetStreamMeteringDurableAdapter({ readProgress }, handlers);

    await expect(adapter.read('api-calls')).resolves.toBeNull();
    await expect(adapter.read('api-calls')).resolves.toBeNull();
    await expect(adapter.read('api-calls')).resolves.toBe('created');
    expect(readProgress).toHaveBeenCalledTimes(3);
  });
});
