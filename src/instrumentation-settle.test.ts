/*
 * The payment-link settle job started by the boot hook (audit, 30 Nov; 23 Nov J7): it edits client records in every
 * tool, so it runs on Railway only — never from a local server pointed at the live database — and a slow pass is
 * never overlapped by the next three-minute tick.
 *
 * Every module register() would load is mocked and the clock is mocked: nothing is read or written.
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

let settleCalls = 0;
let release: () => void = () => {};
const none = () => "disabled";

mock.module("./lib/tools/analytics/sync/scheduler", { namedExports: { ensureScheduler: none } });
mock.module("./lib/tools/client-health/sync/scheduler", { namedExports: { ensureClientHealthScheduler: none } });
mock.module("./lib/tools/master-inbox/sync/scheduler", { namedExports: { ensureCronScheduler: none } });
mock.module("./lib/tools/onboarding/scheduler", { namedExports: { ensureOnboardingScheduler: none } });
mock.module("./lib/reconcile/scheduler", { namedExports: { ensureReconcileScheduler: none } });
mock.module("./lib/clients/usage-billing/model", { namedExports: { schedulerAllowed: () => false } });
mock.module("./lib/tools/client-health/cycle-pause-model", { namedExports: { cyclePauseScheduled: () => false } });
// The warm-ups and the other jobs register() starts: inert.
mock.module("./lib/supabase/admin", { namedExports: { createAdminSupabase: () => ({ from: () => ({ select: async () => ({ data: [] }) }) }) } });
mock.module("./lib/tools/master-inbox/inbox/open-responses", { namedExports: { openResponsesThreadIds: async () => [] } });
mock.module("./lib/tools/analytics/inbox-positives-load", { namedExports: { loadReplies: async () => null } });
mock.module("./lib/clients/master-list", { namedExports: { getMasterClientList: async () => ({ clients: [] }) } });
mock.module("./lib/status/store", { namedExports: { getAllSnapshots: async () => [] } });
mock.module("./lib/workspace/badges", { namedExports: { loadRailBadges: async () => ({}) } });
mock.module("./lib/workspace/overview", { namedExports: { getOverview: async () => null } });
mock.module("./lib/workspace/performance", { namedExports: { getPerformance: async () => null } });
mock.module("./lib/clients/stripe-payment-watch", { namedExports: { paymentWatchAllowed: () => false, runPaymentWatch: async () => ({}) } });
mock.module("./lib/clients/campaign-portals", { namedExports: { assignAutoRoutes: async () => ({ assigned: 0 }) } });
mock.module("./lib/clients/billing-watch", { namedExports: { runBillingWatch: async () => ({}) } });
mock.module("./lib/tools/tickets/runner", { namedExports: { runTicketsSync: async () => ({ synced: [], woke: 0 }) } });
mock.module("./lib/tools/master-inbox/late-introductions", { namedExports: { sweepLateIntroductions: async () => ({ seen: 0, failed: [] }) } });
mock.module("./lib/tools/master-inbox/relay/relay", { namedExports: { sweepBrokerageRelay: async () => ({ outcomes: {}, errors: [] }) } });
mock.module("./lib/crm-preview/market", { namedExports: { warmMarkets: async () => {} } });
mock.module("./lib/clients/campaign-agents/run", { namedExports: { runCampaignAgentJobs: async () => ({ jobs: 0, finished: [], notes: [] }) } });
mock.module("./lib/clients/payment-links", {
  namedExports: {
    settle: () => {
      settleCalls += 1;
      return new Promise<number>((done) => { release = () => done(0); });
    },
  },
});

for (const k of ["OS_BACKGROUND_DISABLED", "RAILWAY_ENVIRONMENT", "RAILWAY_ENVIRONMENT_NAME", "MASTER_INBOX_SLACK_CHANNEL_INTERESTED"]) delete process.env[k];
process.env.NEXT_RUNTIME = "nodejs";
process.env.MASTER_INBOX_SUPABASE_URL = "http://supabase.test";
process.env.OS_TICKETS_SYNC = "0";
process.env.OS_BROKERAGE_RELAY = "0";
process.env.OS_MARKET_MEMORY = "0";
process.env.OS_CAMPAIGN_AGENTS = "0";
process.env.OS_BILLING_WATCH_ENABLED = "0";

const { register } = await import("./instrumentation.ts");
const settleNow = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

test("settling runs on Railway only, and a slow pass is never overlapped", async () => {
  mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  for (const m of ["log", "error"] as const) mock.method(console, m, () => {});
  await register();

  // A local server pointed at the live database: never.
  mock.timers.tick(180_000);
  await settleNow();
  mock.timers.tick(180_000);
  await settleNow();
  assert.equal(settleCalls, 0, "not on Railway");

  process.env.RAILWAY_ENVIRONMENT = "production";
  mock.timers.tick(180_000);
  await settleNow();
  assert.equal(settleCalls, 1);
  mock.timers.tick(180_000); // the first pass is still running
  await settleNow();
  assert.equal(settleCalls, 1, "not overlapped");
  release();
  await settleNow();
  mock.timers.tick(180_000);
  await settleNow();
  assert.equal(settleCalls, 2, "the next tick after it finished runs");
  release();
  mock.timers.reset();
  delete process.env.RAILWAY_ENVIRONMENT;
});
