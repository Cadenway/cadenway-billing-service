import type { SalesRequestKey } from '../../../../models/requests/sales-request-key.model.js';
import type { SalesRequestReceipt } from '../../../../models/requests/sales-request-receipt.model.js';
import type { SalesRequestRecord } from '../../../../models/requests/sales-request-record.model.js';
import type { SalesRequestResult } from '../../../../models/requests/sales-request-result.model.js';

/** Tenant transactions of a sales request; none is held over another service's call. */
export interface SalesRequestUnitOfWork {
  // #region Properties
  /**
   * Checks the idempotency record first: a final answer replays, another body is a reused key,
   * a running request is in progress. A new key then answers the organization's request of the
   * last 7 days, stored for the key, or holds the key with a short lease (`open`).
   */
  readonly begin: (
    key: SalesRequestKey,
  ) => Promise<
    | { readonly status: 'replay'; readonly result: SalesRequestResult }
    | { readonly status: 'key-reused' | 'in-progress' }
    | { readonly status: 'open'; readonly lease: string }
  >;

  /**
   * Checks the 7-day rule again under the organization's lock, then records the request, its
   * restricted outbox event and the answer for the key in one transaction, only while lease`n   * still holds the key unexpired; otherwise it throws and records nothing.
   */
  readonly record: (
    key: SalesRequestKey,
    lease: string,
    record: SalesRequestRecord,
  ) => Promise<SalesRequestReceipt>;

  /** Stores a final refusal for the key while lease still holds it. */
  readonly refuse: (
    key: SalesRequestKey,
    lease: string,
    result: SalesRequestResult,
  ) => Promise<void>;

  /** Releases a held key after an unavailable dependency, so a retry starts again. */
  readonly release: (key: SalesRequestKey, lease: string) => Promise<void>;
  // #endregion
}
