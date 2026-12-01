/** The answer of the scheduled return to Free, as the Payments mutation protocol gives it. */
export type PlanChangeResult =
  | {
      readonly status: 'response';
      readonly response:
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
    }
  | { readonly status: 'key-reused' | 'in-progress' | 'change-in-progress' | 'unavailable' }
  | { readonly status: 'version-mismatch'; readonly version: number };
