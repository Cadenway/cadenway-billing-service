import { API_USAGE_RECORDED_V1 } from '@cadenway/contracts/events/api-gateway';
import { AUTOMATION_EXECUTED_V1 } from '@cadenway/contracts/events/automation-service';
import { runWithOrganizationContext } from '@cadenway/nest-common';
import type { EventConsumers } from '@cadenway/nest-messaging';
import { describe, expect, it, vi } from 'vitest';

import { usageObservationHandlerNames } from '../observations/usage-observation-events.handler.js';

import {
  countApiUsageHandlerName,
  countAutomationRunsHandlerName,
  MonthlyUsageEventsHandler,
} from './monthly-usage-events.handler.js';

const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const context = {
  organizationId: atelierNordId,
  actor: { type: 'system' as const, id: 'api-gateway' },
  role: null,
  scopes: [],
};

type Registration = Parameters<EventConsumers['subscribe']>[0];

function harness(flags: { readonly apiUsage: boolean; readonly automationRuns: boolean }): {
  readonly handler: MonthlyUsageEventsHandler;
  readonly registrations: Registration[];
  readonly record: ReturnType<typeof vi.fn>;
  readonly start: ReturnType<typeof vi.fn>;
} {
  const registrations: Registration[] = [];
  const record = vi.fn(() => Promise.resolve());
  const start = vi.fn(() => Promise.resolve(new Date('2026-12-01T00:00:00Z')));
  const consumers = {
    subscribe: vi.fn((registration: Registration) => {
      registrations.push(registration);
      return Promise.resolve();
    }),
  } as unknown as Pick<EventConsumers, 'subscribe'>;
  return {
    handler: new MonthlyUsageEventsHandler(
      consumers,
      { execute: record },
      { execute: start },
      flags,
    ),
    registrations,
    record,
    start,
  };
}

describe('MonthlyUsageEventsHandler', () => {
  it('starts no consumer and records no start while both flags are off', async () => {
    const { handler, registrations, start } = harness({ apiUsage: false, automationRuns: false });

    await handler.onApplicationBootstrap();

    expect(registrations).toEqual([]);
    expect(start).not.toHaveBeenCalled();
  });

  it('records the start of each enabled metric before registering its durable', async () => {
    const { handler, registrations, start } = harness({ apiUsage: true, automationRuns: true });

    await handler.onApplicationBootstrap();

    expect(start.mock.calls).toEqual([[{ metric: 'api-calls' }], [{ metric: 'automation-runs' }]]);
    expect(
      registrations.map(({ handler: name, event, deliverPolicy }) => ({
        name,
        event,
        deliverPolicy,
      })),
    ).toEqual([
      { name: 'count-api-usage', event: API_USAGE_RECORDED_V1, deliverPolicy: 'all' },
      { name: 'count-automation-runs', event: AUTOMATION_EXECUTED_V1, deliverPolicy: 'all' },
    ]);
  });

  it('keeps the monthly durables outside the rebuild advisory set', () => {
    expect(usageObservationHandlerNames).not.toContain(countApiUsageHandlerName);
    expect(usageObservationHandlerNames).not.toContain(countAutomationRunsHandlerName);
  });

  it('counts API calls in the month of the window start', async () => {
    const { handler, registrations, record } = harness({ apiUsage: true, automationRuns: false });
    await handler.onApplicationBootstrap();
    const [registration] = registrations;
    if (registration === undefined) throw new Error('Expected a registration.');

    await runWithOrganizationContext(context, () =>
      registration.handle(
        {
          id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d72',
          occurredAt: '2027-01-01T00:00:00.080Z',
          organizationId: atelierNordId,
          actor: { type: 'system', id: 'api-gateway' },
          version: 1,
          apiTokenId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71',
          windowStart: '2026-12-31T23:59:30Z',
          windowEnd: '2027-01-01T00:00:00Z',
          calls: 7,
        } as never,
        { signal: new AbortController().signal } as never,
      ),
    );

    expect(record).toHaveBeenCalledWith({
      organizationId: atelierNordId,
      metric: 'api-calls',
      countedAt: new Date('2026-12-31T23:59:30Z'),
      units: 7,
    });
  });

  it('counts one automation run in the month it occurred', async () => {
    const { handler, registrations, record } = harness({ apiUsage: false, automationRuns: true });
    await handler.onApplicationBootstrap();
    const [registration] = registrations;
    if (registration === undefined) throw new Error('Expected a registration.');

    await runWithOrganizationContext(context, () =>
      registration.handle(
        {
          id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d50',
          occurredAt: '2026-11-21T09:52:00Z',
          organizationId: atelierNordId,
          actor: { type: 'automation', id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d51' },
          version: 1,
          executionId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d52',
          ruleId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d51',
          triggerEventId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d53',
          taskKey: 'CAD-482',
          actionType: 'priority',
        } as never,
        { signal: new AbortController().signal } as never,
      ),
    );

    expect(record).toHaveBeenCalledWith({
      organizationId: atelierNordId,
      metric: 'automation-runs',
      countedAt: new Date('2026-11-21T09:52:00Z'),
      units: 1,
    });
  });

  it('refuses an event whose tenant differs from the delivery context', async () => {
    const { handler, registrations, record } = harness({ apiUsage: false, automationRuns: true });
    await handler.onApplicationBootstrap();
    const [registration] = registrations;
    if (registration === undefined) throw new Error('Expected a registration.');

    await expect(
      runWithOrganizationContext(
        { ...context, organizationId: '01938f6e-0000-7000-8000-000000000002' },
        () =>
          registration.handle(
            { organizationId: atelierNordId, occurredAt: '2026-11-21T09:52:00Z' } as never,
            { signal: new AbortController().signal } as never,
          ),
      ),
    ).rejects.toThrow();
    expect(record).not.toHaveBeenCalled();
  });
});
