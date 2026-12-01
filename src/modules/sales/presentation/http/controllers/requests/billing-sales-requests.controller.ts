import {
  SubmitBillingSalesRequestInternalBody,
  SubmitBillingSalesRequestInternalHeader,
  SubmitBillingSalesRequestInternalResponse,
} from '@cadenway/contracts/validators/internal/billing-service';
import {
  InternalAccess,
  principalOf,
  ProblemException,
  requireOrganizationId,
  ZodValidationPipe,
} from '@cadenway/nest-common';
import { Body, Controller, Header, HttpCode, Inject, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

import { SubmitSalesRequest } from '../../../../application/use-cases/commands/requests/submit-sales-request/submit-sales-request.use-case.js';

const noQuery = z.object({}).strict();

/** Records an Enterprise sales request for the gateway's verified organization. */
@Controller('internal/v1/billing/sales-requests')
@InternalAccess({ issuers: ['api-gateway'], actors: ['user'], organization: 'required' })
export class BillingSalesRequestsController {
  // #region Constructor
  /** Binds the request, or `null` while sales requests are disabled. */
  public constructor(
    @Inject(SubmitSalesRequest) private readonly requests: SubmitSalesRequest | null,
  ) {}
  // #endregion

  // #region Methods
  /** `submitBillingSalesRequestInternal`: `202` with the new or the recent request. */
  @Post()
  @HttpCode(202)
  @Header('Cache-Control', 'private, no-store')
  public async post(
    @Query(new ZodValidationPipe(noQuery)) _query: z.output<typeof noQuery>,
    @Req() request: Request,
    @Body(new ZodValidationPipe(SubmitBillingSalesRequestInternalBody))
    body: z.output<typeof SubmitBillingSalesRequestInternalBody>,
  ): Promise<z.output<typeof SubmitBillingSalesRequestInternalResponse>> {
    const principal = principalOf(request);
    if (principal === undefined) {
      throw new ProblemException({ status: 401, code: 'auth.token-missing' });
    }
    if (principal.actor.type !== 'user' || principal.actor.id === null) {
      throw new ProblemException({ status: 403, code: 'auth.actor-not-allowed' });
    }
    const keys = request.headersDistinct['idempotency-key'];
    const header = SubmitBillingSalesRequestInternalHeader.safeParse({
      'Idempotency-Key': keys?.length === 1 ? keys[0] : undefined,
    });
    if (!header.success) {
      throw new ProblemException({
        status: 400,
        code: 'request.invalid',
        details: { issues: [{ in: 'header', path: 'Idempotency-Key', code: 'invalid_format' }] },
      });
    }
    const organizationId = requireOrganizationId();
    if (this.requests === null) {
      throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
    const result = await this.requests
      .execute({
        organizationId,
        actorId: principal.actor.id,
        idempotencyKey: header.data['Idempotency-Key'],
        plan: body.plan,
        teamSize: body.teamSize,
        message: body.message,
        contactEmail: body.contactEmail,
      })
      .catch(() => ({ status: 'unavailable' as const }));
    switch (result.status) {
      case 'accepted': {
        const response = SubmitBillingSalesRequestInternalResponse.safeParse(result.receipt);
        if (response.success) return response.data;
        throw new ProblemException({ status: 503, code: 'billing.unavailable' });
      }
      case 'contact-email-required':
        throw new ProblemException({ status: 409, code: 'billing.contact-email-required' });
      case 'in-progress':
        throw new ProblemException({ status: 409, code: 'idempotency.request-in-progress' });
      case 'key-reused':
        throw new ProblemException({ status: 422, code: 'idempotency.key-reused' });
      case 'unavailable':
        throw new ProblemException({ status: 503, code: 'billing.unavailable' });
    }
  }
  // #endregion
}
