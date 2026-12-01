import {
  OpenBillingPortalInternalBody,
  OpenBillingPortalInternalResponse,
} from '@cadenway/contracts/validators/internal/billing-service';
import {
  InternalAccess,
  ProblemException,
  requireOrganizationId,
  ZodValidationPipe,
} from '@cadenway/nest-common';
import { Body, Controller, Header, HttpCode, Inject, Post, Query } from '@nestjs/common';
import { z } from 'zod';

import { OpenBillingPortal } from '../../../../application/use-cases/commands/portal/open-billing-portal/open-billing-portal.use-case.js';

const noQuery = z.object({}).strict();

/** Opens the Stripe Billing Portal for the gateway's verified organization. */
@Controller('internal/v1/billing/portal')
@InternalAccess({ issuers: ['api-gateway'], actors: ['user'], organization: 'required' })
export class BillingPortalController {
  // #region Constructor
  /** Binds the portal, or `null` while no portal configuration is set. */
  public constructor(
    @Inject(OpenBillingPortal) private readonly portal: OpenBillingPortal | null,
  ) {}
  // #endregion

  // #region Methods
  /** `openBillingPortalInternal`: never stored nor replayed. */
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  public async post(
    @Query(new ZodValidationPipe(noQuery)) _query: z.output<typeof noQuery>,
    @Body(new ZodValidationPipe(OpenBillingPortalInternalBody))
    body: z.output<typeof OpenBillingPortalInternalBody>,
  ): Promise<z.output<typeof OpenBillingPortalInternalResponse>> {
    const organizationId = requireOrganizationId();
    if (this.portal === null) {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
    let result;
    try {
      result = await this.portal.execute({
        organizationId,
        flow: body.flow,
        returnPath: body.returnPath,
      });
    } catch {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
    if (result.status === 'customer-missing') {
      throw new ProblemException({ status: 409, code: 'billing.customer-missing' });
    }
    const response = OpenBillingPortalInternalResponse.safeParse({ url: result.url });
    if (!response.success) throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    return response.data;
  }
  // #endregion
}
