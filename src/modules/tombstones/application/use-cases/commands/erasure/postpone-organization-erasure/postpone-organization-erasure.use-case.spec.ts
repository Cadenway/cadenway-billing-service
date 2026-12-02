import { describe, expect, it, vi } from 'vitest';

import { PostponeOrganizationErasure } from './postpone-organization-erasure.use-case.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

describe('PostponeOrganizationErasure', () => {
  it('counts the attempt and schedules the next one with the backoff', async () => {
    const postpone = vi.fn(() => Promise.resolve());
    await new PostponeOrganizationErasure({ postpone }).execute({
      organizationId: atelierNordId,
      attempts: 2,
    });
    expect(postpone).toHaveBeenCalledExactlyOnceWith(atelierNordId, 3, 120_000);
  });
});
