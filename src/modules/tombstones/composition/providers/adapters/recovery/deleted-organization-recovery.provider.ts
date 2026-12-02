import {
  CONFIG,
  InternalHttpClient,
  InternalTokenSigner,
  PinoLogger,
  runWithOrganizationContext,
} from '@cadenway/nest-common';
import { SystemTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import { EventConsumers } from '@cadenway/nest-messaging';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { RecoverDeletedOrganizations } from '../../../../application/use-cases/commands/recovery/recover-deleted-organizations/recover-deleted-organizations.use-case.js';
import { RecordOrganizationDeletion } from '../../../../application/use-cases/commands/tombstones/record-organization-deletion/record-organization-deletion.use-case.js';
import { createOrganizationDeletedOrganizationsSource } from '../../../../infrastructure/adapters/organization/organization-deleted-organizations.adapter.js';
import { DeletedOrganizationRecoveryWorker } from '../../../../infrastructure/adapters/workers/deleted-organization-recovery-worker.adapter.js';
import { DrizzleDeletionRecoveryCursor } from '../../../../infrastructure/persistence/drizzle/repositories/recovery/drizzle-deletion-recovery-cursor.repository.js';
import { OrganizationDeletedHandler } from '../../../../presentation/messaging/handlers/organizations/organization-deleted.handler.js';

/** Registers `billing-service__record-organization-deleted` behind the deletion flag. */
export const organizationDeletedHandlerProvider: FactoryProvider<OrganizationDeletedHandler> = {
  provide: OrganizationDeletedHandler,
  inject: [EventConsumers, RecordOrganizationDeletion, CONFIG],
  useFactory: (
    consumers: EventConsumers,
    record: RecordOrganizationDeletion,
    config: AppConfig,
  ): OrganizationDeletedHandler =>
    new OrganizationDeletedHandler(consumers, record, config.BILLING_ORGANIZATION_DELETION_ENABLED),
};

/**
 * Recovers missed deletions from organization-service as `billing-service` while the deletion
 * flag is on; each tombstone is recorded in the deleted organization's own context.
 */
export const deletedOrganizationRecoveryWorkerProvider: FactoryProvider<DeletedOrganizationRecoveryWorker | null> =
  {
    provide: DeletedOrganizationRecoveryWorker,
    inject: [
      CONFIG,
      SystemTransactionRunner,
      RecordOrganizationDeletion,
      OrganizationDeletedHandler,
      PinoLogger,
    ],
    useFactory: async (
      config: AppConfig,
      system: SystemTransactionRunner<DatabaseSchema>,
      record: RecordOrganizationDeletion,
      handler: OrganizationDeletedHandler,
      logger: PinoLogger,
    ): Promise<DeletedOrganizationRecoveryWorker | null> => {
      if (!config.BILLING_ORGANIZATION_DELETION_ENABLED) return null;
      const { ORGANIZATION_SERVICE_URL: baseUrl, INTERNAL_TOKEN_PRIVATE_JWK: privateJwk } = config;
      if (baseUrl === undefined || privateJwk === undefined) {
        throw new Error('Organization deletion configuration is incomplete.');
      }
      const signer = await InternalTokenSigner.create({ issuer: 'billing-service', privateJwk });
      const recovery = new RecoverDeletedOrganizations(
        createOrganizationDeletedOrganizationsSource(
          new InternalHttpClient({ service: 'organization-service', baseUrl, signer }),
        ),
        new DrizzleDeletionRecoveryCursor(system),
        {
          execute: (input) =>
            runWithOrganizationContext(
              {
                organizationId: input.organizationId,
                actor: { type: 'system', id: 'billing-service' },
                role: null,
                scopes: [],
              },
              () => record.execute(input),
            ),
        },
      );
      return new DeletedOrganizationRecoveryWorker(
        () =>
          runWithOrganizationContext(
            {
              organizationId: null,
              actor: { type: 'system', id: 'billing-service' },
              role: null,
              scopes: [],
            },
            () => recovery.execute(),
          ),
        () => handler.registered(),
        logger,
      );
    },
  };
