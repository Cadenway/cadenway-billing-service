import type { MutationResponse } from './mutation-response.model.js';

/** The answer of a subscription mutation request, before HTTP mapping. */
export type MutationResult =
  | { readonly status: 'response'; readonly response: MutationResponse }
  | { readonly status: 'key-reused' | 'in-progress' | 'change-in-progress' | 'unavailable' }
  | { readonly status: 'version-mismatch'; readonly version: number };
