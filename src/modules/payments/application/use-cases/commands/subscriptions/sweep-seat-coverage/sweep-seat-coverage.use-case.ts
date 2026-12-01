import type { SeatCoverageCandidates } from '../../../../ports/outbound/persistence/subscriptions/seat-coverage-candidates.port.js';

const batchSize = 20;

/**
 * Walks the Team records so that seat coverage follows membership changes: every pass first
 * handles the renewals that wait for the active seats, then the next page of Team records
 * after a cursor that wraps around, so a failing organization never holds back the others.
 */
export class SweepSeatCoverage {
  // #region Properties
  /** Last organization of the previous page, `null` to start from the beginning. */
  private cursor: string | null = null;

  /** Last organization of the previous renewal batch, so failing renewals never starve others. */
  private renewalCursor: string | null = null;
  // #endregion

  // #region Constructor
  /** Binds the candidate listing and the per-organization coverage, run in its tenant scope. */
  public constructor(
    private readonly candidates: SeatCoverageCandidates,
    private readonly cover: (organizationId: string) => Promise<unknown>,
  ) {}
  // #endregion

  // #region Methods
  /** Returns how many organizations this pass checked. */
  public async execute(): Promise<number> {
    const renewals = await this.candidates.renewals(this.renewalCursor, batchSize);
    this.renewalCursor = renewals.length < batchSize ? null : (renewals.at(-1) ?? null);
    const page = await this.candidates.page(this.cursor, batchSize);
    this.cursor = page.length < batchSize ? null : (page.at(-1) ?? null);
    const organizations = [...new Set([...renewals, ...page])];
    for (const organizationId of organizations) {
      await this.cover(organizationId).catch(() => undefined);
    }
    return organizations.length;
  }
  // #endregion
}
