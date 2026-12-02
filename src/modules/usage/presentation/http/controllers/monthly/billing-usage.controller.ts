import { GetBillingUsageInternalResponse } from '@cadenway/contracts/validators/internal/billing-service';
import {
  InternalAccess,
  ProblemException,
  requireOrganizationId,
  ZodValidationPipe,
} from '@cadenway/nest-common';
import { Controller, Get, Header, Query } from '@nestjs/common';
import type { z } from 'zod';

import { GetMonthlyUsage } from '../../../../application/use-cases/queries/monthly/get-monthly-usage/get-monthly-usage.use-case.js';
import { presentBillingUsage } from '../../mappers/monthly/billing-usage.mapper.js';
import { billingUsageQuery } from '../../validation/monthly/billing-usage-query.validation.js';

/**
 * Reads the monthly counters of the gateway's verified organization (`getBillingUsageInternal`).
 * The gateway verifies an active owner membership before calling it.
 */
@Controller('internal/v1/billing/usage')
@InternalAccess({ issuers: ['api-gateway'], actors: ['user'], organization: 'required' })
export class BillingUsageController {
  // #region Constructor
  /** Receives the monthly usage query. */
  public constructor(private readonly usage: GetMonthlyUsage) {}
  // #endregion

  // #region Methods
  /** Returns the contracted fields only, or a 503 while the counters or the plan are unavailable. */
  @Get()
  @Header('Cache-Control', 'private, no-store')
  public async get(
    @Query(new ZodValidationPipe(billingUsageQuery))
    query: z.output<typeof billingUsageQuery>,
  ): Promise<z.output<typeof GetBillingUsageInternalResponse>> {
    const organizationId = requireOrganizationId();
    try {
      const result = await this.usage.execute({ ...query, organizationId });
      if (result === null) throw new ProblemException({ status: 503, code: 'billing.unavailable' });
      const response = GetBillingUsageInternalResponse.safeParse(presentBillingUsage(result));
      if (!response.success)
        throw new ProblemException({ status: 503, code: 'billing.unavailable' });
      return response.data;
    } catch (error: unknown) {
      if (error instanceof ProblemException) throw error;
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
  }
  // #endregion
}
