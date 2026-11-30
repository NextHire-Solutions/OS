import { test, mock } from "node:test";
import assert from "node:assert/strict";

/*
 * Settings are diffed against EmailBison's values NOW, not the 30-minute cache (audit 23 Nov, M8). The limit pair
 * travels together, so changing new-leads-per-day re-sent the CACHED daily limit and put back an older value set in
 * EmailBison since. The Settings tab and the connector's campaign_limits both read through readSettings.
 */
const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

const cached = { id: 55, name: "Acme 3", max_emails_per_day: 1000, max_new_leads_per_day: 500, plain_text: false, open_tracking: false, can_unsubscribe: true, include_auto_replies_in_stats: false, sequence_prioritization: "followups" };
let cacheError: string | null = null;
function from() {
  const b: Record<string, unknown> = { select: () => b, eq: () => b, maybeSingle: async () => (cacheError ? { data: null, error: { message: cacheError } } : { data: { ...cached }, error: null }) };
  return b;
}
let mod: typeof import("./settings-update.ts");
test("setup", { skip }, async () => {
  mock.module("@/lib/tools/analytics/supabase", { namedExports: { getAnalyticsSupabase: () => ({ from }) } });
  mock.module("@/lib/tools/analytics/emailbison/client.ts", { namedExports: { createEmailBisonClient: () => ({}) } });
  mod = await import("./settings-update.ts");
});

test("someone lowered the daily limit in EmailBison to 500; changing new leads to 400 sends 500, not the cached 1,000", { skip }, async () => {
  const before = await mod.readSettings(55, 2, async () => ({ id: 55, max_emails_per_day: 500, max_new_leads_per_day: 500, status: "active" }));
  assert.equal(before?.max_emails_per_day, 500);
  const { changed, conflict } = mod.planSettings(before!, { max_new_leads_per_day: 400 });
  assert.deepEqual(changed, { max_new_leads_per_day: 400, max_emails_per_day: 500 });
  assert.equal(conflict, null);
});

test("a value already set in EmailBison is said as unchanged, not re-sent", { skip }, async () => {
  const before = await mod.readSettings(55, 2, async () => ({ max_emails_per_day: 2000, max_new_leads_per_day: 500 }));
  assert.deepEqual(mod.planSettings(before!, { max_emails_per_day: 2000 }).changed, {});
});

test("EmailBison unreadable: an error, never a diff against the cache", { skip }, async () => {
  await assert.rejects(mod.readSettings(55, 2, async () => { throw new Error("EmailBison 503"); }), /could not be read, so nothing was changed/);
});

test("the cache read failing is an error, not 'campaign not found'", { skip }, async () => {
  cacheError = "timeout";
  try {
    await assert.rejects(mod.readSettings(55, 2, async () => ({})), /campaigns: timeout/);
  } finally {
    cacheError = null;
  }
});
