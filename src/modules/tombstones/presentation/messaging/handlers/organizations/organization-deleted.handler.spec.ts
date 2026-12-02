import { runWithOrganizationContext } from '@cadenway/nest-common';
import type { EventConsumers } from '@cadenway/nest-messaging';
import { describe, expect, it, vi } from 'vitest';

import { OrganizationDeletedHandler } from './organization-deleted.handler.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const deleted = {
  id: '019b7a10-2b3c-7d4e-8f5a-6b7c8d9e0f23',
  occurredAt: '2027-01-01T10:00:05Z',
  organizationId: atelierNordId,
  actor: { type: 'system', id: 'organization-service' },
  version: 6,
  deletionId: '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11',
  deletionSequence: 2,
  ownerUserId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  organization: { name: 'Atelier Nord' },
};

type Subscription = Parameters<EventConsumers['subscribe']>[0];

describe('OrganizationDeletedHandler', () => {
  it('records the tombstone of organization.deleted.v1 in the event tenant', async () => {
    const subscribe = vi.fn<(subscription: Subscription) => Promise<void>>(() => Promise.resolve());
    const record = vi.fn(() => Promise.resolve('recorded' as const));
    const handler = new OrganizationDeletedHandler({ subscribe }, { execute: record }, true);

    await handler.onApplicationBootstrap();
    await expect(handler.registered()).resolves.toBeUndefined();
    const subscription = subscribe.mock.calls[0]?.[0];
    expect(subscription).toMatchObject({
      handler: 'record-organization-deleted',
      event: 'organization.deleted.v1',
      deliverPolicy: 'all',
    });
    const handle = subscription?.handle as (
      payload: unknown,
      context: { readonly signal: AbortSignal },
    ) => Promise<void>;
    await runWithOrganizationContext(
      {
        organizationId: atelierNordId,
        actor: { type: 'system', id: 'organization-service' },
        role: null,
        scopes: [],
      },
      () => handle(deleted, { signal: new AbortController().signal }),
    );
    expect(record).toHaveBeenCalledExactlyOnceWith({
      organizationId: atelierNordId,
      deletedAt: new Date('2027-01-01T10:00:05Z'),
      eventId: deleted.id,
    });
  });

  it('registers no durable while the deletion flag is off', async () => {
    const subscribe = vi.fn(() => Promise.resolve());
    const handler = new OrganizationDeletedHandler(
      { subscribe },
      { execute: () => Promise.resolve('recorded') },
      false,
    );
    await handler.onApplicationBootstrap();
    await expect(handler.registered()).resolves.toBeUndefined();
    expect(subscribe).not.toHaveBeenCalled();
  });
});
