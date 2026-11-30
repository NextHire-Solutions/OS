/*
 * infrastructure_health and inbox_deliverability (audit 23 Nov M2 + M3, re-checked 30 Nov): only our team's inboxes
 * that EmailBison still has — one deleted there keeps its sender_emails row with archived_at set, as the Inboxes page
 * knows — and the worst bounce RATES of the whole fleet, not of the 40 inboxes with the most bounces. Analytics is an
 * in-memory fake (fake-db.test-helper.ts), with PostgREST's 1,000-row answers.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { FakeDb, type Row } from "./fake-db.test-helper.ts";

const an = new FakeDb();
const none = new FakeDb();
mock.module("@/lib/tools/analytics/supabase", { namedExports: { getAnalyticsSupabase: () => an.client(), analyticsTeamId: () => 2 } });
mock.module("@/lib/tools/corofy/supabase", { namedExports: { getCorofySupabase: () => none.client() } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminSupabase: () => none.client() } });
mock.module("@/lib/tools/client-health/supabase", { namedExports: { getSupabase: () => none.client() } });
mock.module("@/lib/tools/analytics/instantly-switch", { namedExports: { ANALYTICS_INSTANTLY_ON: false, instantlyRead: async () => ({ data: [], error: null }) } });
mock.module("./identity.ts", { namedExports: { findClient: async () => ({ match: null, candidates: [] }) } });

const { infrastructureHealthTool } = await import("./tools-phase3.ts");
const { inboxDeliverabilityTool } = await import("./tools-phase4.ts");

let id = 0;
const inbox = (o: Partial<Row>): Row => ({ id: ++id, team_id: 2, archived_at: null, status: "Connected", daily_limit: 30, email: `i${id}@x.com`, domain: "x.com", lifetime_sent: 1000, lifetime_bounced: 5, lifetime_replied: 3, ...o });

test("infrastructure_health counts only the inboxes EmailBison still has, of our team", async () => {
  an.seed("sender_emails", [
    ...Array.from({ length: 1200 }, () => inbox({})),
    ...Array.from({ length: 300 }, () => inbox({ status: "Not connected" })),
    // Deleted in EmailBison (kept for their sends), several last seen Connected; and another team's.
    ...Array.from({ length: 400 }, () => inbox({ status: "Not connected", archived_at: "2026-11-19T00:00:00Z" })),
    ...Array.from({ length: 80 }, () => inbox({ archived_at: "2026-11-19T00:00:00Z" })),
    ...Array.from({ length: 50 }, () => inbox({ team_id: 7 })),
  ]);
  const r = await infrastructureHealthTool();
  assert.equal(r.emailBison.total, 1500);
  assert.equal(r.emailBison.byStatus["Not connected"], 300);
  assert.equal(r.emailBison.byStatus.Connected, 1200);
  assert.deepEqual(r.dailySendCapacity, { emails: 1200 * 30, fromConnectedInboxes: 1200 });
});

test("inbox_deliverability: the highest bounce RATE in the fleet is found, though 40+ inboxes have more bounces", async () => {
  id = 0;
  an.seed("sender_emails", [
    // 60 big senders with many bounces at a low rate (1%).
    ...Array.from({ length: 60 }, () => inbox({ lifetime_sent: 10_000, lifetime_bounced: 100 })),
    // The one that hurts: 20% on 250 sent, 50 bounces.
    inbox({ email: "worst@x.com", lifetime_sent: 250, lifetime_bounced: 50 }),
    // Deleted in EmailBison: never named, however bad.
    inbox({ email: "gone@x.com", lifetime_sent: 300, lifetime_bounced: 150, archived_at: "2026-11-19T00:00:00Z" }),
  ]);
  const r = await inboxDeliverabilityTool({ limit: 10 });
  assert.ok(!("error" in r));
  if ("error" in r) return;
  assert.equal(r.worst[0].inbox, "worst@x.com");
  assert.ok(!r.worst.some((w) => w.inbox === "gone@x.com"), "an inbox deleted in EmailBison is not ranked");
});

test("inbox_deliverability reads past 1,000 qualifying inboxes", async () => {
  id = 0;
  an.seed("sender_emails", [...Array.from({ length: 1500 }, () => inbox({ lifetime_bounced: 1 })), inbox({ email: "late@x.com", lifetime_bounced: 90 })]);
  const r = await inboxDeliverabilityTool({ limit: 3 });
  if ("error" in r) return assert.fail(r.error);
  assert.equal(r.worst[0].inbox, "late@x.com");
});
