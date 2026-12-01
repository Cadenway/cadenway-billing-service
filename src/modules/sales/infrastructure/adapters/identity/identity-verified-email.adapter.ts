import {
  GetVerifiedEmailInternalParams,
  GetVerifiedEmailInternalResponse,
} from '@cadenway/contracts/validators/internal/identity-service';
import { MAX_CALL_TIMEOUT_MS, remainingBudgetMs } from '@cadenway/nest-common';
import type { InternalHttpClient } from '@cadenway/nest-common';
import { assertNoActiveTransaction } from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { VerifiedEmailReader } from '../../../application/ports/outbound/identity/users/verified-email-reader.port.js';

const maxResponseBytes = 4_096;
const notFound = z.object({ code: z.literal('user.not-found') });

/**
 * Reads the requester's verified address with the signed `getVerifiedEmailInternal` operation,
 * as issuer and system actor `billing-service` without organization. The address is used for
 * the restricted event only and is never logged; no result is cached.
 */
export function createIdentityVerifiedEmailReader(
  client: Pick<InternalHttpClient, 'fetch'>,
): VerifiedEmailReader {
  return {
    async read(userId) {
      assertNoActiveTransaction();
      const params = GetVerifiedEmailInternalParams.parse({ userId });
      const timeoutMs = Math.floor(Math.min(MAX_CALL_TIMEOUT_MS, remainingBudgetMs() ?? Infinity));
      if (timeoutMs <= 0) throw unavailable();
      const response = await client.fetch(
        `/internal/v1/users/${encodeURIComponent(params.userId)}/verified-email`,
        {
          claims: { actor: { type: 'system', id: 'billing-service' }, organizationId: null },
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
          streamTimeoutMs: timeoutMs,
          idempotent: true,
        },
      );
      const size = response.headers.get('content-length');
      if (size !== null && (!/^\d+$/u.test(size) || Number(size) > maxResponseBytes)) {
        void response.body?.cancel().catch(() => undefined);
        throw unavailable();
      }
      const text = await response.text();
      if (text.length > maxResponseBytes) throw unavailable();
      const body: unknown = text.length === 0 ? null : JSON.parse(text);
      if (response.status === 404 && notFound.safeParse(body).success) return null;
      if (response.status !== 200) throw unavailable();
      const verified = GetVerifiedEmailInternalResponse.safeParse(body);
      if (!verified.success) throw unavailable();
      return verified.data.email;
    },
  };
}

function unavailable(): Error {
  return new Error('Identity cannot answer the verified address.');
}
