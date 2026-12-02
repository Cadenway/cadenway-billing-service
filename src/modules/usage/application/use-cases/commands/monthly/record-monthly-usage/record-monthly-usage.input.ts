import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** One source event's contribution to a monthly counter. */
export interface RecordMonthlyUsageInput {
  // #region Properties
  /** Organization of the verified event context. */
  readonly organizationId: string;

  /** Counted metric. */
  readonly metric: MonthlyMetric;

  /** Instant whose UTC month receives the units: `windowStart` or `occurredAt`. */
  readonly countedAt: Date;

  /** Units the event adds, a positive safe integer. */
  readonly units: number;
  // #endregion
}
