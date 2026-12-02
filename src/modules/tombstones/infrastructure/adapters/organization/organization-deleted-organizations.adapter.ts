import { ListDeletedOrganizationsInternalResponse } from '@cadenway/contracts/validators/internal/organization-service';
import { toProblem, type InternalHttpClient } from '@cadenway/nest-common';
import { assertNoActiveTransaction } from '@cadenway/nest-common/database';

import type { DeletedOrganizationSource } from '../../../application/ports/outbound/organization/deletions/deleted-organization-source.port.js';

/** Budget of one page read, body included. */
const pageTimeoutMs = 10_000;

/** An export page holds at most 100 small tombstones; anything larger is refused unread. */
const maxPageBytes = 256 * 1_024;

/**
 * Reads `listDeletedOrganizationsInternal` of organization-service as the `billing-service`
 * system actor, without organization, role or scopes (the operation refuses an organization-scoped
 * token), outside any Billing transaction. A refused cursor answers `cursor-rejected`; an unexpected
 * status, media type, size or body rejects.
 */
export function createOrganizationDeletedOrganizationsSource(
  client: Pick<InternalHttpClient, 'fetch'>,
): DeletedOrganizationSource {
  return {
    async readPage(cursor, limit) {
      assertNoActiveTransaction();
      const query = new URLSearchParams({ limit: String(limit) });
      if (cursor !== null) query.set('cursor', cursor);
      const signal = AbortSignal.timeout(pageTimeoutMs);
      let response: Response;
      try {
        response = await client.fetch(`/internal/v1/deleted-organizations?${query}`, {
          claims: { actor: { type: 'system', id: 'billing-service' }, organizationId: null },
          cache: 'no-store',
          redirect: 'error',
          signal,
          streamTimeoutMs: pageTimeoutMs,
        });
      } catch (error: unknown) {
        // An invalid cursor answers 400 request.invalid; the scan starts again from the first page.
        const problem = toProblem(error);
        if (cursor !== null && problem.status === 400 && problem.code === 'request.invalid') {
          return 'cursor-rejected';
        }
        throw error;
      }
      const mediaType = response.headers
        .get('content-type')
        ?.split(';', 1)[0]
        ?.trim()
        .toLowerCase();
      const size = response.headers.get('content-length');
      if (
        response.status !== 200 ||
        mediaType !== 'application/json' ||
        (size !== null && (!/^\d+$/u.test(size) || Number(size) > maxPageBytes))
      ) {
        void response.body?.cancel().catch(() => undefined);
        throw new Error('organization-service answered the deletion export unexpectedly.');
      }
      const text = await response.text();
      if (Buffer.byteLength(text, 'utf8') > maxPageBytes) {
        throw new Error('The deletion export page is too large.');
      }
      const page = ListDeletedOrganizationsInternalResponse.parse(JSON.parse(text));
      return {
        items: page.items.map((item) => ({
          organizationId: item.organizationId,
          deletedAt: new Date(item.deletedAt),
        })),
        nextCursor: page.nextCursor,
      };
    },
  };
}
