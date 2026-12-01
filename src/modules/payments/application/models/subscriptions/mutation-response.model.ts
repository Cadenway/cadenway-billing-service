/**
 * The answer to an owner's subscription request, stored with its idempotency record and replayed
 * for 24 hours: a success with the record version and body, or a problem with its stable code.
 */
export type MutationResponse =
  | {
      readonly kind: 'ok';
      readonly status: 200 | 202 | 204;
      readonly version: number;
      readonly body: unknown;
    }
  | {
      readonly kind: 'problem';
      readonly status: 409 | 503;
      readonly code: string;
      readonly details?: Readonly<Record<string, number>>;
    };
