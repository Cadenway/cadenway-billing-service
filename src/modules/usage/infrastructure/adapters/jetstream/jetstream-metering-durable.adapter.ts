import type { EventConsumers } from '@cadenway/nest-messaging';

import type { MeteringDurableReader } from '../../../application/ports/outbound/messaging/monthly/metering-durable-reader.port.js';
import type { MonthlyMetric } from '../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** Default time a confirmed durable identity is reused, bounding broker calls on reads. */
export const meteringDurableCheckMs = 30_000;

/**
 * Reads the broker creation time of each metric's registered durable through the kit, and reuses a
 * confirmed identity for a bounded time per metric. A failed or unconfirmed read is not cached.
 */
export class JetStreamMeteringDurableAdapter implements MeteringDurableReader {
  // #region Properties
  /** Last confirmed identity and its expiry, per metric. */
  private readonly confirmed = new Map<MonthlyMetric, { identity: string; expiresAt: number }>();
  // #endregion

  // #region Constructor
  /** Receives the kit consumers, the local handler name of each metric, the lifetime and a clock. */
  public constructor(
    private readonly consumers: Pick<EventConsumers, 'readProgress'>,
    private readonly handlers: Readonly<Record<MonthlyMetric, string>>,
    private readonly ttlMs: number = meteringDurableCheckMs,
    private readonly now: () => number = Date.now,
  ) {}
  // #endregion

  // #region Methods
  /** Returns the cached or freshly confirmed identity, or null when the broker cannot confirm it. */
  public async read(metric: MonthlyMetric): Promise<string | null> {
    const cached = this.confirmed.get(metric);
    if (cached !== undefined && cached.expiresAt > this.now()) return cached.identity;
    const handler = this.handlers[metric];
    try {
      const progress = await this.consumers.readProgress([handler]);
      const durable = progress?.consumers.find((consumer) => consumer.handler === handler);
      if (durable === undefined) return null;
      this.confirmed.set(metric, {
        identity: durable.createdAt,
        expiresAt: this.now() + this.ttlMs,
      });
      return durable.createdAt;
    } catch {
      return null;
    }
  }
  // #endregion
}
