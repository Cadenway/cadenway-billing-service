import type { MutationClaim } from './mutation-claim.model.js';
import type { MutationResponse } from './mutation-response.model.js';

/** Result of checking the idempotency record and reserving the subscription record. */
export type MutationReservation =
  | { readonly status: 'replay'; readonly response: MutationResponse }
  | { readonly status: 'key-reused' | 'in-progress' | 'change-in-progress' | 'unavailable' }
  | { readonly status: 'version-mismatch'; readonly version: number }
  | { readonly status: 'claimed'; readonly claim: MutationClaim };
