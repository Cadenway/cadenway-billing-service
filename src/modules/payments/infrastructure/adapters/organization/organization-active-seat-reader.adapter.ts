import { GetBillingActiveSeatCountInternalResponse } from '@cadenway/contracts/validators/internal/organization-service';
import { MAX_CALL_TIMEOUT_MS, remainingBudgetMs } from '@cadenway/nest-common';
import type { InternalHttpClient } from '@cadenway/nest-common';
import { assertNoActiveTransaction } from '@cadenway/nest-common/database';

import type { ActiveSeatReader } from '../../../application/ports/outbound/providers/subscriptions/active-seat-reader.port.js';

const maxCountResponseBytes = 4_096;

/**
 * Reads the active seats from Organization's signed `getBillingActiveSeatCountInternal`
 * operation, within the route budget, outside any Billing transaction. Any failure, an
 * unexpected status, media type or cache policy, or an oversized body answers `null`.
 */
export function createOrganizationActiveSeatReader(
  client: Pick<InternalHttpClient, 'fetch'>,
): ActiveSeatReader {
  return {
    read(organizationId) {
      assertNoActiveTransaction();
      return readCurrentSeats(client, organizationId);
    },
  };
}

async function readCurrentSeats(
  client: Pick<InternalHttpClient, 'fetch'>,
  organizationId: string,
): Promise<number | null> {
  const timeoutMs = Math.floor(Math.min(MAX_CALL_TIMEOUT_MS, remainingBudgetMs() ?? Infinity));
  if (timeoutMs <= 0) return null;
  const deadline = performance.now() + timeoutMs;
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await client.fetch('/internal/v1/billing-active-seats', {
      claims: { actor: { type: 'system', id: 'billing-service' }, organizationId },
      cache: 'no-store',
      redirect: 'error',
      signal,
      streamTimeoutMs: timeoutMs,
      idempotent: false,
    });
    const wire = await readCountBody(response, signal);
    const count = GetBillingActiveSeatCountInternalResponse.safeParse(wire);
    if (!count.success || signal.aborted || performance.now() >= deadline) return null;
    return count.data.activeSeatCount;
  } catch {
    return null;
  }
}

async function readCountBody(response: Response, signal: AbortSignal): Promise<unknown> {
  const { body, headers } = response;
  const mediaType = headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  const cachePolicy = headers
    .get('cache-control')
    ?.split(',')
    .map((directive) => directive.trim().toLowerCase());
  const size = headers.get('content-length');
  if (
    response.status !== 200 ||
    body === null ||
    mediaType !== 'application/json' ||
    cachePolicy?.length !== 2 ||
    !cachePolicy.includes('private') ||
    !cachePolicy.includes('no-store') ||
    (size !== null && (!/^\d+$/u.test(size) || Number(size) > maxCountResponseBytes))
  ) {
    void body?.cancel().catch(() => undefined);
    return null;
  }

  const reader = body.getReader();
  const cancel = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  signal.addEventListener('abort', cancel, { once: true });
  try {
    signal.throwIfAborted();
    for (;;) {
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxCountResponseBytes) return null;
      chunks.push(chunk.value);
    }
    const document: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)),
    );
    return document;
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}
