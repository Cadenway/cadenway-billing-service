import {
  GetBillingSubscriptionDetailsInternalResponse,
  ScheduleBillingPlanChangeInternalBody,
  ScheduleBillingPlanChangeInternalHeader,
} from '@cadenway/contracts/validators/internal/billing-service';
import {
  InternalAccess,
  ProblemException,
  requireOrganizationId,
  ZodValidationPipe,
} from '@cadenway/nest-common';
import { Body, Controller, Get, Header, Inject, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';

import { ScheduleReturnToFree } from '../../../../application/use-cases/commands/subscription/schedule-return-to-free/schedule-return-to-free.use-case.js';
import { GetBillingSubscriptionDetails } from '../../../../application/use-cases/queries/subscription/get-billing-subscription-details/get-billing-subscription-details.use-case.js';
import {
  mutationHeaders,
  sendMutationResult,
} from '../../mappers/subscription/mutation-result.mapper.js';

const noQuery = z.object({}).strict();

/** Serves Organisation › Facturation: the subscription details and the return to Free. */
@Controller('internal/v1/billing/subscription')
@InternalAccess({ issuers: ['api-gateway'], actors: ['user'], organization: 'required' })
export class BillingSubscriptionDetailsController {
  // #region Constructor
  /** Receives the details query and the return to Free, `null` without Stripe settlement. */
  public constructor(
    private readonly details: GetBillingSubscriptionDetails,
    @Inject(ScheduleReturnToFree) private readonly returnToFree: ScheduleReturnToFree | null,
  ) {}
  // #endregion

  // #region Methods
  /** `getBillingSubscriptionDetailsInternal`, with the record version as `ETag`. */
  @Get('details')
  @Header('Cache-Control', 'private, no-store')
  public async get(
    @Query(new ZodValidationPipe(noQuery)) _query: z.output<typeof noQuery>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof GetBillingSubscriptionDetailsInternalResponse>> {
    const organizationId = requireOrganizationId();
    let details: unknown;
    try {
      details = await this.details.execute({ organizationId });
    } catch {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
    const parsed = GetBillingSubscriptionDetailsInternalResponse.safeParse(details);
    if (details === null || !parsed.success) {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
    response.setHeader('ETag', `"${String(parsed.data.version)}"`);
    return parsed.data;
  }

  /** `scheduleBillingPlanChangeInternal`: the return to Free at the end of the period. */
  @Put('scheduled-plan-change')
  @Header('Cache-Control', 'private, no-store')
  public async schedule(
    @Query(new ZodValidationPipe(noQuery)) _query: z.output<typeof noQuery>,
    @Body(new ZodValidationPipe(ScheduleBillingPlanChangeInternalBody))
    _body: z.output<typeof ScheduleBillingPlanChangeInternalBody>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const headers = mutationHeaders(request, ScheduleBillingPlanChangeInternalHeader);
    const organizationId = requireOrganizationId();
    if (this.returnToFree === null) {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
    let result;
    try {
      result = await this.returnToFree.execute({ ...headers, organizationId });
    } catch {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
    return sendMutationResult(result, response);
  }
  // #endregion
}
