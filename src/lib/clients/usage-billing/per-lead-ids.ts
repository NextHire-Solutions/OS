/*
 * Who is on pay per lead, as one set of os_clients ids — for the two guards that hang off it (30 Nov 2026, the client:
 * "All introductions for clients who are not on the Pay Per Lead model must always be sent from Nicole"):
 *
 *   · the brokerage hand-off goes live only for a client on pay per lead (relay/relay.ts);
 *   · for every other client an introduction goes from Nicole's mailbox (inbox/intro-guard.ts).
 *
 * On pay per lead = it has a row in os_usage_billing_settings, test or live: the rule Client Health measures these clients
 * by (client-health/per-lead.ts, usage-billing/caps.ts perLeadClients) and the Interested column follows
 * (interested-column.ts). BrokerStaffer's own record has a test row, so its own campaigns keep handing off to its sales
 * team.
 *
 * A read that fails THROWS: never "nobody is on pay per lead" said by accident, never "everybody is". Each caller fails
 * closed on it (no live hand-off; an introduction must go from Nicole).
 *
 * No I/O here: the caller runs the query through whichever client it already holds and hands the answer in, so the same
 * rule serves the relay's injected `os()` and the send path's admin client, and is tested without either.
 */

export const PER_LEAD_TABLE = "os_usage_billing_settings";

type QueryResult = { data: unknown; error: { message: string } | null };

/** The os_clients ids with a pay-per-lead row, from `select("os_client_id")` on os_usage_billing_settings. Throws on a failed read. */
export function perLeadIdsFrom(res: QueryResult): Set<string> {
  if (res.error) throw new Error(`${PER_LEAD_TABLE}: ${res.error.message}`);
  if (!Array.isArray(res.data)) throw new Error(`${PER_LEAD_TABLE}: no rows came back`);
  const ids = new Set<string>();
  for (const r of res.data as Array<Record<string, unknown>>) {
    const id = typeof r?.os_client_id === "string" ? r.os_client_id.trim() : "";
    if (id) ids.add(id);
  }
  return ids;
}
