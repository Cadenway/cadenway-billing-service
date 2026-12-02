/**
 * Tells whether a source event falls inside the metric's current measurement. The contract
 * (`BillingMonthlyUsage.used`, contracts 0.53.0) leaves out of `used` the units before
 * `measuredSince` when that instant falls inside the month, so an event is counted only when its
 * counted instant (`windowStart` or `occurredAt`) is at or after the start.
 */
export function isMeasured(countedAt: Date, measuredSince: Date): boolean {
  return countedAt.getTime() >= measuredSince.getTime();
}
