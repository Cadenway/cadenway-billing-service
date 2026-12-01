/** Days during which an organization's sales request answers every new one. */
export const salesRequestWindowDays = 7;

/** Days Billing keeps the message and addresses of a request after its event was published. */
export const salesRequestRetentionDays = 30;

/**
 * Whether a request submitted at `submittedAt` still answers a new one at `now`: the 7-day rule
 * of `submitBillingSalesRequestInternal`, which publishes nothing for a repeat request.
 */
export function isWithinSalesRequestWindow(submittedAt: Date, now: Date): boolean {
  return now.getTime() - submittedAt.getTime() < salesRequestWindowDays * 24 * 60 * 60 * 1_000;
}
