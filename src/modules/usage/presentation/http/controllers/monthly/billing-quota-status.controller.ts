import { GetBillingQuotaStatusInternalResponse } from '@cadenway/contracts/validators/internal/billing-service';
import {
  InternalAccess,
  principalOf,
  ProblemException,
  requireOrganizationId,
} from '@cadenway/nest-common';
import { Controller, Get, Header, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import { GetBillingQuotaStatus } from '../../../../application/use-cases/queries/monthly/get-billing-quota-status/get-billing-quota-status.use-case.js';
import { presentBillingQuotaStatus } from '../../mappers/monthly/billing-quota-status.mapper.js';

/**
 * Tells the enforcing services whether the signed organization has used up a monthly allowance
 * (`getBillingQuotaStatusInternal`). Only api-gateway and automation-service call it, each as its
 * own system actor, for the organization of the verified claim. Every failure to read the counters
 * or the plan answers `503 billing.unavailable`, on which the callers fail open.
 */
@Controller('internal/v1/billing/quota-status')
@InternalAccess({
  issuers: ['api-gateway', 'automation-service'],
  actors: ['system'],
  organization: 'required',
})
export class BillingQuotaStatusController {
  // #region Constructor
  /** Receives the quota status query. */
  public constructor(private readonly status: GetBillingQuotaStatus) {}
  // #endregion

  // #region Methods
  /**
   * Returns the contracted fields only. A status may be kept for 60 seconds by the caller; an
   * error response is never stored.
   */
  @Get()
  @Header('Cache-Control', 'private, no-store')
  public async get(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof GetBillingQuotaStatusInternalResponse>> {
    const principal = principalOf(request);
    if (principal === undefined)
      throw new ProblemException({ status: 401, code: 'auth.token-missing' });
    if (principal.actor.id !== principal.issuer) {
      throw new ProblemException({ status: 403, code: 'auth.actor-not-allowed' });
    }
    if (Object.keys(request.query).length !== 0) {
      throw new ProblemException({
        status: 400,
        code: 'request.invalid',
        details: { issues: [{ in: 'query', path: '', code: 'unrecognized_keys' }] },
      });
    }

    const organizationId = requireOrganizationId();
    let body: z.output<typeof GetBillingQuotaStatusInternalResponse>;
    try {
      const result = await this.status.execute({ organizationId });
      if (result === null) throw new ProblemException({ status: 503, code: 'billing.unavailable' });
      body = GetBillingQuotaStatusInternalResponse.parse(presentBillingQuotaStatus(result));
    } catch {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
    response.setHeader('Cache-Control', 'private, max-age=60');
    return body;
  }
  // #endregion
}
