import type { DeletedOrganizationPage } from '../../../../models/recovery/deleted-organization-page.model.js';

/** Reads organization-service's export of deleted organizations as `billing-service`. */
export interface DeletedOrganizationSource {
  // #region Properties
  /**
   * Reads one page after `cursor` (the first page for `null`), outside any transaction.
   * `cursor-rejected` when organization-service refuses the cursor (`400 request.invalid`), for
   * instance after a rotation of its cursor key. Rejects when organization-service cannot answer
   * or answers something else than the contract.
   */
  readonly readPage: (
    cursor: string | null,
    limit: number,
  ) => Promise<DeletedOrganizationPage | 'cursor-rejected'>;
  // #endregion
}
