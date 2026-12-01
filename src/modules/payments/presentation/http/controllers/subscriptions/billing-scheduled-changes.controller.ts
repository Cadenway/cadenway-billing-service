import {
  CancelBillingPlanChangeInternalHeader,
  CancelBillingSeatChangeInternalHeader,
} from '@cadenway/contracts/validators/internal/billing-service';
import {
  InternalAccess,
  ProblemException,
  requireOrganizationId,
  ZodValidationPipe,
} from '@cadenway/nest-common';
import { Controller, Delete, Header, Inject, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';

import type { MutationResult } from '../../../../application/models/subscriptions/mutation-result.model.js';
import { CancelBillingPlanChange } from '../../../../application/use-cases/commands/subscriptions/cancel-billing-plan-change/cancel-billing-plan-change.use-case.js';
import { CancelBillingSeatChange } from '../../../../application/use-cases/commands/subscriptions/cancel-billing-seat-change/cancel-billing-seat-change.use-case.js';
import {
  mutationHeaders,
  sendMutationResult,
} from '../../mappers/subscriptions/mutation-result.mapper.js';

const noQuery = z.object({}).strict();

/** Cancels the scheduled seat decrease or the scheduled return to Free. */
@Controller('internal/v1/billing/subscription')
@InternalAccess({ issuers: ['api-gateway'], actors: ['user'], organization: 'required' })
export class BillingScheduledChangesController {
  // #region Constructor
  /** Binds both cancellations, or `null` while Stripe settlement is disabled. */
  public constructor(
    @Inject(CancelBillingSeatChange) private readonly seats: CancelBillingSeatChange | null,
    @Inject(CancelBillingPlanChange) private readonly plans: CancelBillingPlanChange | null,
  ) {}
  // #endregion

  // #region Methods
  /** `cancelBillingSeatChangeInternal`: answers `204` with the record version. */
  @Delete('scheduled-seat-change')
  @Header('Cache-Control', 'private, no-store')
  public async cancelSeatChange(
    @Query(new ZodValidationPipe(noQuery)) _query: z.output<typeof noQuery>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const headers = mutationHeaders(request, CancelBillingSeatChangeInternalHeader);
    const organizationId = requireOrganizationId();
    const seats = this.seats;
    return sendMutationResult(
      await this.run(seats === null ? null : () => seats.execute({ ...headers, organizationId })),
      response,
    );
  }

  /** `cancelBillingPlanChangeInternal`: answers `204` with the record version. */
  @Delete('scheduled-plan-change')
  @Header('Cache-Control', 'private, no-store')
  public async cancelPlanChange(
    @Query(new ZodValidationPipe(noQuery)) _query: z.output<typeof noQuery>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const headers = mutationHeaders(request, CancelBillingPlanChangeInternalHeader);
    const organizationId = requireOrganizationId();
    const plans = this.plans;
    return sendMutationResult(
      await this.run(plans === null ? null : () => plans.execute({ ...headers, organizationId })),
      response,
    );
  }

  /** Answers `503 billing.unavailable` when the operation is disabled or fails unexpectedly. */
  private async run(operation: (() => Promise<MutationResult>) | null): Promise<MutationResult> {
    if (operation === null)
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    try {
      return await operation();
    } catch {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
  }
  // #endregion
}
