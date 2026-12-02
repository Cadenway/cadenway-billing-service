/** First pause after a deferred erasure attempt. */
const firstDelayMs = 30_000;

/** Longest pause between two erasure attempts of an organization. */
const longestDelayMs = 60 * 60 * 1_000;

/**
 * Pause before the next erasure attempt of a deleted organization after `attempts` deferred or
 * failed ones: 30 seconds doubling up to one hour. The erasure is never abandoned: the contract
 * (`organization.deleted.v1`, `asyncapi/organization-service.yaml`) requires Billing to erase its
 * rows of the organization in resumable batches, so a Stripe or database outage only delays it.
 */
export function erasureRetryDelayMs(attempts: number): number {
  if (!Number.isSafeInteger(attempts) || attempts < 1) return firstDelayMs;
  const exponent = Math.min(attempts - 1, 20);
  return Math.min(firstDelayMs * 2 ** exponent, longestDelayMs);
}
