import type { SalesRequestReceipt } from './sales-request-receipt.model.js';

/** The answer to a sales request, stored with its key and replayed for 24 hours when final. */
export type SalesRequestResult =
  | { readonly status: 'accepted'; readonly receipt: SalesRequestReceipt }
  | {
      readonly status: 'contact-email-required' | 'key-reused' | 'in-progress' | 'unavailable';
    };
