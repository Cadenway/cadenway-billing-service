import type { PinoLogger } from '@cadenway/nest-common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

/** Pause between migration passes of 50 organizations. */
const tickIntervalMs = 60_000;

/** Runs the Free limits migration in every replica while it is enabled. */
export class FreeLimitsMigrationWorker implements OnApplicationBootstrap, OnModuleDestroy {
  // #region Properties
  /** Prevents new passes after shutdown begins. */
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;
  // #endregion

  // #region Constructor
  /** Binds one migration pass. */
  public constructor(
    private readonly migrate: () => Promise<number>,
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

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.inFlight = this.tick();
    }, delayMs);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    try {
      await this.migrate();
    } catch {
      this.logger.warn({ component: 'free-limits-migration' }, 'Free limits migration is pending');
    } finally {
      this.schedule(tickIntervalMs);
    }
  }
  // #endregion
}
