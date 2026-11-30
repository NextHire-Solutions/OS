/*
 * "A gap is reported, not zeroed" (tools.ts), checked tool by tool (audit 23 Nov M4, re-checked 30 Nov): when a product
 * can't be read, the assistant and Claude must be told so — never handed 0 campaigns, 0 emails sent, an empty week,
 * a smaller sending capacity, no MLS monitors, no sequence steps or "no Client Health record". Every database is an
 * in-memory fake (fake-db.test-helper.ts) with one table made to fail as PostgREST does: `{ data: null, error }`.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { FakeDb } from "./fake-db.test-helper.ts";

const an = new FakeDb();
const ch = new FakeDb();
const as = new FakeDb();
const mi = new FakeDb();
mock.module("@/lib/tools/analytics/supabase", { namedExports: { getAnalyticsSupabase: () => an.client(), analyticsTeamId: () => 2 } });
mock.module("@/lib/tools/client-health/supabase", { namedExports: { getSupabase: () => ch.client() } });
mock.module("@/lib/tools/corofy/supabase", { namedExports: { getCorofySupabase: () => as.client() } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminSupabase: () => mi.client() } });
mock.module("@/lib/tools/analytics/instantly-switch", { namedExports: { ANALYTICS_INSTANTLY_ON: false, instantlyRead: async () => ({ data: [], error: null, count: 0 }) } });
const CLIENT = { id: "c1", name: "Homebase", analyticsClientId: "a1", clientHealthId: "h1", agentSearchClientId: "s1", missing: [] };
mock.module("./identity.ts", {
  namedExports: {
    findClient: async () => ({ match: CLIENT, candidates: [] }),
    resolveAll: async () => [CLIENT],
    normaliseName: (s: string) => s.toLowerCase(),
  },
});
mock.module("./tools-phase7.ts", { namedExports: { matchMasterClient: async () => ({ match: null, candidates: [] }) } });
mock.module("@/lib/clients/master-list", { namedExports: { getMasterClientList: async () => ({ clients: [] }) } });
mock.module("@/lib/tools/client-health/per-lead", { namedExports: { leadSnapshot: () => null } });
mock.module("@/lib/tools/client-health/per-lead-load", { namedExports: { perLeadByHealthId: async () => new Map() } });

const { campaignsForClientTool } = await import("./tools-phase2.ts");
const { clientOverviewTool } = await import("./tools.ts");
const { sendingVolumeTool, clientReplyRatesTool } = await import("./tools-phase5.ts");
const { infrastructureHealthTool } = await import("./tools-phase3.ts");
const { mlsCoverageTool } = await import("./tools-phase6.ts");
const { campaignCopyTool, clientCommercialsTool } = await import("./tools-phase4.ts");

const failing = async <T>(db: FakeDb, table: string, run: () => Promise<T>): Promise<T> => {
  db.failing.add(table);
  try {
    return await run();
  } finally {
    db.failing.delete(table);
  }
};
const said = (r: unknown) => typeof (r as { error?: unknown })?.error === "string" && /could not be read/.test((r as { error: string }).error);

an.seed("campaign_clients", [{ campaign_id: 11, client_id: "a1", excluded: false }]);
an.seed("campaigns_unified", [{ id: "11", name: "Homebase Austin", platform: "emailbison", status: "active", lifetime_emails_sent: 5000, lifetime_unique_replies: 50 }]);

test("campaigns_for_client: Campaign Analytics unreadable is said, never '0 campaigns'", async () => {
  for (const table of ["campaign_clients", "campaigns_unified"]) {
    const r = await failing(an, table, () => campaignsForClientTool("Homebase"));
    assert.ok(said(r), `${table}: ${JSON.stringify(r)}`);
  }
  const ok = await campaignsForClientTool("Homebase");
  assert.ok("total" in ok && ok.total === 1);
});

test("client_overview: campaigns unknown (null) when unreadable, never 0 sent", async () => {
  for (const table of ["campaign_clients", "campaigns_unified"]) {
    const r = await failing(an, table, () => clientOverviewTool("Homebase"));
    assert.ok("campaigns" in r, JSON.stringify(r));
    if (!("campaigns" in r)) return;
    assert.equal(r.campaigns.total, null, table);
    assert.equal(r.campaigns.emailsSent, null, table);
  }
});

test("sending_volume and client_reply_rates: Client Health unreadable is said, never an empty run of weeks", async () => {
  ch.seed("weekly_metrics", [{ client_id: "h1", week_key: new Date().toISOString().slice(0, 10), emails_sent: 100, replies: 2, intros_corofy: 0 }]);
  assert.ok(said(await failing(ch, "weekly_metrics", () => sendingVolumeTool({ weeks: 4 }))));
  assert.ok(said(await failing(ch, "weekly_metrics", () => sendingVolumeTool({ weeks: 4, client: "Homebase" }))));
  assert.ok(said(await failing(ch, "weekly_metrics", () => clientReplyRatesTool({ weeks: 4 }))));
});

test("infrastructure_health: the capacity is unknown when the inboxes can't be read, never a smaller sum", async () => {
  an.seed("sender_emails", [{ id: 1, team_id: 2, archived_at: null, status: "Connected", daily_limit: 30 }]);
  const r = await failing(an, "sender_emails", () => infrastructureHealthTool());
  assert.equal(r.dailySendCapacity.emails, null);
  assert.ok(said(r.dailySendCapacity));
});

test("mls_coverage: Agent Search unreadable is said, never 'no account monitors an MLS'", async () => {
  assert.ok(said(await failing(as, "mls_monitor_state", () => mlsCoverageTool())));
});

test("campaign_copy and client_commercials: unreadable is said, never 'no steps' or 'no Client Health record'", async () => {
  an.seed("sequence_steps", [{ campaign_id: 11, step_order: 1, email_subject: "Hi", email_body: "Body", is_variant: false }]);
  assert.ok(said(await failing(an, "sequence_steps", () => campaignCopyTool("Homebase"))));
  ch.seed("clients", [{ id: "h1", plan: "Growth" }]);
  assert.ok(said(await failing(ch, "clients", () => clientCommercialsTool("Homebase"))));
});
