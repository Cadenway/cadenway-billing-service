import type { PinoLogger } from '@cadenway/nest-common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

import type { EraseDeletedOrganizationsOutput } from '../../../application/use-cases/commands/erasure/erase-deleted-organizations/erase-deleted-organizations.output.js';

/** Pause between two erasure passes. */
const tickIntervalMs = 15_000;

/**
 * Erases the rows of deleted organizations in every replica, one pass every 15 seconds. Two
 * replicas erasing the same organization delete disjoint or already deleted rows: every step is
 * idempotent.
 */
export class OrganizationErasureWorker implements OnApplicationBootstrap, OnModuleDestroy {
  // #region Properties
  /** Prevents new passes after shutdown begins. */
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;
  // #endregion

  // #region Constructor
  /** Binds one erasure pass and the logger. */
  public constructor(
    private readonly erase: () => Promise<EraseDeletedOrganizationsOutput>,
    private readonly logger: Pick<PinoLogger, 'warn'>,
  ) {}
  // #endregion

  // #region Methods
  /** Starts the first pass one interval after bootstrap. */
  public onApplicationBootstrap(): void {
    this.schedule(tickIntervalMs);
  }

  /** Stops scheduling and waits for the running pass. */
  public async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.inFlight;
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.inFlight = this.tick();
    }, delayMs);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    try {
      const result = await this.erase();
      if (result.postponed > 0) {
        this.logger.warn(
          { component: 'organization-erasure', postponed: result.postponed },
          'The erasure of deleted organizations is postponed',
        );
      }
    } catch (error: unknown) {
      this.logger.warn(
        {
          component: 'organization-erasure',
          errorClass: error instanceof Error ? error.name : 'unknown',
        },
        'The erasure of deleted organizations is pending',
      );
    } finally {
      this.schedule(tickIntervalMs);
    }
  }
  // #endregion
}
