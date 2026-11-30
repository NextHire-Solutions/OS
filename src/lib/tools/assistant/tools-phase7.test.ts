/*
 * Client-level tools (tools-phase7.ts), 30 Nov audit: portal_pipeline says when Master Inbox can't be read instead of
 * a pipeline of zeros (23 Nov M4), and billing_overview's calendar judges "due — not charged yet" on Eastern days, as
 * its dates are (23 Nov L5). Every source is a stub or an in-memory fake (fake-db.test-helper.ts); no Stripe call.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { FakeDb } from "./fake-db.test-helper.ts";

const mi = new FakeDb();
const CLIENT = { id: "m1", name: "Homebase", aliases: [], portal: { links: [{ id: "p1", name: "Homebase" }] }, stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "active" };
let upcoming: Array<{ date: string; amount: number; clientId: string; every: string }> = [];
mock.module("@/lib/supabase/admin", { namedExports: { createAdminSupabase: () => mi.client() } });
mock.module("@/lib/clients/master-list", { namedExports: { getMasterClientList: async () => ({ clients: [CLIENT] }) } });
mock.module("@/lib/clients/campaign-portals", { namedExports: { campaignPortalView: async () => ({ portals: [{ id: "p1", name: "Homebase" }], campaigns: [] }) } });
mock.module("@/lib/clients/intro-override", { namedExports: { introView: async () => ({}) } });
mock.module("@/lib/clients/stripe-summary", { namedExports: { stripeSummaries: async () => ({ byId: {}, failed: [] }) } });
mock.module("@/lib/clients/billing-account", { namedExports: { getAccountBilling: async () => ({ totals: {}, upcoming, byClient: new Map() }) } });
mock.module("@/lib/tools/master-inbox/inbox/intro-macro", { namedExports: { introContactEmails: () => [], introBrokerage: () => "", introSubject: () => "" } });
mock.module("@/lib/tools/master-inbox/inbox/intro-sender", { namedExports: { introSenderEmail: () => "" } });
mock.module("@/lib/commissions/load", { namedExports: { loadCommissions: async () => ({}) } });
mock.module("@/lib/commissions/stripe-payments", { namedExports: { stripeGet: async () => new Response(JSON.stringify({ data: [], has_more: false })) } });
mock.module("@/lib/identity/team-directory", { namedExports: { listTeamMembers: async () => [] } });
mock.module("@/lib/identity/salespeople", { namedExports: { listSalespeople: async () => ({ people: [] }) } });
mock.module("./tools-phase9.ts", { namedExports: { clientsAsShown: async () => ({ clients: [CLIENT], unavailable: [] }), profileOf: () => ({}) } });
mock.module("@/lib/clients/billing-watch", { namedExports: { blockThreshold: () => 4, blockingEnabled: () => false, openPortalBlocks: async () => [] } });
mock.module("@/lib/clients/payment-links", { namedExports: { openLinks: async () => [] } });
mock.module("@/lib/tools/master-inbox/portals/public-url", { namedExports: { newPortalUrl: (id: string) => `https://os.example/p/${id}` } });

const { portalPipelineTool } = await import("./tools-phase7.ts");

test("portal_pipeline: Master Inbox unreadable is said, never a pipeline of zeros", async () => {
  mi.seed("client_pipeline_entries", [{ client_id: "p1", stage: "hired" }]);
  mi.failing.add("client_pipeline_entries");
  const r = await portalPipelineTool("Homebase");
  mi.failing.delete("client_pipeline_entries");
  assert.ok("error" in r && /could not be read/.test(String(r.error)), JSON.stringify(r));
  const ok = await portalPipelineTool("Homebase");
  assert.ok("total" in ok && ok.total === 1);
});

test("billing_overview's calendar: a charge due today (Eastern) is not 'due — not charged yet' in the evening", async (t) => {
  // 30 Nov 2026, 8:30pm in New York = 1 Dec 01:30 UTC.
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-01T01:30:00Z") });
  upcoming = [
    { date: "2026-11-29", amount: 100, clientId: "m1", every: "month" },
    { date: "2026-11-30", amount: 500, clientId: "m1", every: "month" },
    { date: "2026-12-07", amount: 700, clientId: "m1", every: "month" },
    { date: "2026-12-08", amount: 900, clientId: "m1", every: "month" },
  ];
  mi.seed("os_payment_links", []);
  const { billingOverviewTool } = await import("./tools-phase7.ts");
  const r = await billingOverviewTool({ days: 7 });
  const entries = (r.billingCalendar?.entries ?? []) as Array<{ date: string; state?: string }>;
  assert.deepEqual(entries.map((e) => [e.date, e.state ?? null]), [
    ["2026-11-29", "due — Stripe has not charged it yet"],
    ["2026-11-30", null],
    ["2026-12-07", null],
  ], "today's charge is not overdue, and seven days end on 7 Dec (Eastern), not 8 Dec");
});
