import type { PinoLogger } from '@cadenway/nest-common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

/** Pause between erasure passes; erasure is due by the day, so hourly passes are enough. */
const tickIntervalMs = 60 * 60 * 1_000;

/** Erases expired personal data of sales requests in every replica. */
export class SalesRequestErasureWorker implements OnApplicationBootstrap, OnModuleDestroy {
  // #region Properties
  /** Prevents new passes after shutdown begins. */
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;
  // #endregion

  // #region Constructor
  /** Binds one erasure pass. */
  public constructor(
    private readonly erase: () => Promise<number>,
    private readonly logger: Pick<PinoLogger, 'warn'>,
  ) {}
  // #endregion

  // #region Methods
  /** Starts the first pass a minute after bootstrap. */
  public onApplicationBootstrap(): void {
    this.schedule(60_000);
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
      await this.erase();
    } catch {
      this.logger.warn({ component: 'sales-request-erasure' }, 'Sales request erasure is pending');
    } finally {
      this.schedule(tickIntervalMs);
    }
  }
  // #endregion
}
