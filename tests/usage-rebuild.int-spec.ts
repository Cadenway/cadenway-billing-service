import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { runWithOrganizationContext } from '@cadenway/nest-common';
import type { OrganizationContext } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { DatabaseSchema } from '@cadenway/nest-common/database';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AdvanceUsageRebuild } from '../src/modules/usage/application/services/rebuild/advance-usage-rebuild.service.js';
import { ConfirmMonthlyThresholds } from '../src/modules/usage/application/use-cases/commands/monthly/confirm-monthly-thresholds/confirm-monthly-thresholds.use-case.js';
import type { UsageRebuildBrokerProgress } from '../src/modules/usage/application/models/rebuild/usage-rebuild-broker-progress.model.js';
import type { UsageBrokerProof } from '../src/modules/usage/application/ports/outbound/messaging/rebuild/usage-broker-proof.port.js';
import type { ReadUsagePlan } from '../src/modules/usage/application/ports/outbound/persistence/usage/read-usage-plan.port.js';
import { RecordUsageObservation } from '../src/modules/usage/application/use-cases/commands/observations/record-usage-observation/record-usage-observation.use-case.js';
import { ApplyUsageRebuildPage } from '../src/modules/usage/application/use-cases/commands/rebuild/apply-usage-rebuild-page/apply-usage-rebuild-page.use-case.js';
import { InvalidateActiveUsage } from '../src/modules/usage/application/use-cases/commands/rebuild/invalidate-active-usage/invalidate-active-usage.use-case.js';
import { PromoteUsageRebuild } from '../src/modules/usage/application/use-cases/commands/rebuild/promote-usage-rebuild/promote-usage-rebuild.use-case.js';
import { StartUsageRebuild } from '../src/modules/usage/application/use-cases/commands/rebuild/start-usage-rebuild/start-usage-rebuild.use-case.js';
import type { RecordedUsageObservation } from '../src/modules/usage/domain/value-objects/observations/recorded-usage-observation.value-object.js';
import type { UsageObservation } from '../src/modules/usage/domain/value-objects/observations/usage-observation.value-object.js';
import { DrizzlePendingMonthlyThresholdRepository } from '../src/modules/usage/infrastructure/persistence/drizzle/repositories/monthly/drizzle-pending-monthly-threshold.repository.js';
import { DrizzleUsageRebuildRegistryReader } from '../src/modules/usage/infrastructure/persistence/drizzle/repositories/rebuild/drizzle-usage-rebuild-registry.repository.js';
import { DrizzleUsageRebuildStateReader } from '../src/modules/usage/infrastructure/persistence/drizzle/repositories/rebuild/drizzle-usage-rebuild-state.repository.js';
import { DrizzleMonthlyThresholdUnitOfWork } from '../src/modules/usage/infrastructure/persistence/drizzle/transactions/monthly/drizzle-monthly-threshold.unit-of-work.js';
import { DrizzleUsageObservationUnitOfWork } from '../src/modules/usage/infrastructure/persistence/drizzle/transactions/observations/drizzle-usage-observation.unit-of-work.js';
import { DrizzleUsageRebuildUnitOfWork } from '../src/modules/usage/infrastructure/persistence/drizzle/transactions/rebuild/drizzle-usage-rebuild.unit-of-work.js';

const composeFile: string = fileURLToPath(new URL('../compose.dev.yaml', import.meta.url));
const migrationsFolder: string = fileURLToPath(new URL('../migrations', import.meta.url));
const project = `cadenway-billing-rebuild-test-${String(process.pid)}`;
const organizationId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const otherId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e11';
const memberId = '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c24';
const fileId = '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c25';

function compose(...args: readonly string[]): string {
  return execFileSync(
    'docker',
    ['compose', '--project-name', project, '--file', composeFile, ...args],
    {
      encoding: 'utf8',
      env: { ...process.env, DEV_POSTGRES_PORT: '0', DEV_NATS_PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
}

function context(organization: string): OrganizationContext {
  return {
    organizationId: organization,
    actor: { type: 'system', id: 'billing-service' },
    role: null,
    scopes: [],
  };
}

const progress: UsageRebuildBrokerProgress = {
  stream: 'EVENTS',
  createdAt: '2026-11-20T10:00:00.000Z',
  firstSequence: 1,
  lastSequence: 10,
  retainedGapCount: 0,
  consumers: [
    {
      handler: 'record-member-joined',
      createdAt: '2026-11-20T10:00:00.000Z',
      deliveredSequence: 10,
      ackFloorSequence: 10,
      pending: 0,
      ackPending: 0,
    },
  ],
};
const proof: UsageBrokerProof = { validStart: () => true, assess: () => 'covered' };
const freePlan = { plan: 'free', seatLimit: 5, storageByteLimit: 2_000_000_000 } as const;

describe('usage rebuild PostgreSQL transactions', () => {
  let migrator: pg.Pool | undefined;
  let application: pg.Pool | undefined;
  let runner: TenantTransactionRunner<DatabaseSchema>;
  let system: SystemTransactionRunner<DatabaseSchema>;
  let uow: DrizzleUsageRebuildUnitOfWork;
  let state: DrizzleUsageRebuildStateReader;
  let started = false;

  beforeAll(async () => {
    started = true;
    compose('up', '--detach', '--wait', '--wait-timeout', '120', 'postgres');
    const port = compose('port', 'postgres', '5432').trim().split(':').at(-1);
    if (port === undefined) throw new Error('PostgreSQL port was not published.');
    migrator = new pg.Pool({
      connectionString: `postgres://billing_migrator:billing_migrator@127.0.0.1:${port}/billing`,
    });
    await migrate(drizzle({ client: migrator }), { migrationsFolder });
    application = new pg.Pool({
      connectionString: `postgres://billing_app:billing_app@127.0.0.1:${port}/billing`,
      max: 5,
    });
    runner = new TenantTransactionRunner<DatabaseSchema>(application);
    system = new SystemTransactionRunner<DatabaseSchema>(application);
    uow = new DrizzleUsageRebuildUnitOfWork(runner);
    state = new DrizzleUsageRebuildStateReader(runner);
  });

  afterAll(async () => {
    try {
      await application?.end();
      await migrator?.end();
    } finally {
      if (started) compose('down', '--volumes', '--remove-orphans');
    }
  });

  it('commits bounded pages once, rolls back interrupted work and promotes after a fresh read', async () => {
    const start = new StartUsageRebuild(uow, proof);
    const apply = new ApplyUsageRebuildPage(uow);
    const promote = new PromoteUsageRebuild(uow, proof);
    const invalidate = new InvalidateActiveUsage(uow);
    const inTenant = <T>(work: () => Promise<T>): Promise<T> =>
      runWithOrganizationContext(context(organizationId), work);

    const [first, second] = await Promise.all([
      inTenant(() =>
        start.execute({
          organizationId,
          brokerAtStart: progress,
          advisoriesClear: true,
          advisory: { createdAt: 'latch', lastSequence: 0 },
        }),
      ),
      inTenant(() =>
        start.execute({
          organizationId,
          brokerAtStart: progress,
          advisoriesClear: true,
          advisory: { createdAt: 'latch', lastSequence: 0 },
        }),
      ),
    ]);
    expect(first.generationId).toBe(second.generationId);
    expect([first.created, second.created].filter(Boolean)).toHaveLength(1);
    const generationId = first.generationId;

    await expect(
      inTenant(() =>
        uow.run(organizationId, async (tx) => {
          await tx.lockOrganization();
          await tx.saveObservations(generationId, [
            {
              source: 'membership',
              sourceId: memberId,
              observation: { state: 'present', version: 1, value: 'member' },
            },
          ]);
          throw new Error('simulate interrupted page');
        }),
      ),
    ).rejects.toThrow('simulate interrupted page');
    const rolledBack = await inTenant(() =>
      uow.run(organizationId, async (tx) => {
        await tx.lockOrganization();
        return tx.loadObservations(generationId, 'membership', [memberId]);
      }),
    );
    expect(rolledBack).toEqual([]);

    const page = {
      organizationId,
      generationId,
      source: 'membership' as const,
      expectedCursor: null,
      nextCursor: 'next',
      items: [
        {
          source: 'membership' as const,
          sourceId: memberId,
          observation: { state: 'present' as const, version: 1, value: 'guest' as const },
        },
      ],
    };
    const pageResults = await Promise.all([
      inTenant(() => apply.execute(page)),
      inTenant(() => apply.execute(page)),
    ]);
    expect(pageResults.sort()).toEqual(['applied', 'stale']);
    const firstItem = page.items[0];
    if (firstItem === undefined) throw new Error('The source page fixture is empty.');
    await expect(
      inTenant(() =>
        apply.execute({ ...page, items: Array.from({ length: 101 }, () => firstItem) }),
      ),
    ).rejects.toThrow();

    const record = new RecordUsageObservation(
      new DrizzleUsageObservationUnitOfWork(runner, () => Promise.resolve(freePlan)),
    );
    const roleChange = () =>
      record.execute({
        organizationId,
        observation: {
          source: 'membership',
          sourceId: memberId,
          observation: { state: 'present', version: 2, value: 'member' },
        },
      });
    const finishMembers = () =>
      apply.execute({ ...page, expectedCursor: 'next', nextCursor: null, items: [] });
    expect((await Promise.all([inTenant(roleChange), inTenant(finishMembers)])).sort()).toEqual([
      'applied',
      'recorded',
    ]);
    await expect(
      inTenant(() =>
        apply.execute({
          organizationId,
          generationId,
          source: 'attachment',
          expectedCursor: null,
          nextCursor: null,
          items: [
            {
              source: 'attachment',
              sourceId: fileId,
              observation: { state: 'present', version: 1, value: 256 },
            },
          ],
        }),
      ),
    ).resolves.toBe('applied');

    const current = await inTenant(() => state.read(organizationId));
    expect(current.candidate).toMatchObject({
      id: generationId,
      totals: { seats: 1, guests: 0, storageBytes: 256 },
      membership: { complete: true },
      attachment: { complete: true },
      brokerAtStart: progress,
    });
    if (current.candidate === null) throw new Error('Candidate disappeared.');
    const expectedCandidateVersion = current.candidate.version;
    await expect(
      inTenant(() =>
        promote.execute({
          organizationId,
          generationId,
          expectedCandidateVersion: expectedCandidateVersion - 1,
          brokerAtPromotion: progress,
          advisoriesClear: true,
          advisory: { createdAt: 'latch', lastSequence: 0 },
        }),
      ),
    ).resolves.toBe('stale');
    await expect(
      inTenant(() =>
        promote.execute({
          organizationId,
          generationId,
          expectedCandidateVersion,
          brokerAtPromotion: progress,
          advisoriesClear: true,
          advisory: { createdAt: 'latch', lastSequence: 0 },
        }),
      ),
    ).resolves.toBe('promoted');
    const active = await inTenant(() => state.read(organizationId));
    expect(active.candidate).toBeNull();
    expect(active.active).toMatchObject({ id: generationId, brokerAtPromotion: progress });
    if (active.active === null) throw new Error('Promotion did not persist.');
    const activeVersion = active.active.version;
    const advanced = { ...progress, firstSequence: 2, lastSequence: 11 };
    const checkpoint = (version: number): Promise<boolean> =>
      inTenant(() =>
        uow.run(organizationId, async (tx) => {
          await tx.lockOrganization();
          return tx.checkpointActive(generationId, version, advanced);
        }),
      );
    await expect(checkpoint(activeVersion - 1)).resolves.toBe(false);
    await expect(checkpoint(activeVersion)).resolves.toBe(true);
    await expect(checkpoint(activeVersion)).resolves.toBe(false);
    const refreshed = await inTenant(() => state.read(organizationId));
    expect(refreshed.active).toMatchObject({
      id: generationId,
      version: activeVersion + 1,
      brokerAtPromotion: advanced,
    });
    const persisted = await inTenant(() =>
      runner.run((tx) =>
        tx.client.query(
          'select stream_checkpoint from usage_generations where organization_id = $1 and id = $2',
          [organizationId, generationId],
        ),
      ),
    );
    expect(persisted.rows).toMatchObject([
      { stream_checkpoint: { start: progress, promotion: progress, verified: advanced } },
    ]);
    await expect(
      inTenant(() =>
        invalidate.execute({
          organizationId,
          generationId,
          expectedVersion: activeVersion - 1,
        }),
      ),
    ).resolves.toBe('stale');
    await expect(
      inTenant(() =>
        invalidate.execute({
          organizationId,
          generationId,
          expectedVersion: activeVersion + 1,
        }),
      ),
    ).resolves.toBe('invalidated');
    expect((await inTenant(() => state.read(organizationId))).active).toBeNull();
    await expect(
      runWithOrganizationContext(context(otherId), () => state.read(organizationId)),
    ).rejects.toThrow();
  });

  it('preserves certification across old checkpoint writes and rebuilds an old promotion once', async () => {
    const tenant = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e13';
    const advisory = { createdAt: 'latch', lastSequence: 0 };
    const inTenant = <T>(work: () => Promise<T>): Promise<T> =>
      runWithOrganizationContext(context(tenant), work);
    const start = new StartUsageRebuild(uow, proof);
    const apply = new ApplyUsageRebuildPage(uow);
    const promote = new PromoteUsageRebuild(uow, proof);
    const worker = new AdvanceUsageRebuild(
      state,
      {
        read: () =>
          Promise.resolve({ advisoryState: 'clear', advisoriesClear: true, advisory, progress }),
      },
      proof,
      {
        listOrganizations: vi.fn(),
        listMemberships: () => Promise.resolve({ items: [], nextCursor: null }),
        listAttachments: () => Promise.resolve({ items: [], nextCursor: null }),
      },
      start,
      apply,
      promote,
      new InvalidateActiveUsage(uow),
      uow,
    );
    const advance = () => inTenant(() => worker.advance(tenant));
    await expect(advance()).resolves.toBe('started');
    await expect(advance()).resolves.toBe('applied');
    await expect(advance()).resolves.toBe('applied');
    await expect(advance()).resolves.toBe('promoted');
    const certified = (await inTenant(() => state.read(tenant))).active;
    if (certified === null) throw new Error('Certified generation missing.');
    await inTenant(() =>
      runner.run(({ client }) =>
        client.query(
          `update usage_generations set stream_checkpoint = $3, version = version + 1
       where organization_id = $1 and id = $2`,
          [
            tenant,
            certified.id,
            { version: 1, start: progress, promotion: progress, verified: progress },
          ],
        ),
      ),
    );
    expect((await inTenant(() => state.read(tenant))).active?.advisory).toEqual(advisory);
    await expect(advance()).resolves.toBe('healthy');

    const oldCandidate = await inTenant(() =>
      start.execute({
        organizationId: tenant,
        brokerAtStart: progress,
        advisoriesClear: true,
        advisory,
      }),
    );
    await inTenant(() =>
      runner.run(async ({ client }) => {
        await client.query(
          `update usage_generations set status = 'ready', membership_scan_complete = true,
         attachment_scan_complete = true, stream_checkpoint = $3, version = version + 1
         where organization_id = $1 and id = $2`,
          [tenant, oldCandidate.generationId, { version: 1, start: progress, promotion: progress }],
        );
        await client.query(
          `update usage_organizations set active_generation_id = $2, candidate_generation_id = null
         where organization_id = $1`,
          [tenant, oldCandidate.generationId],
        );
      }),
    );
    expect((await inTenant(() => state.read(tenant))).active?.advisory).toBeNull();
    await expect(advance()).resolves.toBe('invalidated');
    await expect(advance()).resolves.toBe('started');
    await expect(advance()).resolves.toBe('applied');
    await expect(advance()).resolves.toBe('applied');
    await expect(advance()).resolves.toBe('promoted');
    await expect(advance()).resolves.toBe('healthy');
    await expect(advance()).resolves.toBe('healthy');
  });

  it('uses two observation statements for a full page with inserts, a replacement and an older row', async () => {
    const batchOrganization = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e12';
    const removedMember = '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c26';
    const start = new StartUsageRebuild(uow, proof);
    const apply = new ApplyUsageRebuildPage(uow);
    await runWithOrganizationContext(context(batchOrganization), async () => {
      const { generationId } = await start.execute({
        organizationId: batchOrganization,
        brokerAtStart: progress,
        advisoriesClear: true,
        advisory: { createdAt: 'latch', lastSequence: 0 },
      });
      const page = {
        organizationId: batchOrganization,
        generationId,
        source: 'membership',
        expectedCursor: null,
        nextCursor: 'next',
      } as const;
      const initial: readonly RecordedUsageObservation[] = [
        {
          source: 'membership',
          sourceId: memberId,
          observation: { state: 'present', version: 1, value: 'member' },
        },
        {
          source: 'membership',
          sourceId: removedMember,
          observation: { state: 'absent', version: 2 },
        },
      ];
      await expect(apply.execute({ ...page, items: initial })).resolves.toBe('applied');
      const items: readonly RecordedUsageObservation[] = [
        {
          source: 'membership',
          sourceId: memberId.toUpperCase(),
          observation: { state: 'present', version: 2, value: 'guest' },
        },
        {
          source: 'membership',
          sourceId: removedMember,
          observation: { state: 'present', version: 1, value: 'member' },
        },
        ...Array.from({ length: 98 }, (_, index): RecordedUsageObservation => ({
          source: 'membership',
          sourceId: `00000000-0000-7000-8000-${String(index).padStart(12, '0')}`,
          observation: { state: 'present', version: 1, value: 'member' },
        })),
      ];
      const query = vi.spyOn(pg.Client.prototype, 'query');
      try {
        await expect(
          apply.execute({ ...page, expectedCursor: 'next', nextCursor: null, items }),
        ).resolves.toBe('applied');
        const observationStatements = query.mock.calls
          .map(([input]) => {
            const statement: unknown = input;
            if (typeof statement === 'string') return statement;
            return statement && typeof statement === 'object' && 'text' in statement
              ? String(statement.text)
              : '';
          })
          .filter((statement) => statement.includes('"usage_observations"'));
        expect(observationStatements).toHaveLength(2);
        expect(observationStatements[0]).toMatch(/^select\b/u);
        expect(observationStatements[1]).toMatch(/^insert\b/u);
      } finally {
        query.mockRestore();
      }
      const projection = await state.read(batchOrganization);
      expect(projection.candidate).toMatchObject({
        totals: { seats: 98, guests: 1, storageBytes: 0 },
        membership: { complete: true, cursor: null },
      });
      const stored = await uow.run(batchOrganization, async (tx) => {
        await tx.lockOrganization();
        return tx.loadObservations(generationId, 'membership', [memberId, removedMember]);
      });
      expect(stored).toEqual(
        expect.arrayContaining([
          {
            source: 'membership',
            sourceId: memberId,
            observation: { state: 'present', version: 2, value: 'guest' },
          },
          initial[1],
        ]),
      );
    });
  });

  it('discards a pending Free quota crossing after settling Team and emits a new Team crossing', async () => {
    const inTenant = <T>(work: () => Promise<T>): Promise<T> =>
      runWithOrganizationContext(context(otherId), work);
    const generationId = '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c26';
    const replacementMemberId = '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c27';
    const teamSeatLimit = 18;
    const crossingSeats = 15;
    await inTenant(() =>
      runner.run(async ({ client }) => {
        await client.query('insert into usage_organizations (organization_id) values ($1)', [
          otherId,
        ]);
        await client.query(
          `insert into usage_generations (
            organization_id, id, status, membership_scan_complete,
            attachment_scan_complete, stream_checkpoint
          ) values ($1, $2, 'ready', true, true, $3)`,
          [
            otherId,
            generationId,
            { version: 1, start: progress, promotion: progress, verified: progress },
          ],
        );
        await client.query(
          'update usage_organizations set active_generation_id = $2 where organization_id = $1',
          [otherId, generationId],
        );
      }),
    );

    const readPlan = vi.fn<ReadUsagePlan['read']>().mockResolvedValue(freePlan);
    const append = vi.fn().mockResolvedValue(undefined);
    const rebuild = new DrizzleUsageRebuildUnitOfWork(runner, { append, readPlan });
    const record = new RecordUsageObservation(
      new DrizzleUsageObservationUnitOfWork(runner, readPlan),
    );
    const recordMembership = (sourceId: string, observation: UsageObservation<'member'>) =>
      inTenant(() =>
        record.execute({
          organizationId: otherId,
          observation: { source: 'membership', sourceId, observation },
        }),
      );
    const intents = () =>
      inTenant(() =>
        runner.run(({ client }) =>
          client.query(
            'select metric, quota_limit from usage_threshold_intents where organization_id = $1',
            [otherId],
          ),
        ),
      );
    const flush = () =>
      inTenant(async () => {
        const { active } = await state.read(otherId);
        if (active === null) throw new Error('Ready generation missing.');
        return rebuild.run(otherId, async (tx) => {
          await tx.lockOrganization();
          return tx.flushThresholdIntents(generationId, active.version);
        });
      });

    const joined = { state: 'present', version: 1, value: 'member' } as const;
    for (let index = 1; index < crossingSeats; index += 1) {
      const sourceId = `00000000-0000-7000-8000-${String(index).padStart(12, '0')}`;
      await expect(recordMembership(sourceId, joined)).resolves.toBe('recorded');
    }
    await expect(recordMembership(memberId, joined)).resolves.toBe('recorded');
    expect((await intents()).rows).toEqual([
      { metric: 'seats', quota_limit: String(freePlan.seatLimit) },
    ]);
    readPlan.mockResolvedValue({
      plan: 'team',
      seatLimit: teamSeatLimit,
      storageByteLimit: 100_000_000_000,
    });
    await expect(flush()).resolves.toBe(true);
    expect(append).not.toHaveBeenCalled();
    expect((await intents()).rows).toEqual([]);

    await expect(recordMembership(memberId, { state: 'absent', version: 2 })).resolves.toBe(
      'recorded',
    );
    await expect(recordMembership(replacementMemberId, joined)).resolves.toBe('recorded');
    expect((await intents()).rows).toEqual([
      { metric: 'seats', quota_limit: String(teamSeatLimit) },
    ]);
    await expect(flush()).resolves.toBe(true);
    expect(append).toHaveBeenCalledExactlyOnceWith(expect.anything(), otherId, 2, {
      metric: 'seats',
      used: crossingSeats,
      limit: teamSeatLimit,
      thresholdPercent: 80,
    });
    expect((await intents()).rows).toEqual([]);
  });

  it('pages the system registry in UUID order with a bounded lookahead', async () => {
    await system.run(async (tx) => {
      await tx.client.query(`insert into usage_organizations (organization_id)
        select ('00000000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid
        from generate_series(1, 52) as n`);
    });
    const registry = new DrizzleUsageRebuildRegistryReader(system);
    const first = await registry.list(null, 50);
    expect(first.items).toHaveLength(50);
    expect(first.nextId).toBe(first.items.at(-1));
    const second = await registry.list(first.nextId, 50);
    expect(second.items.length).toBeGreaterThanOrEqual(2);
    expect(new Set([...first.items, ...second.items]).size).toBe(
      first.items.length + second.items.length,
    );
    const lastFirstId = first.items.at(-1);
    const firstSecondId = second.items[0];
    if (lastFirstId === undefined || firstSecondId === undefined)
      throw new Error('Registry page missing.');
    expect(firstSecondId > lastFirstId).toBe(true);
    await expect(registry.list(null, 51)).rejects.toThrow();
  });
  it('postpones failing monthly crossings so that a later healthy crossing is published', async () => {
    const december = '2026-12-01T00:00:00Z';
    const failing = Array.from(
      { length: 50 },
      (_, index) => `01938f6e-0000-7000-8000-${String(900 + index).padStart(12, '0')}`,
    );
    const healthy = '01938f6e-0000-7000-8000-000000000999';
    await system.run(async ({ client }) => {
      for (const [index, organization] of [...failing, healthy].entries()) {
        // The failing crossings are due first; the healthy one is the 51st.
        const dueAt = new Date(Date.now() - 60_000 + index * 100);
        await client.query(
          `insert into usage_period_counters
             (organization_id, metric, period_start, generation_start, used)
           values ($1, 'api-calls', $2, $2, 9000)`,
          [organization, december],
        );
        await client.query(
          `insert into usage_monthly_thresholds
             (organization_id, metric, period_start, generation_start, quota_limit,
              event_version, next_attempt_at)
           values ($1, 'api-calls', $2, $2, 10000, 1, $3)`,
          [organization, december, dueAt],
        );
      }
    });
    const published: string[] = [];
    const unitOfWork = new DrizzleMonthlyThresholdUnitOfWork(runner, (_scope, id) => {
      if (failing.includes(id)) return Promise.reject(new Error('outbox refused the event'));
      published.push(id);
      return Promise.resolve();
    });
    const pending = new DrizzlePendingMonthlyThresholdRepository(system);
    const confirm = new ConfirmMonthlyThresholds(
      {
        list: (limit) =>
          runWithOrganizationContext({ ...context(otherId), organizationId: null }, () =>
            pending.list(limit),
          ),
      },
      {
        run: (organization, work) =>
          runWithOrganizationContext(context(organization), () =>
            unitOfWork.run(organization, work),
          ),
      },
    );

    const first = await confirm.execute();
    expect(first.failed).toHaveLength(50);
    expect(published).toEqual([]);
    const second = await confirm.execute();
    expect(second).toEqual({ confirmed: 1, discarded: 0, failed: [] });
    expect(published).toEqual([healthy]);

    const postponed = await system.run(({ client }) =>
      client.query(
        `select count(*)::int as count from usage_monthly_thresholds
          where organization_id = any($1::uuid[]) and confirmed_at is null
            and attempts = 1 and next_attempt_at > now()`,
        [failing],
      ),
    );
    expect(postponed.rows).toEqual([{ count: 50 }]);
  });
});
