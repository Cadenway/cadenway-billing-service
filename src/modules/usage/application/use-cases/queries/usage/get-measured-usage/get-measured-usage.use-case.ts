import type { ActiveUsageReader } from '../../../../ports/outbound/persistence/usage/active-usage-reader.port.js';
import type { GetMeasuredUsageInput } from './get-measured-usage.input.js';
import type { GetMeasuredUsageOutput } from './get-measured-usage.output.js';

/** Reads the seats and storage in use; `null` without a verified usage baseline. */
export class GetMeasuredUsage {
  // #region Constructor
  /** Receives the verified usage reader. */
  public constructor(private readonly usage: ActiveUsageReader) {}
  // #endregion

  // #region Methods
  /** Answers only from a ready generation whose delivery continuity is proven. */
  public async execute(input: GetMeasuredUsageInput): Promise<GetMeasuredUsageOutput | null> {
    const totals = await this.usage.read(input.organizationId);
    return totals === null
      ? null
      : { seatsInUse: totals.seats, storageBytesUsed: totals.storageBytes };
  }
  // #endregion
}
