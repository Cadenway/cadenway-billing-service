import type { PinoLogger } from '@cadenway/nest-common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

import type { ConfirmMonthlyThresholdsOutput } from '../../../application/use-cases/commands/monthly/confirm-monthly-thresholds/confirm-monthly-thresholds.output.js';

/** Pause between confirmation passes of at most 50 pending crossings. */
const tickIntervalMs = 5_000;

/**
 * Confirms pending monthly crossings in every replica while threshold v2 is enabled. Replicas
 * serialize on each crossing's row lock, so a crossing is published once. Each failed crossing is
 * logged as a warning with its organization id, metric, version and error class only; it stays
 * pending and is postponed with a growing delay.
 */
export class MonthlyThresholdWorker implements OnApplicationBootstrap, OnModuleDestroy {
  // #region Properties
  /** Prevents new passes after shutdown begins. */
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;
  // #endregion

  // #region Constructor
  /** Binds one confirmation pass. */
  public constructor(
    private readonly confirm: () => Promise<ConfirmMonthlyThresholdsOutput>,
    private readonly logger: Pick<PinoLogger, 'warn'>,
  ) {}
  // #endregion

  // #region Methods
  /** Starts the first pass shortly after bootstrap. */
  public onApplicationBootstrap(): void {
    this.schedule(tickIntervalMs);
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
      const pass = await this.confirm();
      for (const { organizationId, metric, eventVersion, error } of pass.failed) {
        this.logger.warn(
          {
            component: 'monthly-quota-threshold',
            organizationId,
            metric,
            eventVersion,
            errorType: error instanceof Error ? error.name : typeof error,
          },
          'Monthly quota threshold confirmation failed for an organization',
        );
      }
    } catch {
      this.logger.warn(
        { component: 'monthly-quota-threshold' },
        'Monthly quota threshold confirmation is pending',
      );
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
