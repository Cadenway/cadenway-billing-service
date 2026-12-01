import type { DatabaseSchema, SystemTransactionRunner } from '@cadenway/nest-common/database';

import type { SalesRequestRetention } from '../../../../../application/ports/outbound/persistence/requests/sales-request-retention.port.js';

/**
 * Maintains sales requests in system transactions. The publication time comes from the kit's
 * outbox row of the request's event; a row the relay already purged was sent (the purge removes
 * sent rows only), so the request is marked published at the time Billing notices it, which only
 * delays its erasure.
 */
export class DrizzleSalesRequestRetention implements SalesRequestRetention {
  // #region Constructor
  /** Receives the system runner. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /**
   * Copies the relay's send time, oldest published requests first. Requests whose event is still
   * unsent are excluded before the batch is limited, so they can never starve later ones.
   */
  public markPublished(limit: number): Promise<number> {
    return this.system.run(async (scope) => {
      const result = await scope.client.query(
        `with published as (
           select s.id, o.sent_at, o.id is null as purged
           from sales_requests s
           left join outbox_events o on o.id = s.event_id
           where s.published_at is null
             and (o.id is null or (o.status = 'sent' and o.sent_at is not null))
           order by s.submitted_at
           limit $1
           for update of s skip locked
         )
         update sales_requests s
         set published_at = case when published.purged then clock_timestamp() else published.sent_at end
         from published
         where s.id = published.id
         returning s.id`,
        [limit],
      );
      return result.rows.length;
    });
  }

  /** Erases the message and both addresses of requests published long enough ago. */
  public erase(retentionDays: number, limit: number): Promise<number> {
    return this.system.run(async (scope) => {
      const result = await scope.client.query(
        `update sales_requests
         set message = null, contact_email = null, requester_email = null,
             erased_at = clock_timestamp()
         where id in (
           select id from sales_requests
           where erased_at is null and published_at is not null
             and published_at < clock_timestamp() - make_interval(days => $1)
           order by published_at
           limit $2
           for update skip locked
         )
         returning id`,
        [retentionDays, limit],
      );
      return result.rows.length;
    });
  }
  // #endregion
}
