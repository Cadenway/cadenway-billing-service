import type { PinoLogger } from '@cadenway/nest-common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { take, type Subscription } from 'rxjs';

/**
 * Pause between recovery passes. With a three-minute lease, an expired reservation is claimed
 * within a few minutes, well inside the hour after its creation the contract requires.
 */
const tickIntervalMs = 30_000;

/** Recovers expired subscription mutation reservations after Billing starts listening. */
export class SubscriptionMutationRecoveryWorker implements OnApplicationBootstrap, OnModuleDestroy {
  // #region Properties
  /** Prevents new passes after shutdown begins. */
  private stopped = false;
  private listening: Subscription | undefined;
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;
  // #endregion

  // #region Constructor
  /** Binds one recovery pass and the application lifecycle. */
  public constructor(
    private readonly recover: () => Promise<number>,
    private readonly host: Pick<HttpAdapterHost, 'listening' | 'listen$'>,
    private readonly logger: Pick<PinoLogger, 'warn'>,
  ) {}
  // #endregion

  // #region Methods
  /** Starts once the HTTP service has completed its bootstrap. */
  public onApplicationBootstrap(): void {
    if (this.host.listening) {
      this.schedule(0);
      return;
    }
    this.listening = this.host.listen$.pipe(take(1)).subscribe(() => {
      this.schedule(0);
    });
  }

  /** Stops scheduling and waits for the running pass. */
  public async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    this.listening?.unsubscribe();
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
      await this.recover();
    } catch {
      this.logger.warn(
        { component: 'subscription-mutation-recovery' },
        'Subscription mutation recovery remains pending',
      );
    } finally {
      this.schedule(tickIntervalMs);
    }
  }
  // #endregion
}
