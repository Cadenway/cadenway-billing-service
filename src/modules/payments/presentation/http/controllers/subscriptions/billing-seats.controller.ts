import {
  UpdateBillingSeatsInternalBody,
  UpdateBillingSeatsInternalHeader,
} from '@cadenway/contracts/validators/internal/billing-service';
import {
  InternalAccess,
  ProblemException,
  requireOrganizationId,
  ZodValidationPipe,
} from '@cadenway/nest-common';
import { Body, Controller, Header, Inject, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';

import { UpdateBillingSeats } from '../../../../application/use-cases/commands/subscriptions/update-billing-seats/update-billing-seats.use-case.js';
import {
  mutationHeaders,
  sendMutationResult,
} from '../../mappers/subscriptions/mutation-result.mapper.js';

const noQuery = z.object({}).strict();

/** Changes the seat quantity of the gateway's verified organization. */
@Controller('internal/v1/billing/subscription/seats')
@InternalAccess({ issuers: ['api-gateway'], actors: ['user'], organization: 'required' })
export class BillingSeatsController {
  // #region Constructor
  /** Binds the seat change, or `null` while Stripe settlement is disabled. */
  public constructor(
    @Inject(UpdateBillingSeats) private readonly seats: UpdateBillingSeats | null,
  ) {}
  // #endregion

  // #region Methods
  /** Validates the headers and body, then runs the seat change under its reservation. */
  @Put()
  @Header('Cache-Control', 'private, no-store')
  public async put(
    @Query(new ZodValidationPipe(noQuery)) _query: z.output<typeof noQuery>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body(new ZodValidationPipe(UpdateBillingSeatsInternalBody))
    body: z.output<typeof UpdateBillingSeatsInternalBody>,
  ): Promise<unknown> {
    const headers = mutationHeaders(request, UpdateBillingSeatsInternalHeader);
    const organizationId = requireOrganizationId();
    if (this.seats === null)
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    let result;
    try {
      result = await this.seats.execute({ ...headers, organizationId, quantity: body.quantity });
    } catch {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
    return sendMutationResult(result, response);
  }
  // #endregion
}
