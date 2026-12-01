import { describe, expect, it, vi } from 'vitest';

import type { OrganizationBillingReader } from '../../../../ports/outbound/billing/organizations/organization-billing-reader.port.js';
import type { VerifiedEmailReader } from '../../../../ports/outbound/identity/users/verified-email-reader.port.js';
import type { SalesRequestUnitOfWork } from '../../../../ports/outbound/transactions/requests/sales-request-unit-of-work.port.js';
import { SubmitSalesRequest } from './submit-sales-request.use-case.js';

const input = {
  organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
  actorId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  idempotencyKey: 'sales-1',
  plan: 'enterprise',
} as const;
const receipt = {
  id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d60',
  submittedAt: '2026-11-24T10:15:00.000Z',
};

function store(
  begin: Awaited<ReturnType<SalesRequestUnitOfWork['begin']>>,
): SalesRequestUnitOfWork {
  return {
    begin: vi.fn().mockResolvedValue(begin),
    record: vi.fn().mockResolvedValue(receipt),
    refuse: vi.fn().mockResolvedValue(undefined),
    release: vi.fn().mockResolvedValue(undefined),
  };
}

const billing: OrganizationBillingReader = {
  read: vi.fn().mockResolvedValue({ currentPlan: 'team', seatQuantity: 25, seatsInUse: 18 }),
};

describe('SubmitSalesRequest', () => {
  it('records the one-click request of Camille Martin with her verified address', async () => {
    const work = store({ status: 'open', lease: 'lease-1' });
    const emails: VerifiedEmailReader = {
      read: vi.fn().mockResolvedValue('camille.martin@ateliernord.fr'),
    };

    await expect(new SubmitSalesRequest(work, emails, billing).execute(input)).resolves.toEqual({
      status: 'accepted',
      receipt,
    });
    expect(work.record).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: 'sales-1' }),
      'lease-1',
      {
        plan: 'enterprise',
        teamSize: null,
        message: null,
        contactEmail: null,
        requesterEmail: 'camille.martin@ateliernord.fr',
        currentPlan: 'team',
        seatQuantity: 25,
        seatsInUse: 18,
      },
    );
  });

  it('replays an answered key without reading Identity', async () => {
    const work = store({ status: 'replay', result: { status: 'accepted', receipt } });
    const emails: VerifiedEmailReader = { read: vi.fn() };

    await expect(new SubmitSalesRequest(work, emails, billing).execute(input)).resolves.toEqual({
      status: 'accepted',
      receipt,
    });
    expect(emails.read).not.toHaveBeenCalled();
  });

  it('requires a contact address when the account has no verified one', async () => {
    const work = store({ status: 'open', lease: 'lease-1' });
    const emails: VerifiedEmailReader = { read: vi.fn().mockResolvedValue(null) };

    await expect(new SubmitSalesRequest(work, emails, billing).execute(input)).resolves.toEqual({
      status: 'contact-email-required',
    });
    expect(work.refuse).toHaveBeenCalledWith(expect.anything(), 'lease-1', {
      status: 'contact-email-required',
    });
    await expect(
      new SubmitSalesRequest(store({ status: 'open', lease: 'lease-1' }), emails, billing).execute({
        ...input,
        contactEmail: 'compta@ateliernord.fr',
      }),
    ).resolves.toMatchObject({ status: 'accepted' });
  });

  it('releases the key when Identity cannot answer', async () => {
    const work = store({ status: 'open', lease: 'lease-1' });
    const emails: VerifiedEmailReader = { read: vi.fn().mockRejectedValue(new Error('down')) };

    await expect(new SubmitSalesRequest(work, emails, billing).execute(input)).resolves.toEqual({
      status: 'unavailable',
    });
    expect(work.release).toHaveBeenCalledWith(expect.anything(), 'lease-1');
    expect(work.record).not.toHaveBeenCalled();
  });
});
