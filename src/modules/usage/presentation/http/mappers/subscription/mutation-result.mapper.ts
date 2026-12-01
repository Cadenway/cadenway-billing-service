import { principalOf, ProblemException } from '@cadenway/nest-common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import type { PlanChangeResult } from '../../../../application/models/subscription/plan-change-result.model.js';

/** The owner and the two headers every subscription mutation requires. */
export interface MutationHeaders {
  // #region Properties
  /** Account id of the user actor. */
  readonly actorId: string;

  /** Client-chosen `Idempotency-Key`. */
  readonly idempotencyKey: string;

  /** Record version of `If-Match`. */
  readonly ifMatch: number;
  // #endregion
}

/**
 * Reads the user actor and validates exactly one `If-Match` and one `Idempotency-Key` with the
 * contract's header schema; a missing or malformed header answers `400 request.invalid`.
 */
export function mutationHeaders(
  request: Request,
  schema: z.ZodType<{ readonly 'If-Match': string; readonly 'Idempotency-Key': string }>,
): MutationHeaders {
  const principal = principalOf(request);
  if (principal === undefined) {
    throw new ProblemException({ status: 401, code: 'auth.token-missing' });
  }
  if (principal.actor.type !== 'user' || principal.actor.id === null) {
    throw new ProblemException({ status: 403, code: 'auth.actor-not-allowed' });
  }
  const single = (name: string): string | undefined => {
    const values = request.headersDistinct[name];
    return values?.length === 1 ? values[0] : undefined;
  };
  const headers = schema.safeParse({
    'If-Match': single('if-match'),
    'Idempotency-Key': single('idempotency-key'),
  });
  if (!headers.success) {
    throw new ProblemException({
      status: 400,
      code: 'request.invalid',
      details: {
        issues: headers.error.issues.map((issue) => ({
          in: 'header',
          path: String(issue.path[0] ?? ''),
          code: issue.code,
        })),
      },
    });
  }
  const version = Number(headers.data['If-Match'].slice(1, -1));
  if (!Number.isSafeInteger(version)) {
    throw new ProblemException({ status: 400, code: 'request.invalid' });
  }
  return {
    actorId: principal.actor.id,
    idempotencyKey: headers.data['Idempotency-Key'],
    ifMatch: version,
  };
}

/**
 * Maps a mutation result to the contract: the stored success with its `ETag` and status, or the
 * problem with its stable code (`409`, `412` with `details.version`, `422`, `503`).
 */
export function sendMutationResult(result: PlanChangeResult, response: Response): unknown {
  switch (result.status) {
    case 'response': {
      const stored = result.response;
      if (stored.kind === 'problem') {
        throw new ProblemException({
          status: stored.status,
          code: stored.code,
          ...(stored.details === undefined ? {} : { details: stored.details }),
        });
      }
      response.setHeader('ETag', `"${String(stored.version)}"`);
      response.status(stored.status);
      return stored.status === 204 ? undefined : stored.body;
    }
    case 'version-mismatch':
      throw new ProblemException({
        status: 412,
        code: 'request.version-mismatch',
        details: { version: result.version },
      });
    case 'key-reused':
      throw new ProblemException({ status: 422, code: 'idempotency.key-reused' });
    case 'in-progress':
      throw new ProblemException({ status: 409, code: 'idempotency.request-in-progress' });
    case 'change-in-progress':
      throw new ProblemException({ status: 409, code: 'billing.subscription-change-in-progress' });
    case 'unavailable':
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
  }
}
