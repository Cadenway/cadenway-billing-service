import { describe, expect, it, vi } from 'vitest';

import type { OrganizationRowsEraser } from '../../../../ports/outbound/billing/rows/organization-rows-eraser.port.js';
import { EraseDeletedOrganization } from './erase-deleted-organization.use-case.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const erasureKey = '019b7a10-2b3c-7d4e-8f5a-6b7c8d9e0f23';

function eraser(
  owner: OrganizationRowsEraser['owner'],
  results: readonly ('more' | 'done' | 'deferred')[],
  calls: string[],
): OrganizationRowsEraser {
  let index = 0;
  return {
    owner,
    erase: () => {
      calls.push(owner);
      const result = results[Math.min(index, results.length - 1)] ?? 'done';
      index += 1;
      return Promise.resolve(result);
    },
  };
}

describe('EraseDeletedOrganization', () => {
  it('cancels the subscription, keeps the customer, then erases every module in order', async () => {
    const calls: string[] = [];
    const cancel = vi.fn(() => {
      calls.push('cancel');
      return Promise.resolve({ status: 'cancelled' as const, customerId: 'cus_atelier_nord' });
    });
    const recordStripeCustomer = vi.fn(() => {
      calls.push('customer');
      return Promise.resolve();
    });
    const complete = vi.fn(() => {
      calls.push('complete');
      return Promise.resolve();
    });

    await expect(
      new EraseDeletedOrganization({ cancel }, { recordStripeCustomer, complete }, [
        eraser('payments', ['more', 'done'], calls),
        eraser('usage', ['done'], calls),
        eraser('sales', ['done'], calls),
        eraser('platform', ['done'], calls),
      ]).execute({ organizationId: atelierNordId, erasureKey }),
    ).resolves.toBe('erased');
    expect(cancel).toHaveBeenCalledExactlyOnceWith(atelierNordId, erasureKey);
    expect(recordStripeCustomer).toHaveBeenCalledExactlyOnceWith(atelierNordId, 'cus_atelier_nord');
    expect(calls).toEqual([
      'cancel',
      'customer',
      'payments',
      'payments',
      'usage',
      'sales',
      'platform',
      'complete',
    ]);
  });

  it('erases nothing while the cancellation is deferred, but keeps the customer already read', async () => {
    const calls: string[] = [];
    const recordStripeCustomer = vi.fn(() => Promise.resolve());
    const complete = vi.fn(() => Promise.resolve());

    await expect(
      new EraseDeletedOrganization(
        {
          cancel: () =>
            Promise.resolve({ status: 'deferred' as const, customerId: 'cus_atelier_nord' }),
        },
        { recordStripeCustomer, complete },
        [eraser('payments', ['done'], calls)],
      ).execute({ organizationId: atelierNordId, erasureKey }),
    ).resolves.toBe('deferred');
    expect(recordStripeCustomer).toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
    expect(complete).not.toHaveBeenCalled();
  });

  it('stops at a deferred module and completes only on a later attempt', async () => {
    const calls: string[] = [];
    const complete = vi.fn(() => Promise.resolve());
    const payments = eraser('payments', ['deferred', 'done'], calls);
    const erase = new EraseDeletedOrganization(
      { cancel: () => Promise.resolve({ status: 'unbound' as const, customerId: null }) },
      { recordStripeCustomer: () => Promise.resolve(), complete },
      [payments, eraser('usage', ['done'], calls)],
    );

    await expect(erase.execute({ organizationId: atelierNordId, erasureKey })).resolves.toBe(
      'deferred',
    );
    expect(calls).toEqual(['payments']);
    await expect(erase.execute({ organizationId: atelierNordId, erasureKey })).resolves.toBe(
      'erased',
    );
    expect(complete).toHaveBeenCalledOnce();
  });
});
