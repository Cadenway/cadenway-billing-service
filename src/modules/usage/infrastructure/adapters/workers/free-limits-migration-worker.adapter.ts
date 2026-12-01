import type { PinoLogger } from '@cadenway/nest-common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

import type { MigrateFreeLimitsOutput } from '../../../application/use-cases/commands/plans/migrate-free-limits/migrate-free-limits.output.js';

/** Pause between migration passes of 50 organizations. */
const tickIntervalMs = 60_000;

/**
 * Runs the Free limits migration in every replica while it is enabled. Each failed organization
 * is logged as a warning with its id and the error class only, never personal data, and the
 * running failure count is logged with every pass that has failures.
 */
export class FreeLimitsMigrationWorker implements OnApplicationBootstrap, OnModuleDestroy {
  // #region Properties
  /** Organizations that failed since the process started. */
  public get failures(): number {
    return this.failureTotal;
  }

  private failureTotal = 0;

  /** Prevents new passes after shutdown begins. */
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;
  // #endregion

  // #region Constructor
  /** Binds one migration pass. */
  public constructor(
    private readonly migrate: () => Promise<MigrateFreeLimitsOutput>,
    private readonly logger: Pick<PinoLogger, 'warn'>,
  ) {}
  // #endregion

  // #region Methods
  /** Starts the first pass shortly after bootstrap. */
  public onApplicationBootstrap(): void {
    this.schedule(10_000);
  }

  /** Stops scheduling and waits for the running pass. */
  public async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.inFlight;
  }

  /** Runs one pass and reports its failures; exposed for the worker's tests. */
  public async tick(): Promise<void> {
    try {
      const pass = await this.migrate();
      for (const { organizationId, error } of pass.failed) {
        this.failureTotal += 1;
        this.logger.warn(
          {
            component: 'free-limits-migration',
            organizationId,
            errorType: error instanceof Error ? error.name : typeof error,
          },
          'Free limits migration failed for an organization',
        );
      }
      if (pass.failed.length > 0) {
        this.logger.warn(
          {
            component: 'free-limits-migration',
            failed: pass.failed.length,
            failuresTotal: this.failureTotal,
            migrated: pass.migrated,
          },
          'Free limits migration pass had failures',
        );
      }
    } catch {
      this.logger.warn({ component: 'free-limits-migration' }, 'Free limits migration is pending');
    } finally {
      this.schedule(tickIntervalMs);
    }
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.inFlight = this.tick();
    }, delayMs);
    this.timer.unref();
  }
  // #endregion
}
