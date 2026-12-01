import { describe, expect, it, vi } from 'vitest';

import { RecoverSubscriptionMutations } from './recover-subscription-mutations.use-case.js';

describe('RecoverSubscriptionMutations', () => {
  it('moves past organizations whose record cannot be created, then starts over', async () => {
    const failing = Array.from(
      { length: 20 },
      (_, index) => `org-${String(index).padStart(2, '0')}`,
    );
    const later = ['org-20', 'org-21'];
    const findMissing = vi.fn((after: string | null) =>
      Promise.resolve(after === null ? failing : later),
    );
    const ensure = vi.fn((organizationId: string) =>
      organizationId.startsWith('org-0') || organizationId.startsWith('org-1')
        ? Promise.reject(new Error('Stripe cannot answer'))
        : Promise.resolve(true),
    );
    const recovery = new RecoverSubscriptionMutations(
      { findExpired: () => Promise.resolve([]) },
      { recover: vi.fn() },
      { findMissing, ensure },
    );

    await recovery.execute();
    await recovery.execute();
    await recovery.execute();

    expect(findMissing.mock.calls.map(([after]) => after)).toEqual([null, 'org-19', null]);
    expect(ensure).toHaveBeenCalledWith('org-20');
    expect(ensure).toHaveBeenCalledWith('org-21');
  });
});
