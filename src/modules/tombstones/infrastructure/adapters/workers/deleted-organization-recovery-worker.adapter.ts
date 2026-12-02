import type { PinoLogger } from '@cadenway/nest-common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

/** Pause between two recoveries of missed deletions; the event remains the normal path. */
const tickIntervalMs = 10 * 60 * 1_000;

/** Pause before retrying a recovery organization-service could not serve. */
const retryIntervalMs = 60 * 1_000;

/**
 * Recovers deletions Billing missed from organization-service's export at start-up, once the
 * consumer of `organization.deleted.v1` is registered, then every ten minutes in every replica.
 * Two replicas reading the same page record each tombstone once.
 */
export class DeletedOrganizationRecoveryWorker implements OnApplicationBootstrap, OnModuleDestroy {
  // #region Properties
  /** Prevents new passes after shutdown begins. */
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;
  // #endregion

  // #region Constructor
  /** Binds one recovery pass, the consumer registration and the logger. */
  public constructor(
    private readonly recover: () => Promise<number>,
    private readonly registered: () => Promise<void>,
    private readonly logger: Pick<PinoLogger, 'warn'>,
  ) {}
  // #endregion

  // #region Methods
  /** Starts the first pass once the consumer is registered, without delaying the bootstrap. */
  public onApplicationBootstrap(): void {
    void this.registered().then(
      () => {
        this.schedule(0);
      },
      () => undefined,
    );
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
    let next = tickIntervalMs;
    try {
      await this.recover();
    } catch (error: unknown) {
      next = retryIntervalMs;
      this.logger.warn(
        {
          component: 'organization-deletion-recovery',
          errorClass: error instanceof Error ? error.name : 'unknown',
        },
        'The recovery of deleted organizations is pending',
      );
    } finally {
      this.schedule(next);
    }
  }
  // #endregion
}
