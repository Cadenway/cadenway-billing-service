import { ListBillingPlansInternalResponse } from '@cadenway/contracts/validators/internal/billing-service';
import { InternalAccess, ProblemException, ZodValidationPipe } from '@cadenway/nest-common';
import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';

import { ListBillingPlans } from '../../../../application/use-cases/queries/catalog/list-billing-plans/list-billing-plans.use-case.js';

const noQuery = z.object({}).strict();

/**
 * Serves the plan catalog to the gateway's user requests. An organization claim is accepted and
 * ignored: the catalog holds no organization data, so a 200 may stay five minutes in the browser.
 */
@Controller('internal/v1/billing/plans')
@InternalAccess({ issuers: ['api-gateway'], actors: ['user'], organization: 'optional' })
export class BillingPlansController {
  // #region Constructor
  /** Receives the catalog query. */
  public constructor(private readonly plans: ListBillingPlans) {}
  // #endregion

  // #region Methods
  /** Returns the contracted catalog or `503 billing.unavailable` when prices cannot be read. */
  @Get()
  public async list(
    @Query(new ZodValidationPipe(noQuery)) _query: z.output<typeof noQuery>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof ListBillingPlansInternalResponse>> {
    let catalog: unknown;
    try {
      catalog = await this.plans.execute();
    } catch {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
    const parsed = ListBillingPlansInternalResponse.safeParse(catalog);
    if (!parsed.success) throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    response.setHeader('Cache-Control', 'private, max-age=300');
    return parsed.data;
  }
  // #endregion
}
