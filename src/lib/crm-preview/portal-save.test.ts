/*
 * A real client's save from the new portal (portal-save.ts, 28 Oct): the current portal's own save code runs — the
 * same rows, the same side effects — on that client's rows only, and nothing at all while the portal is switched off
 * or held for an unpaid invoice.
 *
 * The handlers are the real ones (the OS's copies of Master Inbox app/api/portal/[token]/*) against a fake database;
 * everything they set off outside (blocklists, the DNC stop, Slack, the Introduction webhook, Follow Up Boss) is
 * recorded here instead of sent.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { createClient } from "@supabase/supabase-js";

import { FakePostgrest } from "../tools/master-inbox/test/fake-postgrest.ts";
import { STAGE_ORDER } from "../tools/master-inbox/portals/stages-shared.ts";
import type { DemoResult } from "./demo.ts";
import type { AgentRow } from "./demo-market.ts";

const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

const fake = new FakePostgrest();
/*
 * The DNC List's dedup_key is a generated column (Master Inbox migration 0042: a company's lower(domain), an agent's
 * lower(email), else null — and nulls never clash); the fake database has none, so it is worked out here, as the
 * database would, for what is written.
 */
const dedupKey = (r: Record<string, unknown>) => {
  const v = r.kind === "company" ? r.domain : r.email;
  return typeof v === "string" && v ? v.toLowerCase() : `null:${Math.random()}`;
};
const dbFetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.pathname.endsWith("/client_dnc_entries") && init?.method === "POST" && typeof init.body === "string") {
    const body = JSON.parse(init.body) as Record<string, unknown> | Array<Record<string, unknown>>;
    const rows = (Array.isArray(body) ? body : [body]).map((r) => ({ ...r, dedup_key: dedupKey(r) }));
    init = { ...init, body: JSON.stringify(Array.isArray(body) ? rows : rows[0]) };
  }
  return fake.fetch(input, init);
};
const db = createClient("https://supabase.test", "fake", { auth: { persistSession: false }, global: { fetch: dbFetch as typeof fetch } });

const PORTAL = "54322dcf-7392-4022-918c-990ebc8469b8";
const OTHER = "11111111-1111-4111-8111-111111111111";
const TOKEN = "bs-token-not-real";

/* Everything set off outside, in order. */
type Sent = { what: string; args: unknown[] };
const sent: Sent[] = [];
const record = (what: string, out?: unknown) => async (...args: unknown[]) => {
  sent.push({ what, args });
  return out;
};
const sentOf = (what: string) => sent.filter((s) => s.what === what);
let afters: Array<() => unknown> = [];
let hold: unknown = null;
let agentDb: AgentRow[] = [];
/* Agent-database lookups so far, and how many answer before the next one fails (the other records of an address, 11 Nov). */
let lookups = 0;
let lookupsBeforeFailing = Infinity;
/* The portal's market context unreadable (the client record, its campaigns). */
let contextFails = false;
let matching: { ids: string[]; total: number } = { ids: [], total: 0 };
let fubOutcome: unknown = { ok: true, mode: "created", personId: "p1" };
/* Prospects ↔ campaign (2 Nov): the agents in the client's campaigns, and whether recording a change fails. */
let campaignAgents: string[] = [];
let recordFails = false;
/* What recording a change answers for the sync's mode ("off": the run won't act on it), and whether letting go fails. */
let recordMode = "test";
let forgetFails = false;
/* The agent database's v_agent_campaigns, as the portal shows each agent's campaigns. */
let shownDb = new Map<string, Array<{ provider: string; id: string; name: string | null }>>();

let runPortalAction: (portalId: string, action: unknown, who: string, role?: "client" | "staff") => Promise<DemoResult>;

if (canMock) {
  for (const m of ["log", "warn", "error", "info"] as const) mock.method(console, m, () => {});
  process.env.CLIENT_PORTALS_ENABLED = "true";
  const realNext = await import("next/server");
  mock.module("next/server", { namedExports: { ...realNext, after: (fn: () => unknown) => void afters.push(fn) } });
  mock.module("../supabase/admin", { namedExports: { createAdminSupabase: () => db } });
  const realBlock = await import("../tools/master-inbox/portals/enforce-blocklist.ts");
  const pushed = { pushedInstantly: true, pushedEmailBison: true, error: null };
  mock.module("../tools/master-inbox/portals/enforce-blocklist", {
    namedExports: { ...realBlock, enforceBlocklist: record("blockEmail", pushed), enforceDomainBlocklist: record("blockDomain", pushed) },
  });
  mock.module("../tools/master-inbox/portals/stop-person", { namedExports: { stopEntries: record("stop"), selectBrokerStafferWorkspace: async () => {} } });
  mock.module("../tools/master-inbox/webhooks/slack-portal", {
    namedExports: {
      notifyPortalStageChange: record("slack.stage"),
      notifyPortalNoteAdded: record("slack.note"),
      notifyPortalDncChange: record("slack.dnc"),
      notifyPortalDncBulkAdd: record("slack.dncBulk"),
      notifyPortalAgentChange: record("slack.agent"),
      notifyPortalTeamChange: record("slack.team"),
      notifyPortalIntroductionForThreads: record("slack.introThreads"),
    },
  });
  mock.module("../tools/master-inbox/webhooks/n8n-introduction", { namedExports: { notifyIntroduction: record("introduction"), notifyIntroductionForThreads: record("introductionThreads") } });
  mock.module("../tools/master-inbox/integrations/push-pipeline-entry", {
    namedExports: {
      pushPipelineEntryToFub: async (...args: unknown[]) => {
        sent.push({ what: "fub.push", args });
        return fubOutcome;
      },
      pushIntroPipelineEntriesForThreadsToFub: record("fub.pushThreads"),
    },
  });
  const realFub = await import("../tools/master-inbox/integrations/followup-boss.ts");
  mock.module("../tools/master-inbox/integrations/followup-boss", {
    namedExports: {
      ...realFub,
      verifyApiKey: async (key: string) => {
        sent.push({ what: "fub.verify", args: [key] });
        return key === "good-fub-key" ? { ok: true, account: { name: "Eddy's FUB", email: null } } : { ok: false, status: 401, error: "Unauthorized" };
      },
    },
  });
  mock.module("../tools/master-inbox/portals/billing-hold", { namedExports: { portalBillingHold: async () => hold } });
  mock.module("../portal-usage/usage", { namedExports: { recordUse: record("usage"), alertMarketMove: record("moveAlert") } });
  const realMarket = await import("./demo-market.ts");
  mock.module("./demo-market", {
    namedExports: {
      ...realMarket,
      agentsByIds: async (ids: readonly string[]) => {
        if (++lookups > lookupsBeforeFailing) throw new Error("agents: the agent database did not answer");
        const want = new Set(ids);
        return agentDb.filter((a) => want.has(a.id));
      },
    },
  });
  mock.module("../clients/prospect-sync/queue", {
    namedExports: {
      // As the real one: told the change, then Slack (which the save hands to after()).
      recordProspectChanges: async (input: unknown, o: { slack?: (t: string) => Promise<unknown> } = {}) => {
        sent.push({ what: "prospects", args: [input] });
        if (recordFails) throw new Error("os_prospect_sync: relation does not exist");
        // As the real one: Slack only once the sync is on.
        if (process.env.OS_PROSPECT_SYNC === "1") await o.slack?.(`prospects ${(input as { action: string }).action}`);
        return { mode: recordMode, recorded: (input as { agents: unknown[] }).agents.length };
      },
      postToPortalChannel: record("prospectsSlack"),
      unrecordedAlert: record("unrecorded"),
    },
  });
  mock.module("../clients/prospect-sync/agents", {
    namedExports: {
      shownCampaigns: async (_orch: string, ids: readonly string[]) => new Map([...shownDb].filter(([id]) => ids.includes(id))),
      forgetListings: async (o: unknown) => {
        sent.push({ what: "forget", args: [o] });
        if (forgetFails) throw new Error("bison_client_leads: the agent database did not answer");
        return { emailbison: 1, instantly: 1 };
      },
    },
  });
  mock.module("./market", {
    namedExports: {
      marketContext: async () => {
        if (contextFails) throw new Error("os_clients: the database did not answer");
        return { portal: { id: PORTAL, name: "BrokerStaffer" }, client: { id: "os-bs", name: "BrokerStaffer" }, orchClientId: "orch-bs", mls: { ids: [], matched: [], unmatched: [] }, titles: [] };
      },
      matchingIds: async (_ctx: unknown, _q: unknown, max: number) => ({ ids: matching.ids.slice(0, max), total: matching.total }),
      campaignProspectsAmong: async (_ctx: unknown, ids: string[]) => new Set(ids.filter((id) => campaignAgents.includes(id))),
      forgetClientSet: (orch: string) => { sent.push({ what: "forgetSet", args: [orch] }); },
    },
  });
  ({ runPortalAction } = await import("./portal-save.ts"));
}

const agent = (id: string, full_name: string, emails: [string | null, string | null], phone: string | null = null): AgentRow => ({
  id, full_name, preferred_email: emails[0], enriched_email: emails[1], preferred_phone: phone, brand: "KW", office_name: "KW Center City", title: "Salesperson",
  office_city: null, office_county: null, home_city: null, home_county: null, most_transacted_city: null, most_transacted_county: null,
  office_zip: null, most_transacted_zip: null,
  office_state: null, home_state: null, transacted_state: null, sales_volume: null, units: null, avg_sale_price: null, est_time_in_industry_months: null,
});

function seed(opts: { flags?: Record<string, unknown>; fubKey?: string | null; enabled?: boolean } = {}) {
  fake.reset();
  sent.length = 0;
  afters = [];
  hold = null;
  agentDb = [];
  lookups = 0;
  lookupsBeforeFailing = Infinity;
  contextFails = false;
  matching = { ids: [], total: 0 };
  campaignAgents = [];
  shownDb = new Map();
  recordFails = false;
  recordMode = "test";
  forgetFails = false;
  delete process.env.OS_PROSPECT_SYNC;
  delete process.env.OS_PROSPECT_SYNC_ONLY;
  fubOutcome = { ok: true, mode: "created", personId: "p1" };
  const [client] = fake.seed("clients", [
    { slug: "brokerstaffer", name: "BrokerStaffer", portal_token: TOKEN, portal_enabled: opts.enabled ?? true, stage_label_overrides: { phone_screen: "First Call" }, feature_flags: opts.flags ?? {}, fub_api_key: opts.fubKey ?? null, fub_connected_at: null, ideal_agent_profile: {} },
    { slug: "other-client", name: "Other Client", portal_token: "other-token-not-real", portal_enabled: true, stage_label_overrides: {}, feature_flags: {}, fub_api_key: null, fub_connected_at: null, ideal_agent_profile: {} },
  ]);
  // The fake gives seeded rows random ids; the portal's own is fixed, as the real one is.
  client.id = PORTAL;
  fake.rows("clients")[1].id = OTHER;
  const [mineEntry, intro, theirsEntry] = fake.seed("client_pipeline_entries", [
    { client_id: PORTAL, stage: "phone_screen", lead_name: "Mine", lead_email: "mine@x.test", custom_fields_overrides: { "Sales Volume": "$5M", Keep: "yes" }, fub_pushed_at: null },
    { client_id: PORTAL, stage: "introduction", lead_name: "Already Introduced", lead_email: null, custom_fields_overrides: null, fub_pushed_at: null },
    { client_id: OTHER, stage: "phone_screen", lead_name: "Theirs", lead_email: "theirs@x.test", custom_fields_overrides: null, fub_pushed_at: null },
  ]);
  const [member, otherMember] = fake.seed("client_team_members", [
    { client_id: PORTAL, name: "Ryan", email: "ryan@brokerstaffer.com", active: true },
    { client_id: OTHER, name: "Angela", email: "angela@other.test", active: true },
  ]);
  const [myAgent, theirAgent] = fake.seed("client_agents", [
    { client_id: PORTAL, name: "My Agent", email: "my.agent@x.test" },
    { client_id: OTHER, name: "Their Agent", email: "their.agent@x.test" },
  ]);
  const [myCompany, theirDnc] = fake.seed("client_dnc_entries", [
    { client_id: PORTAL, kind: "company", name: "Big Co", email: "keep@bigco.test", phone: "555-0100", domain: "bigco.test", notes: null, dedup_key: "bigco.test" },
    { client_id: OTHER, kind: "agent", name: "Their DNC", email: "their.dnc@x.test", domain: null, dedup_key: "their.dnc@x.test" },
  ]);
  for (const t of ["client_pipeline_notes", "client_pipeline_stages", "os_portal_offers", "os_demo_prospects"]) fake.seed(t, []);
  return { mineEntry, intro, theirsEntry, member, otherMember, myAgent, theirAgent, myCompany, theirDnc };
}

const run = (action: unknown) => runPortalAction(PORTAL, action, "admin@outreachify.io");
/* What the handlers left for after the answer — Slack, the stop, the Introduction, Follow Up Boss. */
async function settle() {
  while (afters.length) {
    const now = afters;
    afters = [];
    for (const fn of now) await fn();
  }
  // The imports' blocklist pushes run on their own, after the answer, as in the current portal.
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
}
const rowOf = (table: string, id: string) => fake.rows(table).find((r) => r.id === id);
const okResult = (r: DemoResult) => assert.equal(r.ok, true, r.ok ? "" : r.error);

/* --------------------------------------------------------- gates --- */

test("a switched-off portal, an unknown one and one held for an unpaid invoice change nothing", { skip }, async () => {
  seed({ enabled: false });
  let r = await run({ type: "agent.add", name: "X", email: "x@x.test" });
  assert.deepEqual(r, { ok: false, status: 404, error: "This portal isn't available right now. Please contact BrokerStaffer." });

  seed();
  r = await runPortalAction("22222222-2222-4222-8222-222222222222", { type: "agent.add", name: "X", email: "x@x.test" }, "a@b.test");
  assert.equal(r.ok, false);

  seed();
  hold = { amount: 500, invoiceUrl: null, since: "2026-10-01" };
  r = await run({ type: "dnc.add", kind: "agent", name: "X", email: "x@x.test" });
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.error, /paused while an invoice is unpaid/);
  await settle();
  assert.equal(fake.calls.filter((c) => c.method !== "GET").length, 0);
  assert.deepEqual(sent, []);
});

test("an action it doesn't know is refused before the portal is read", { skip }, async () => {
  seed();
  const r = await run({ type: "clients.update", portal_token: null });
  assert.equal(r.ok, false);
  assert.equal(fake.calls.length, 0);
});

/* ------------------------------------------------------ pipeline --- */

test("Add agent: the current portal's add — an Introduction, announced, and pushed to Follow Up Boss when connected", { skip }, async () => {
  seed({ fubKey: "fub-key" });
  const r = await run({ type: "entry.add", lead_name: "New Lead", lead_email: "New@X.test", lead_phone: null, current_brokerage: "KW", agent_profile_url: null });
  okResult(r);
  const row = rowOf("client_pipeline_entries", (r as { id: string }).id)!;
  assert.equal(row.client_id, PORTAL);
  assert.equal(row.stage, "introduction");
  assert.equal(row.lead_name, "New Lead");
  assert.equal(row.source, undefined, "no source without pipeline_source_split — the column default (BrokerStaffer)");
  await settle();
  assert.deepEqual(sentOf("introduction").map((s) => s.args), [[[row.id], "portal_add_lead"]]);
  assert.deepEqual(sentOf("fub.push").map((s) => s.args), [[PORTAL, row.id]]);
});

test("Stage moves: one agent by its own save, several at once; announced only when they change", { skip }, async () => {
  const s = seed();
  okResult(await run({ type: "entry.stage", ids: [s.mineEntry.id], stage: "interview" }));
  assert.equal(rowOf("client_pipeline_entries", s.mineEntry.id)!.stage, "interview");
  await settle();
  assert.equal(sentOf("slack.stage").length, 1);
  assert.deepEqual((sentOf("slack.stage")[0].args[0] as { fromStage: string; toStage: string }), { clientId: PORTAL, entryId: s.mineEntry.id, fromStage: "phone_screen", toStage: "interview" });
  assert.equal(sentOf("introduction").length, 0);

  // Several, one of them another client's: only this portal's move; the one already in Introduction is not announced again.
  sent.length = 0;
  okResult(await run({ type: "entry.stage", ids: [s.mineEntry.id, s.intro.id, s.theirsEntry.id], stage: "introduction" }));
  assert.equal(rowOf("client_pipeline_entries", s.theirsEntry.id)!.stage, "phone_screen");
  await settle();
  assert.deepEqual(sentOf("introduction").map((x) => x.args), [[[s.mineEntry.id], "portal_stage_change"]]);
  assert.equal(sentOf("slack.stage").length, 1);
});

test("Assign: only to someone on this portal's team", { skip }, async () => {
  const s = seed();
  const r = await run({ type: "entry.assign", ids: [s.mineEntry.id], member: s.otherMember.id });
  assert.deepEqual(r, { ok: false, status: 404, error: "That team member is not on this portal." });
  okResult(await run({ type: "entry.assign", ids: [s.mineEntry.id, s.intro.id], member: s.member.id }));
  assert.equal(rowOf("client_pipeline_entries", s.mineEntry.id)!.assigned_team_member_id, s.member.id);
  assert.equal(rowOf("client_pipeline_entries", s.intro.id)!.assigned_team_member_id, s.member.id);
  okResult(await run({ type: "entry.assign", ids: [s.mineEntry.id], member: null }));
  assert.equal(rowOf("client_pipeline_entries", s.mineEntry.id)!.assigned_team_member_id, null);
});

test("Edit and custom fields: merged into the client's own values; a cleared field comes off", { skip }, async () => {
  const s = seed();
  okResult(await run({ type: "entry.edit", id: s.mineEntry.id, lead_name: "Renamed", lead_email: "", lead_phone: "555", current_brokerage: null, agent_profile_url: null }));
  const row = rowOf("client_pipeline_entries", s.mineEntry.id)!;
  assert.equal(row.lead_name, "Renamed");
  assert.equal(row.lead_email, null);
  assert.equal(row.stage, "phone_screen");
  okResult(await run({ type: "entry.fields", id: s.mineEntry.id, fields: { "Sales Volume": "$9M", Keep: null, Added: "new" } }));
  assert.deepEqual(rowOf("client_pipeline_entries", s.mineEntry.id)!.custom_fields_overrides, { "Sales Volume": "$9M", Added: "new" });
  // An edit never re-announces (the OS's fix to the current portal: only a MOVE into Introduction does).
  okResult(await run({ type: "entry.edit", id: s.intro.id, lead_name: "Still Introduced", lead_email: null, lead_phone: null, current_brokerage: null, agent_profile_url: null }));
  await settle();
  assert.equal(sentOf("introduction").length, 0);
  // Another client's entry: not found, unchanged.
  const r = await run({ type: "entry.edit", id: s.theirsEntry.id, lead_name: "Hijack", lead_email: null, lead_phone: null, current_brokerage: null, agent_profile_url: null });
  assert.equal(r.ok, false);
  assert.equal(rowOf("client_pipeline_entries", s.theirsEntry.id)!.lead_name, "Theirs");
});

test("Custom stages are the manage_stages flag's — refused (not silently 'saved') without it", { skip }, async () => {
  const s = seed();
  const r = await run({ type: "entry.customStage", ids: [s.mineEntry.id], key: "phone_screen_no_show" });
  assert.deepEqual(r, { ok: false, status: 400, error: "Custom stages aren't turned on for your portal." });
  assert.equal(fake.writes("client_pipeline_entries", "PATCH").length, 0);
});

test("Delete: one or several, this portal's only", { skip }, async () => {
  const s = seed();
  okResult(await run({ type: "entry.delete", ids: [s.mineEntry.id] }));
  assert.equal(rowOf("client_pipeline_entries", s.mineEntry.id), undefined);
  okResult(await run({ type: "entry.delete", ids: [s.intro.id, s.theirsEntry.id] }));
  assert.equal(rowOf("client_pipeline_entries", s.intro.id), undefined);
  assert.ok(rowOf("client_pipeline_entries", s.theirsEntry.id));
});

test("Select all, then Remove, on a My Agents or DNC List past 5,000 rows: every one taken off, this portal's only (24 Nov: no limit)", { skip }, async () => {
  seed();
  const mine = fake.seed("client_agents", [
    ...Array.from({ length: 6000 }, (_, i) => ({ client_id: PORTAL, name: `Listed ${i}`, email: null })),
    { client_id: OTHER, name: "Their Agent", email: "their.agent@x.test" },
  ]);
  okResult(await run({ type: "agent.delete", ids: mine.filter((r) => r.client_id === PORTAL).map((r) => r.id), bulk: true }));
  assert.equal(fake.rows("client_agents").filter((r) => r.client_id === PORTAL).length, 0, "all 6,000 off My Agents");
  assert.equal(fake.rows("client_agents").filter((r) => r.client_id === OTHER).length, 1, "another portal's untouched");
  const dnc = fake.seed("client_dnc_entries", Array.from({ length: 5200 }, (_, i) => ({ client_id: PORTAL, kind: "agent", name: `Dnc ${i}`, email: null, domain: null, dedup_key: `null:${i}` })));
  okResult(await run({ type: "dnc.delete", ids: dnc.map((r) => r.id), bulk: true }));
  assert.equal(fake.rows("client_dnc_entries").filter((r) => r.client_id === PORTAL).length, 0, "all 5,200 off the DNC List");
});

test("Notes: on this portal's agents only, posted to Slack as the current portal does", { skip }, async () => {
  const s = seed();
  const r = await run({ type: "note.add", entry: s.mineEntry.id, body: "Called — interested." });
  okResult(r);
  assert.equal(fake.rows("client_pipeline_notes").length, 1);
  assert.equal(fake.rows("client_pipeline_notes")[0].entry_id, s.mineEntry.id);
  const bad = await run({ type: "note.add", entry: s.theirsEntry.id, body: "x" });
  assert.deepEqual(bad, { ok: false, status: 404, error: "That agent is not on this portal." });
  assert.equal(fake.rows("client_pipeline_notes").length, 1);
  await settle();
  assert.equal(sentOf("slack.note").length, 1);
});

/* ----------------------------------------------------- My Agents --- */

test("My Agents: an added email is blocked and posted; one removal is posted, several are not", { skip }, async () => {
  const s = seed();
  const r = await run({ type: "agent.add", name: "New Agent", email: "New.Agent@X.test", phone: null, license: null });
  okResult(r);
  const row = rowOf("client_agents", (r as { id: string }).id)!;
  assert.equal(row.client_id, PORTAL);
  assert.equal(row.pushed_to_instantly, true);
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]), ["new.agent@x.test"]);
  await settle();
  assert.equal((sentOf("slack.agent")[0].args[0] as { op: string }).op, "added");

  sent.length = 0;
  okResult(await run({ type: "agent.delete", ids: [s.myAgent.id] }));
  await settle();
  assert.equal((sentOf("slack.agent")[0].args[0] as { op: string }).op, "removed");

  sent.length = 0;
  okResult(await run({ type: "agent.delete", ids: [row.id as string, s.theirAgent.id] }));
  await settle();
  assert.equal(sentOf("slack.agent").length, 0);
  assert.ok(rowOf("client_agents", s.theirAgent.id), "another client's agent stays");
});

/* ------------------------------------------------------ DNC List --- */

test("DNC: an agent is blocked, stopped and posted; a company blocks its domain; a bad domain is refused", { skip }, async () => {
  const s = seed();
  okResult(await run({ type: "dnc.add", kind: "agent", name: "Do Not", email: "do.not@x.test", phone: null, brokerage: "RE/MAX", domain: null, notes: null }));
  await settle();
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]), ["do.not@x.test"]);
  assert.deepEqual(sentOf("stop").map((x) => x.args[0]), [[{ email: "do.not@x.test", name: "Do Not" }]]);
  assert.equal(sentOf("slack.dnc").length, 1);
  assert.equal(fake.rows("client_dnc_entries").at(-1)!.added_by, "client");

  sent.length = 0;
  const bad = await run({ type: "dnc.add", kind: "company", name: "Nowhere", email: null, phone: null, brokerage: null, domain: "not a domain", notes: null });
  assert.equal(bad.ok, false);
  okResult(await run({ type: "dnc.add", kind: "company", name: "Compass", email: null, phone: null, brokerage: null, domain: "https://www.Compass.com/agents", notes: null }));
  assert.deepEqual(sentOf("blockDomain").map((x) => x.args[0]), ["compass.com"]);

  // A company's edit: name, domain and notes — its email and phone stay as they are.
  okResult(await run({ type: "dnc.edit", id: s.myCompany.id, name: "Big Co Inc", email: null, phone: null, brokerage: null, domain: "bigco.test", notes: "edited" }));
  const co = rowOf("client_dnc_entries", s.myCompany.id)!;
  assert.equal(co.name, "Big Co Inc");
  assert.equal(co.email, "keep@bigco.test");
  assert.equal(co.phone, "555-0100");
  assert.equal(co.notes, "edited");
  // Another client's entry: not found.
  const theirs = await run({ type: "dnc.edit", id: s.theirDnc.id, name: "X", email: null, phone: null, brokerage: null, domain: null, notes: null });
  assert.deepEqual(theirs, { ok: false, status: 404, error: "That entry is not on this portal." });
});

/* ---------------------------------------------------------- Team --- */

test("Team: add, the exact repeat refused, edit, off and on, delete — posted as the current portal posts", { skip }, async () => {
  const s = seed();
  const r = await run({ type: "team.add", name: "Amy", email: "amy@brokerstaffer.com", title: "Manager", phone: null });
  okResult(r);
  const again = await run({ type: "team.add", name: "Amy", email: "amy@brokerstaffer.com", title: null, phone: null });
  assert.deepEqual(again, { ok: false, status: 409, error: "This person is already on the team." });
  okResult(await run({ type: "team.edit", id: s.member.id, name: "Ryan B", email: "ryan@brokerstaffer.com", title: "Owner", phone: null }));
  assert.equal(rowOf("client_team_members", s.member.id)!.title, "Owner");
  okResult(await run({ type: "team.active", id: s.member.id, active: false }));
  assert.equal(rowOf("client_team_members", s.member.id)!.active, false);
  const theirs = await run({ type: "team.active", id: s.otherMember.id, active: false });
  assert.equal(theirs.ok, false);
  assert.equal(rowOf("client_team_members", s.otherMember.id)!.active, true);
  okResult(await run({ type: "team.delete", ids: [s.member.id] }));
  await settle();
  assert.deepEqual(sentOf("slack.team").map((x) => (x.args[0] as { op: string }).op), ["added", "removed"]);
});

/* ------------------------------------------------------- imports --- */

test("Imports: a row the current import would refuse is skipped and named; the rest go through it, side effects and all", { skip }, async () => {
  seed();
  let r = await run({ type: "agent.import", rows: [{ name: "A One", email: "a1@x.test" }, { name: "Bad", email: "not-an-email" }, null, { name: "Dup", email: "my.agent@x.test" }], lines: [2, 3, 5, 6] });
  okResult(r);
  assert.equal((r as { message: string }).message, 'Imported 1 agent. 1 duplicate skipped. 2 rows skipped — row 3: "not-an-email" is not a valid email; row 5: no name.');
  await settle();
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]), ["a1@x.test"]);

  sent.length = 0;
  r = await run({ type: "dnc.import", rows: [{ kind: "company", name: "Co", domain: "co.test" }, { kind: "agent", name: "Person", email: "p@x.test" }] });
  okResult(r);
  await settle();
  assert.equal(sentOf("slack.dncBulk").length, 1);
  assert.deepEqual(sentOf("blockDomain").map((x) => x.args[0]), ["co.test"]);
  assert.deepEqual(sentOf("stop").map((x) => x.args[0]), [[{ email: "p@x.test", name: "Person" }]]);

  sent.length = 0;
  r = await run({ type: "team.import", rows: [{ name: "T One", email: "t1@x.test" }, { name: "No Email" }] });
  okResult(r);
  assert.match((r as { message: string }).message, /^Imported 1 team member\. 1 row skipped/);
});

test("Pipeline import: the pipeline_csv_upload flag's; stages by key or this portal's own names; Introductions announced", { skip }, async () => {
  seed();
  let r = await run({ type: "entry.import", rows: [{ lead_name: "X" }] });
  assert.deepEqual(r, { ok: false, status: 400, error: "Importing a file into the pipeline isn't turned on for your portal. Please contact BrokerStaffer." });

  seed({ flags: { pipeline_csv_upload: true }, fubKey: "fub-key" });
  r = await run({ type: "entry.import", rows: [
    { lead_name: "Intro One", lead_email: "i1@x.test" },
    { lead_name: "Called", stage: "First Call" },
    { lead_name: "Keyed", stage: "interview_scheduled", introduced_at: "2026-09-01" },
    { lead_name: "Nope", stage: "Somewhere Else" },
    { lead_name: "Excel", introduced_at: "45212" },
  ], lines: [2, 3, 4, 5, 6] });
  okResult(r);
  assert.equal((r as { message: string }).message, 'Imported 3 agents. 2 rows skipped — row 5: "Somewhere Else" is not one of your pipeline stages; row 6: "45212" is not a date (use a date like 2026-10-01).');
  const rows = fake.rows("client_pipeline_entries").filter((x) => ["Intro One", "Called", "Keyed"].includes(String(x.lead_name)));
  assert.deepEqual(rows.map((x) => [x.lead_name, x.stage, x.client_id]), [["Intro One", "introduction", PORTAL], ["Called", "phone_screen", PORTAL], ["Keyed", "interview_scheduled", PORTAL]]);
  await settle();
  const introId = rows[0].id;
  assert.deepEqual(sentOf("introduction").map((x) => x.args), [[[introId], "portal_csv_upload"]]);
  assert.deepEqual(sentOf("fub.push").map((x) => x.args), [[PORTAL, introId]]);
});

/* ------------------------------------------------ Follow Up Boss --- */

test("Follow Up Boss: the key is checked with Follow Up Boss first; a rejected one is said so; disconnect clears it", { skip }, async () => {
  seed();
  const bad = await run({ type: "fub.connect", api_key: "wrong-fub-key" });
  assert.equal(bad.ok, false);
  assert.match(bad.ok ? "" : bad.error, /rejected by Follow Up Boss/);
  assert.equal(fake.rows("clients")[0].fub_api_key, null);
  const r = await run({ type: "fub.connect", api_key: "good-fub-key" });
  assert.deepEqual(r, { ok: true, message: "Connected to Follow Up Boss (Eddy's FUB)." });
  assert.equal(fake.rows("clients")[0].fub_api_key, "good-fub-key");
  assert.equal(fake.rows("clients")[1].fub_api_key, null, "another client's key stays");
  // Only those columns of the client's row (portal_token, portal_enabled, slug are what every live portal resolves by).
  for (const w of fake.writes("clients", "PATCH")) assert.deepEqual(Object.keys(w.body as object).sort(), ["fub_api_key", "fub_connected_at", "updated_at"]);
  okResult(await run({ type: "fub.disconnect" }));
  assert.equal(fake.rows("clients")[0].fub_api_key, null);
  assert.equal(fake.rows("clients")[0].portal_token, TOKEN);
});

/* --------------------------------------------- the Setup wizard's offer --- */

test("The offer: this portal's row, with who saved it — nothing outside", { skip }, async () => {
  seed();
  okResult(await run({ type: "offer.save", offers: ["Competitive commission split"], why_join: "Great culture", never_say: null }));
  const [row] = fake.rows("os_portal_offers");
  assert.equal(row.portal_id, PORTAL);
  assert.equal(row.updated_by, "admin@outreachify.io");
  await settle();
  assert.deepEqual(sent, []);
});

/* ------------------------------------------------ Market's Move to --- */

test("Market → DNC List: saved by name and brokerage — never the database email or phone; each email blocked and stopped; one Slack post; counted as Market use", { skip }, async () => {
  seed();
  agentDb = [agent("a1", "Jane Agent", ["jane@kw.test", "jane.alt@gmail.test"], "215-555-0101"), agent("a2", "Joe Agent", [null, null])];
  const r = await run({ type: "market.move", ids: ["a1", "a2"], to: "DNC List" });
  assert.deepEqual(r, { ok: true, message: "2 agents moved to DNC List." });
  const added = fake.rows("client_dnc_entries").filter((x) => x.notes === "From Market");
  assert.deepEqual(added.map((x) => [x.client_id, x.kind, x.name, x.email, x.phone, x.brokerage, x.added_by]), [[PORTAL, "agent", "Jane Agent", null, null, "KW", "client"], [PORTAL, "agent", "Joe Agent", null, null, "KW", "client"]]);
  await settle();
  assert.deepEqual(sentOf("slack.dncBulk").map((x) => x.args[0]), [{ clientId: PORTAL, entries: [{ name: "Jane Agent", handle: null }, { name: "Joe Agent", handle: null }] }]);
  assert.deepEqual(sentOf("usage").map((x) => { const u = x.args[1] as Record<string, unknown>; return [u.who, u.role, u.portalId, u.kind, u.rows]; }), [["admin@outreachify.io", "client", PORTAL, "market", 2]]);
  // Our team hears of every move onto a list (the user, 28 Oct).
  assert.deepEqual(sentOf("moveAlert").map((x) => { const u = x.args[1] as Record<string, unknown>; return [u.who, u.portalId, u.to, u.agents]; }), [["admin@outreachify.io", PORTAL, "DNC List", 2]]);
  // The preferred address only (the user, 28 Oct) — never the enriched guess.
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]), ["jane@kw.test"]);
  assert.deepEqual(sentOf("stop").map((x) => x.args[0]), [[{ email: "jane@kw.test", name: "Jane Agent" }]]);
  // …and kept apart, against its entry, where the reply agent and the relay look (0044) — never on the list.
  const jane = added.find((x) => x.name === "Jane Agent")!;
  assert.deepEqual(fake.rows("os_market_dnc_emails").map((x) => [x.entry_id, x.client_id, x.email, x.added_by]), [[jane.id, PORTAL, "jane@kw.test", "admin@outreachify.io"]]);
  assert.equal(added[0].pushed_to_emailbison, true);
  // Nobody's email or phone in any post.
  assert.doesNotMatch(JSON.stringify(sentOf("slack.dncBulk")), /@|555/);
});

test("Market → My Agents takes them off the DNC List (by name where it has no email) and blocks their emails; no Slack", { skip }, async () => {
  seed();
  agentDb = [agent("a1", "Jane Agent", ["jane@kw.test", null])];
  fake.seed("client_dnc_entries", [{ client_id: PORTAL, kind: "agent", name: "Jane Agent", email: null, notes: "From Market" }, { client_id: OTHER, kind: "agent", name: "Jane Agent", email: null }]);
  okResult(await run({ type: "market.move", ids: ["a1"], to: "My Agents" }));
  assert.deepEqual(fake.rows("client_dnc_entries").map((x) => x.client_id), [OTHER]);
  const mine = fake.rows("client_agents").filter((x) => x.client_id === PORTAL);
  assert.deepEqual(mine.map((x) => [x.name, x.email, x.notes]), [["My Agent", "my.agent@x.test", undefined], ["Jane Agent", null, "From Market"]]);
  await settle();
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]), ["jane@kw.test"]);
  assert.equal(sent.filter((x) => x.what.startsWith("slack")).length, 0);
  assert.equal(sentOf("stop").length, 0);
});

test("Market: to Prospects only lists the agent — no block, no campaign, nothing sent; anyone on a list stays there", { skip }, async () => {
  seed();
  agentDb = [agent("a1", "My Agent", ["my.agent@x.test", null]), agent("a2", "New Prospect", ["new.prospect@x.test", null]), agent("a3", "Big Co Agent", ["sam@bigco.test", null])];
  const r = await run({ type: "market.move", ids: ["a1", "a2", "a3"], to: "Prospects" });
  okResult(r);
  assert.match(r.ok ? r.message ?? "" : "", /^New Prospect moved to Prospects\. 2 on My Agents, your DNC List or your pipeline stayed there\.$/);
  const mine = () => fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).map((x) => x.agent_id);
  assert.deepEqual(mine(), ["a2"], "only the agent on no list; My Agent and the DNC'd company's agent stay where they are");
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL).length, 1, "My Agents untouched");
  assert.equal(fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL).length, 1, "the DNC List untouched");
  // Again: already there, not added twice.
  okResult(await run({ type: "market.move", ids: ["a2"], to: "Prospects" }));
  assert.deepEqual(mine(), ["a2"]);
  await settle();
  assert.deepEqual(sent.map((x) => x.what), ["prospects", "usage", "usage"], "nothing blocked, stopped, posted or alerted — counted as Market use, and the change recorded for the client's campaign (2 Nov)");
  // Moved on to another list, or off every list: off Prospects too. Another portal's prospects are never touched.
  // (seed replaces the whole table, so this portal's rows are seeded with the other's.)
  const both = (ids: string[]) => fake.seed("os_demo_prospects", [...ids.map((id) => ({ portal_id: PORTAL, agent_id: id, added_by: "x" })), { portal_id: OTHER, agent_id: "a2", added_by: "someone" }, { portal_id: OTHER, agent_id: "a4", added_by: "someone" }]);
  both(["a2", "a4"]);
  assert.deepEqual(mine().sort(), ["a2", "a4"]);
  okResult(await run({ type: "market.move", ids: ["a2"], to: "Not on a list" }));
  assert.deepEqual(mine(), ["a4"], "only the agent moved");
  agentDb.push(agent("a4", "Fourth Agent", ["fourth@x.test", null]));
  okResult(await run({ type: "market.move", ids: ["a4"], to: "My Agents" }));
  assert.deepEqual(mine(), [], "on to My Agents: off Prospects");
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL && x.name === "Fourth Agent").length, 1);
  assert.equal(fake.rows("os_demo_prospects").filter((x) => x.portal_id === OTHER).length, 2, "the other portal's prospects untouched");
});

test("Market: no limit onto any list (24 Nov, Sankalp) — every agent that matches, the rows in parts", { skip }, async () => {
  seed();
  agentDb = Array.from({ length: 2345 }, (_, i) => agent(`m${i}`, `Market Agent ${i}`, [`market${i}@x.test`, null]));
  matching = { ids: agentDb.map((a) => a.id), total: 2345 };
  okResult(await run({ type: "market.moveAll", list: "market", query: "", to: "My Agents" }));
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL && /^Market Agent /.test(String(x.name))).length, 2345, "all 2,345, none left out");
  okResult(await run({ type: "market.moveAll", list: "market", query: "", to: "DNC List" }));
  assert.equal(fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL && /^Market Agent /.test(String(x.name))).length, 2345);
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL && /^Market Agent /.test(String(x.name))).length, 0, "and off My Agents");
  // …and onto Prospects (from Market, no setup flag): every one too — those on My Agents or the DNC List left out, as always.
  fake.seed("client_dnc_entries", []);
  okResult(await run({ type: "market.moveAll", list: "market", query: "", to: "Prospects" }));
  assert.equal(fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).length, 2345, "all 2,345 onto Prospects, in parts");
});

test("Market: Select all less the agents unticked after it (3 Dec, Gabriel) — only those left out", { skip }, async () => {
  seed();
  agentDb = Array.from({ length: 30 }, (_, i) => agent(`u${i}`, `Untick Agent ${i}`, [`untick${i}@x.test`, null]));
  matching = { ids: agentDb.map((a) => a.id), total: 30 };
  okResult(await run({ type: "market.moveAll", list: "market", query: "", to: "Prospects", except: ["u3", "u17"] }));
  const on = fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).map((x) => String(x.agent_id)).sort();
  assert.equal(on.length, 28, "28 of 30");
  assert.ok(!on.includes("u3") && !on.includes("u17"), "the two unticked ones stayed off");
  // Every one unticked: nothing moves, and it says why.
  const none = await run({ type: "market.moveAll", list: "market", query: "", to: "Prospects", except: agentDb.map((a) => a.id) });
  assert.equal(none.ok, false);
  assert.match(String((none as { error?: string }).error), /Every matching agent was unticked/);
});

test("Market protection (3 Dec, Gabriel): from Market, agents on My Agents, the DNC List or the pipeline stay exactly where they are — to every list, one by one or Select all; the rest move", { skip }, async () => {
  const setUp = () => {
    seed();
    agentDb = [
      agent("k1", "My Agent", ["my.agent@x.test", null]), // on My Agents, by email
      agent("k2", "Big Co Agent", ["sam@bigco.test", null]), // on the DNC List, by company domain
      agent("k3", "Mine", ["mine@x.test", null]), // in the pipeline, by email
      agent("k4", "Already Introduced", ["intro@x.test", null]), // in the pipeline, by name (its entry has no email)
      agent("k5", "Free Agent", ["free@x.test", null]), // on no list
      agent("k6", "Prospect Agent", ["prospect@x.test", null]), // on Prospects
    ];
    fake.seed("os_demo_prospects", [{ portal_id: PORTAL, agent_id: "k6", added_by: "x" }, { portal_id: OTHER, agent_id: "k1", added_by: "x" }]);
    matching = { ids: agentDb.map((x) => x.id), total: agentDb.length };
  };
  const lists = () => ({
    mine: fake.rows("client_agents").filter((x) => x.client_id === PORTAL).map((x) => String(x.name)).sort(),
    dnc: fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL).map((x) => String(x.name)).sort(),
    pipeline: fake.rows("client_pipeline_entries").filter((x) => x.client_id === PORTAL).map((x) => `${x.lead_name}:${x.stage}`).sort(),
    prospects: fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).map((x) => String(x.agent_id)).sort(),
  });
  const message = (r: DemoResult) => (r.ok ? r.message ?? "" : `error: ${r.error}`);
  const listed = ["k1", "k2", "k3", "k4"];

  // Only listed agents, to any list: nothing at all changes, and it says where they are changed.
  setUp();
  const before = lists();
  assert.deepEqual(before.mine, ["My Agent"]);
  for (const to of ["Not on a list", "DNC List", "My Agents"] as const) {
    const r = await run({ type: "market.move", ids: listed, to, keepListed: true });
    okResult(r);
    assert.equal(message(r), "Nothing changed: they're on My Agents, your DNC List or your Pipeline. Change them on that page.", to);
    assert.deepEqual(lists(), before, `${to}: every list as it was`);
  }
  // One row's agent (the row menu): the same.
  okResult(await run({ type: "market.move", ids: ["k1"], to: "Not on a list", keepListed: true }));
  assert.deepEqual(lists(), before, "My Agent still on My Agents");

  // Listed and unlisted together: only the unlisted move, and the rest are named as having stayed.
  const r = await run({ type: "market.move", ids: [...listed, "k5", "k6"], to: "DNC List", keepListed: true });
  okResult(r);
  assert.equal(message(r), "2 agents moved to DNC List. 4 on My Agents, your DNC List or your Pipeline stayed there. Change them on that page.");
  const after = lists();
  assert.deepEqual(after.mine, ["My Agent"], "My Agent not moved onto the DNC List");
  assert.deepEqual(after.dnc, ["Big Co", "Free Agent", "Prospect Agent"]);
  assert.deepEqual(after.pipeline, before.pipeline, "the pipeline untouched");
  assert.deepEqual(after.prospects, [], "the prospect went to the DNC List, off Prospects");

  // Select all (less one unticked), off every list: the prospect comes off Prospects; the listed stay; the unticked stays.
  setUp();
  const r2 = await run({ type: "market.moveAll", list: "market", query: "", to: "Not on a list", keepListed: true, except: ["k5"] });
  okResult(r2);
  assert.equal(message(r2), "Prospect Agent taken off every list. 4 on My Agents, your DNC List or your Pipeline stayed there. Change them on that page.");
  assert.deepEqual(lists(), { ...before, prospects: [] });
  assert.deepEqual(fake.rows("os_demo_prospects").filter((x) => x.portal_id === OTHER).map((x) => x.agent_id), ["k1"], "another portal's untouched");

  // Select all onto My Agents: one agent on the list says so in the singular.
  setUp();
  const r3 = await run({ type: "market.moveAll", list: "market", query: "", to: "My Agents", keepListed: true, except: ["k2", "k3", "k4", "k5"] });
  okResult(r3);
  assert.equal(message(r3), "Prospect Agent moved to My Agents. 1 on My Agents, your DNC List or your Pipeline stayed there. Change it on that page.");
  assert.deepEqual(lists().mine, ["My Agent", "Prospect Agent"]);

  // Without the flag (the Setup wizard's own My Agents and DNC steps): as before, the agent moves from list to list.
  setUp();
  okResult(await run({ type: "market.move", ids: ["k1"], to: "DNC List" }));
  assert.deepEqual(lists().mine, [], "Setup's DNC step still takes an agent off My Agents");
  assert.ok(lists().dnc.includes("My Agent"));
});

test("Market: a Select all of tens of thousands onto the DNC List answers in seconds — never a scan of the list per agent (the server's one thread held for minutes)", { skip }, async () => {
  seed();
  const N = 50_000;
  agentDb = Array.from({ length: N }, (_, i) => agent(`big${i}`, `Big Agent ${i}`, [`big${i}@x.test`, null]));
  matching = { ids: agentDb.map((a) => a.id), total: N };
  // CPU time of this process, not wall time: other test files and other work on the machine must not fail this.
  const t0 = process.cpuUsage();
  okResult(await run({ type: "market.moveAll", list: "market", query: "", to: "DNC List" }));
  const used = process.cpuUsage(t0);
  const ms = (used.user + used.system) / 1000;
  assert.equal(fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL && /^Big Agent /.test(String(x.name))).length, N, "every one on the list");
  assert.equal(fake.rows("os_market_dnc_emails").filter((x) => x.client_id === PORTAL).length, N, "each address kept once, against its own new entry");
  // Before (audit 30 Nov): ~45 s at this size in one line alone (each address against every added row), ~4 min at a
  // 115,000-agent market — with every other request to the OS waiting.
  assert.ok(ms < 20_000, `moved ${N.toLocaleString("en-US")} in ${Math.round(ms)} ms of CPU`);
});

test("Market: a part of the rows that doesn't save — those in are kept and blocked, the rest left where they were, and said", { skip }, async () => {
  seed();
  agentDb = Array.from({ length: 1500 }, (_, i) => agent(`p${i}`, `Part Agent ${i}`, [`part${i}@x.test`, null]));
  matching = { ids: agentDb.map((a) => a.id), total: 1500 };
  let inserts = 0;
  fake.failWhen = ({ table, method }) => (table === "client_dnc_entries" && method === "POST" && ++inserts === 2 ? { code: "57014", message: "canceling statement due to statement timeout", status: 500 } : false);
  const r = await run({ type: "market.moveAll", list: "market", query: "", to: "DNC List" });
  fake.failWhen = null;
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.error, /^1,000 of 1,500 agents were added to DNC List, but the rest didn't save — please try again.$/);
  assert.equal(fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL && /^Part Agent /.test(String(x.name))).length, 1000);
  await settle();
  const blocked = new Set(sent.filter((x) => x.what === "blockEmail").map((x) => String(x.args[0])));
  assert.ok(blocked.has("part0@x.test") && blocked.has("part999@x.test"), "those on the list are blocked");
  assert.ok(!blocked.has("part1000@x.test") && !blocked.has("part1499@x.test"), "never one left off the list");
});

test("Setup › Your DNC List's Remove: off the DNC List only — My Agents and Prospects stay; without dncOnly, off every list", { skip }, async () => {
  const both = () => {
    seed();
    agentDb = [agent("a1", "My Agent", ["my.agent@x.test", null])];
    // On My Agents (seed), on the DNC List by the same address, and a moved prospect.
    fake.seed("client_dnc_entries", [
      { client_id: PORTAL, kind: "agent", name: "My Agent", email: "my.agent@x.test", domain: null, notes: null, dedup_key: "my.agent@x.test" },
      { client_id: OTHER, kind: "agent", name: "My Agent", email: "my.agent@x.test", domain: null, notes: null, dedup_key: "other:my.agent@x.test" },
    ]);
    fake.seed("os_demo_prospects", [{ portal_id: PORTAL, agent_id: "a1", added_by: "x" }]);
  };
  both();
  const r = await run({ type: "market.move", ids: ["a1"], to: "Not on a list", dncOnly: true });
  okResult(r);
  assert.match(r.ok ? r.message ?? "" : "", /taken off your DNC List\./);
  assert.deepEqual(fake.rows("client_dnc_entries").map((x) => x.client_id), [OTHER], "this portal's DNC entry gone — another portal's untouched");
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL && x.name === "My Agent").length, 1, "still on My Agents");
  assert.equal(fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).length, 1, "still on Prospects");
  // The same move without dncOnly (Market's "Not on a list"): off every list, as before.
  both();
  okResult(await run({ type: "market.move", ids: ["a1"], to: "Not on a list" }));
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL && x.name === "My Agent").length, 0);
  assert.equal(fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).length, 0);
  // Select all on Your DNC List: the filters plus onlist=dnc, off the DNC List only.
  both();
  matching = { ids: ["a1"], total: 1 };
  okResult(await run({ type: "market.moveAll", list: "market", query: "onlist=dnc", to: "Not on a list", dncOnly: true }));
  assert.deepEqual(fake.rows("client_dnc_entries").map((x) => x.client_id), [OTHER]);
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL && x.name === "My Agent").length, 1);
});

test("Market: Not on a list only takes off", { skip }, async () => {
  seed();
  agentDb = [agent("a1", "My Agent", ["my.agent@x.test", null])];
  okResult(await run({ type: "market.move", ids: ["a1"], to: "Not on a list" }));
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL).length, 0);
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === OTHER).length, 1);
  await settle();
  assert.deepEqual(sent.filter((x) => x.what !== "usage").map((x) => x.what), [], "taking off sends nothing outside, and alerts no one (only counted as Market use)");
});

/* ---------------------------------------- Prospects ↔ the client's campaign (2 Nov) --- */

const syncOn = (portal = PORTAL) => { process.env.OS_PROSPECT_SYNC = "1"; process.env.OS_PROSPECT_SYNC_ONLY = portal; };
const recorded = () => sentOf("prospects").map((x) => x.args[0] as { action: string; source: string; agents: Array<{ id: string; name: string | null; inCampaigns?: unknown }>; who: string; osClientId: string | null; clientName: string });

test("Prospects ↔ campaign: every agent newly on Prospects is recorded (the run asks EmailBison whether one is already in a campaign); Slack after the answer", { skip }, async () => {
  seed();
  syncOn();
  campaignAgents = ["a5"];
  agentDb = [agent("a2", "New Prospect", ["new.prospect@x.test", null]), agent("a5", "In A Campaign", ["camp@x.test", null])];
  okResult(await run({ type: "market.move", ids: ["a2", "a5"], to: "Prospects" }));
  assert.deepEqual(recorded().map((r) => ({ action: r.action, source: r.source, agents: r.agents.map((a) => a.id).sort(), client: r.osClientId })), [{ action: "add", source: "prospects", agents: ["a2", "a5"], client: "os-bs" }]);
  assert.equal(sentOf("prospectsSlack").length, 0, "Slack waits for the answer");
  await settle();
  assert.equal(sentOf("prospectsSlack").length, 1);
  // Already on Prospects: nothing new to record.
  sent.length = 0;
  okResult(await run({ type: "market.move", ids: ["a2"], to: "Prospects" }));
  assert.deepEqual(recorded(), []);
});

test("Prospects ↔ campaign: moved off Prospects (no list, My Agents, DNC) — recorded to come out of the campaigns only for agents that WERE prospects", { skip }, async () => {
  seed();
  syncOn();
  fake.seed("os_demo_prospects", [{ portal_id: PORTAL, agent_id: "a2", added_by: "x" }]);
  campaignAgents = ["a6"];
  agentDb = [agent("a2", "Moved There", ["moved@x.test", null]), agent("a6", "In Campaign", ["in.campaign@x.test", null]), agent("a7", "Never A Prospect", ["never@x.test", null])];
  shownDb = new Map([["a6", [{ provider: "emailbison", id: "292", name: "BrokerStaffer 1 + Philly (EST)" }]], ["a9", [{ provider: "instantly", id: "uuid-1", name: "BrokerStaffer + Nicole" }]]]);
  agentDb.push(agent("a9", "Only Shown", ["only.shown@x.test", null]));
  okResult(await run({ type: "market.move", ids: ["a2", "a6", "a7", "a9"], to: "Not on a list" }));
  assert.deepEqual(recorded().map((r) => ({ action: r.action, agents: r.agents.map((a) => a.id).sort() })), [{ action: "remove", agents: ["a2", "a6", "a9"] }], "a prospect through any campaign the portal shows — Instantly's too");
  assert.deepEqual(recorded()[0].agents.find((a) => a.id === "a6")?.inCampaigns, [{ provider: "emailbison", id: "292", name: "BrokerStaffer 1 + Philly (EST)" }], "its campaigns go with it — the run looks there too");
  assert.equal(recorded()[0].agents.find((a) => a.id === "a2")?.inCampaigns, undefined);
  sent.length = 0;
  agentDb.push(agent("a8", "Campaign To DNC", ["c2dnc@x.test", null]));
  campaignAgents = ["a8"];
  okResult(await run({ type: "market.move", ids: ["a8"], to: "DNC List" }));
  assert.deepEqual(recorded().map((r) => ({ action: r.action, agents: r.agents.map((a) => a.id) })), [{ action: "remove", agents: ["a8"] }], "onto the DNC List: blocked AND out of the campaigns");
});

test("Prospects let go at once (27 Nov, Gabriel: \"click the Remove button at least four times\"): the campaigns' record of each agent taken off is dropped at the click — once recorded for the run; never unrecorded, with the sync off, or for Your DNC List's Remove", { skip }, async () => {
  const setUp = () => {
    seed();
    syncOn();
    campaignAgents = ["a6"];
    agentDb = [agent("a6", "In Campaign", ["in.campaign@x.test", null]), agent("a9", "Only Instantly", ["only.instantly@x.test", null]), agent("a7", "Never A Prospect", ["never@x.test", null])];
    shownDb = new Map([["a6", [{ provider: "emailbison", id: "292", name: "BrokerStaffer 1 + Philly (EST)" }]], ["a9", [{ provider: "instantly", id: "uuid-1", name: "BrokerStaffer + Nicole" }]]]);
  };
  const steps = () => sent.map((x) => x.what).filter((w) => w === "prospects" || w === "forget" || w === "forgetSet");
  setUp();
  okResult(await run({ type: "market.move", ids: ["a6", "a9", "a7"], to: "Not on a list" }));
  assert.deepEqual(steps(), ["prospects", "forget", "forgetSet"], "recorded for the run first, then let go, then Market's held set");
  const f = sentOf("forget")[0].args[0] as { orchClientId: string; osClientId: string | null; portalId: string; shown: Map<string, unknown[]> };
  assert.deepEqual([f.orchClientId, f.osClientId, f.portalId], ["orch-bs", "os-bs", PORTAL]);
  assert.deepEqual([...f.shown.keys()].sort(), ["a6", "a9"], "only the agents the portal showed in a campaign — EmailBison's and Instantly's");
  assert.deepEqual(sentOf("forgetSet")[0].args, ["orch-bs"]);
  // Onto the DNC List from Prospects: the same — it comes out of the campaigns too.
  setUp();
  okResult(await run({ type: "market.move", ids: ["a6"], to: "DNC List" }));
  assert.deepEqual(steps(), ["prospects", "forget", "forgetSet"]);
  // Not recorded: nothing let go — the run has nothing to take out of the campaigns, so the list keeps showing it.
  setUp();
  recordFails = true;
  okResult(await run({ type: "market.move", ids: ["a6", "a9"], to: "Not on a list" }));
  assert.deepEqual(steps(), ["prospects"]);
  // The sync off for this portal: recorded, but nothing acts on it — not let go either.
  setUp();
  recordMode = "off";
  okResult(await run({ type: "market.move", ids: ["a6", "a9"], to: "Not on a list" }));
  assert.deepEqual(steps(), ["prospects"]);
  // Setup › Your DNC List's Remove: off the DNC List only, Prospects untouched.
  setUp();
  okResult(await run({ type: "market.move", ids: ["a6"], to: "Not on a list", dncOnly: true }));
  assert.deepEqual(steps(), []);
  // Letting go fails: the move still goes through (the run drops the record once the leads are out).
  setUp();
  forgetFails = true;
  fake.seed("os_demo_prospects", [{ portal_id: PORTAL, agent_id: "a9", added_by: "x" }]);
  okResult(await run({ type: "market.move", ids: ["a6", "a9"], to: "Not on a list" }));
  assert.deepEqual(steps(), ["prospects", "forget"]);
  assert.deepEqual(fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL), [], "still off Prospects");
});

/* ------------------------------------- one agent, two records (11 Nov, Hetherington) --- */

/*
 * The agent database holds some agents twice: a Realtracs agent and its Georgia MLS copy, with no brokerage, city or
 * sales — the same address and name. Hetherington moved the blank copies to the DNC List and the full records stayed on
 * Prospects, reading "DNC List" (271 of them).
 */
const twins = () => {
  const full = { ...agent("f1", "Jay Clark", ["jwclark30@gmail.com", null]), office_city: "Franklin", sales_volume: 2_674_500 };
  const blank = { ...agent("g1", "Jay Clark", ["JWClark30@gmail.com", null]), brand: null, office_name: null };
  agentDb = [
    full, blank, agent("n1", "Jay Clark", ["jay@clarkteam.test", null]), agent("t1", "Pat Lee", ["jwclark30@gmail.com", null]),
    agent("p2", "Other Prospect", ["other@x.test", null]), agent("q1", "No Address", [null, null]), agent("m1", "Market Only", ["market.only@x.test", null]),
  ];
  fake.seed("os_demo_prospects", [
    ...["f1", "g1", "n1", "t1", "p2", "q1"].map((id) => ({ portal_id: PORTAL, agent_id: id, added_by: "amy@brokerstaffer.com" })),
    { portal_id: OTHER, agent_id: "f1", added_by: "someone" },
  ]);
};
const prospectIds = () => fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).map((x) => String(x.agent_id)).sort();

test("Market → DNC List: the agent's other record comes off Prospects too — one entry, one block, both out of the campaign; a colleague at its inbox stays", { skip }, async () => {
  seed();
  syncOn();
  twins();
  const r = await run({ type: "market.move", ids: ["g1"], to: "DNC List" });
  assert.deepEqual(r, { ok: true, message: "Jay Clark moved to DNC List." });
  assert.deepEqual(prospectIds(), ["n1", "p2", "q1", "t1"], "both records of the agent off; the namesake at another address, the colleague at its inbox, everyone else stay");
  assert.deepEqual(fake.rows("os_demo_prospects").filter((x) => x.portal_id === OTHER).map((x) => x.agent_id), ["f1"], "another portal's prospects untouched");
  assert.deepEqual(fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL && x.notes === "From Market").map((x) => [x.name, x.email]), [["Jay Clark", null]], "one entry, for the agent moved — by name");
  assert.deepEqual(recorded().map((x) => ({ action: x.action, agents: x.agents.map((a) => a.id).sort() })), [{ action: "remove", agents: ["f1", "g1"] }], "both recorded to come out of the client's campaigns");
  await settle();
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]), ["jwclark30@gmail.com"], "the address blocked once");
  assert.deepEqual(sentOf("slack.dncBulk").map((x) => (x.args[0] as { entries: unknown[] }).entries.length), [1], "one Slack line");
  assert.deepEqual(sentOf("moveAlert").map((x) => (x.args[1] as { agents: number }).agents), [1], "our team hears of the one agent moved");
});

test("Market → Not on a list or My Agents: the other record goes too; an agent not on Prospects, or with no address, only itself — and its Prospects are not read", { skip }, async () => {
  seed();
  twins();
  okResult(await run({ type: "market.move", ids: ["f1"], to: "Not on a list" }));
  assert.deepEqual(prospectIds(), ["n1", "p2", "q1", "t1"], "the full record moved, the blank one with it");
  seed();
  twins();
  okResult(await run({ type: "market.move", ids: ["g1"], to: "My Agents" }));
  assert.deepEqual(prospectIds(), ["n1", "p2", "q1", "t1"]);
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL && x.name === "Jay Clark").length, 1, "one My Agents entry");
  for (const id of ["q1", "m1"]) {
    seed();
    twins();
    const before = lookups;
    okResult(await run({ type: "market.move", ids: [id], to: "Not on a list" }));
    assert.equal(lookups - before, 1, `${id}: the agent itself looked up, never the portal's other prospects`);
    assert.deepEqual(prospectIds(), ["f1", "g1", "n1", "p2", "q1", "t1"].filter((x) => x !== id));
  }
  // To Prospects nothing changes: the page shows one record of an agent (shownProspects), whichever were added.
  seed();
  agentDb = [agent("f1", "Jay Clark", ["jwclark30@gmail.com", null]), agent("g1", "Jay Clark", ["jwclark30@gmail.com", null])];
  fake.seed("os_demo_prospects", [{ portal_id: PORTAL, agent_id: "g1", added_by: "x" }]);
  okResult(await run({ type: "market.move", ids: ["f1"], to: "Prospects" }));
  assert.deepEqual(prospectIds(), ["f1", "g1"]);
});

test("Market, several agents at once: copies come off only with a picked agent that is a prospect — onto the DNC List, every picked agent's", { skip }, async () => {
  const seedTwo = () => {
    seed();
    agentDb = [
      agent("p1", "Prospect Agent", ["pa@x.test", null]), { ...agent("pc", "Prospect Agent", ["pa@x.test", null]), brand: null },
      agent("x1", "Market Agent", ["ma@x.test", null]), { ...agent("xc", "Market Agent", ["ma@x.test", null]), brand: null },
    ];
    fake.seed("os_demo_prospects", ["p1", "pc", "xc"].map((id) => ({ portal_id: PORTAL, agent_id: id, added_by: "x" })));
  };
  seedTwo();
  okResult(await run({ type: "market.move", ids: ["p1", "x1"], to: "Not on a list" }));
  assert.deepEqual(prospectIds(), ["xc"], "the prospect and its copy off; the market agent's copy stays — as if each were moved alone");
  seedTwo();
  okResult(await run({ type: "market.move", ids: ["p1", "x1"], to: "DNC List" }));
  assert.deepEqual(prospectIds(), [], "both on the DNC List now: both copies off");
  assert.deepEqual(recorded().map((x) => x.agents.map((a) => a.id).sort()), [["p1", "pc", "xc"]], "every one that was a prospect recorded to come out of the campaigns");
});

test("Market → DNC List: the portal's campaigns unreadable — nothing at all changes (11 Nov review)", { skip }, async () => {
  seed();
  twins();
  contextFails = true;
  const r = await run({ type: "market.move", ids: ["g1"], to: "DNC List" });
  assert.deepEqual(r, { ok: false, status: 400, error: "That could not be saved. Please try again." });
  assert.equal(fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL && x.name === "Jay Clark").length, 0);
  assert.deepEqual(fake.rows("os_market_dnc_emails"), []);
  assert.deepEqual(prospectIds(), ["f1", "g1", "n1", "p2", "q1", "t1"]);
  await settle();
  assert.deepEqual(sentOf("blockEmail"), []);
});

test("Market → DNC List: the other records unreadable — nothing at all changes, said plainly; trying again does it all", { skip }, async () => {
  seed();
  syncOn();
  twins();
  lookupsBeforeFailing = 1;
  const r = await run({ type: "market.move", ids: ["g1"], to: "DNC List" });
  assert.deepEqual(r, { ok: false, status: 400, error: "That could not be saved. Please try again." });
  assert.deepEqual(prospectIds(), ["f1", "g1", "n1", "p2", "q1", "t1"], "nothing off Prospects");
  assert.equal(fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL && x.name === "Jay Clark").length, 0, "nothing on the DNC List");
  assert.deepEqual(fake.rows("os_market_dnc_emails"), [], "no address kept — so the page hides nothing");
  assert.deepEqual(recorded(), [], "nothing recorded for the campaigns");
  await settle();
  assert.deepEqual(sentOf("blockEmail"), [], "nothing blocked");
  lookupsBeforeFailing = Infinity;
  okResult(await run({ type: "market.move", ids: ["g1"], to: "DNC List" }));
  assert.deepEqual(prospectIds(), ["n1", "p2", "q1", "t1"]);
  assert.equal(fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL && x.name === "Jay Clark").length, 1, "one entry");
});

test("Prospects ↔ campaign: recorded whether or not the sync is on yet (2 Nov audit: a pick made while off was lost) — the queue decides what is done", { skip }, async () => {
  seed();
  agentDb = [agent("a2", "New Prospect", ["new.prospect@x.test", null])];
  okResult(await run({ type: "market.move", ids: ["a2"], to: "Prospects" }));
  assert.deepEqual(recorded().map((r) => [r.action, r.agents.map((a) => a.id)]), [["add", ["a2"]]], "switch off: recorded");
  seed();
  syncOn(OTHER);
  agentDb = [agent("a2", "New Prospect", ["new.prospect@x.test", null])];
  okResult(await run({ type: "market.move", ids: ["a2"], to: "Prospects" }));
  assert.deepEqual(recorded().map((r) => r.action), ["add"], "outside the fence: recorded");
});

test("Prospects ↔ campaign: the change is recorded BEFORE the list changes — a save that fails half way is settled by the run", { skip }, async () => {
  seed();
  agentDb = [agent("a2", "New Prospect", ["new.prospect@x.test", null])];
  fake.failWhen = (c) => c.method === "POST" && c.table === "os_demo_prospects";
  const r = await run({ type: "market.move", ids: ["a2"], to: "Prospects" });
  assert.equal(r.ok, false);
  assert.deepEqual(recorded().map((x) => x.action), ["add"], "recorded first (the run skips it: the agent never made it onto the list)");
});

test("Prospects ↔ campaign: the Setup wizard's pick — every agent that matches, no limit (Sankalp, 24 Nov), recorded as setup", { skip }, async () => {
  seed();
  syncOn();
  agentDb = Array.from({ length: 12_345 }, (_, i) => agent(`s${i}`, `Setup Agent ${i}`, [`setup${i}@x.test`, null]));
  matching = { ids: agentDb.map((a) => a.id), total: 12_345 };
  okResult(await run({ type: "market.moveAll", list: "market", query: "", to: "Prospects", setup: true }));
  assert.equal(fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).length, 12_345, "past the old 10,000 a click: every one");
  assert.deepEqual(recorded().map((r) => ({ action: r.action, source: r.source, n: r.agents.length })), [{ action: "add", source: "setup", n: 12_345 }], "recorded for the campaign as the setup's");
  // Setup finished (the wizard is closed to the client): still every one, but recorded as a Prospects change, not setup.
  fake.seed("os_portal_offers", [{ portal_id: PORTAL, offers: ["Path to leadership"] }]);
  fake.seed("os_demo_prospects", []);
  okResult(await run({ type: "market.moveAll", list: "market", query: "", to: "Prospects", setup: true }));
  assert.equal(fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).length, 12_345);
  assert.equal(recorded().at(-1)?.source, "prospects", "after setup: a Prospects change, not the setup's");
});

test("Prospects ↔ campaign: if who is a prospect can't be read, nothing is taken off (try again) — never off the list unrecorded", { skip }, async () => {
  seed();
  syncOn();
  fake.seed("os_demo_prospects", [{ portal_id: PORTAL, agent_id: "a2", added_by: "x" }]);
  agentDb = [agent("a2", "Moved There", ["moved@x.test", null])];
  fake.failWhen = (c) => c.method === "GET" && c.table === "os_demo_prospects";
  const r = await run({ type: "market.move", ids: ["a2"], to: "Not on a list" });
  fake.failWhen = null;
  assert.equal(r.ok, false);
  assert.deepEqual(fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).map((x) => x.agent_id), ["a2"], "still on Prospects");
  assert.deepEqual(recorded(), []);
});

test("Prospects ↔ campaign: a change that can't be recorded never fails the move — our team is told", { skip }, async () => {
  seed();
  syncOn();
  recordFails = true;
  agentDb = [agent("a2", "New Prospect", ["new.prospect@x.test", null])];
  okResult(await run({ type: "market.move", ids: ["a2"], to: "Prospects" }));
  assert.deepEqual(fake.rows("os_demo_prospects").filter((x) => x.portal_id === PORTAL).map((x) => x.agent_id), ["a2"], "on Prospects");
  await settle();
  assert.equal(sentOf("unrecorded").length, 1);
});

/* ------------------------------------------------ never another client --- */

test("Nothing here ever writes another client's rows", { skip }, async () => {
  const s = seed();
  const before = JSON.stringify(["client_pipeline_entries", "client_agents", "client_dnc_entries", "client_team_members"].map((t) => fake.rows(t).filter((x) => x.client_id === OTHER)));
  for (const a of [
    { type: "entry.stage", ids: [s.theirsEntry.id], stage: "hired" },
    { type: "entry.delete", ids: [s.theirsEntry.id, s.mineEntry.id] },
    { type: "agent.delete", ids: [s.theirAgent.id] },
    { type: "dnc.delete", ids: [s.theirDnc.id] },
    { type: "team.delete", ids: [s.otherMember.id] },
    { type: "agent.edit", id: s.theirAgent.id, name: "X", email: null, phone: null, license: null },
  ]) await run(a);
  await settle();
  const after = JSON.stringify(["client_pipeline_entries", "client_agents", "client_dnc_entries", "client_team_members"].map((t) => fake.rows(t).filter((x) => x.client_id === OTHER)));
  assert.equal(after, before);
});

/* ------------------------------------------- the current portal's extras (28 Oct) --- */

test("Add and Edit: the chosen day at noon UTC, the replacement mark, a Client Entry with the source split; an edit re-sends neither unless changed", { skip }, async () => {
  const s = seed({ flags: { pipeline_source_split: true } });
  const r = await run({ type: "entry.add", lead_name: "Dana", introduced_at: "2026-09-15", needs_replacement: true });
  okResult(r);
  const row = rowOf("client_pipeline_entries", (r as { id: string }).id)!;
  assert.deepEqual([row.introduced_at, row.needs_replacement, row.source], ["2026-09-15T12:00:00.000Z", true, "Client Entry"]);
  const before = rowOf("client_pipeline_entries", s.mineEntry.id)!.introduced_at;
  okResult(await run({ type: "entry.edit", id: s.mineEntry.id, lead_name: "Mine", lead_email: "mine@x.test", lead_phone: null, current_brokerage: null, agent_profile_url: null, needs_replacement: true }));
  const edited = rowOf("client_pipeline_entries", s.mineEntry.id)!;
  assert.equal(edited.introduced_at, before);
  assert.equal(edited.needs_replacement, true);
  const body = fake.writes("client_pipeline_entries", "PATCH").at(-1)!.body as Record<string, unknown>;
  assert.equal("introduced_at" in body, false, "the date is not re-sent");
});

test("Custom fields: a blank value blanks the campaign's field; null takes the client's own off", { skip }, async () => {
  const s = seed();
  okResult(await run({ type: "entry.fields", id: s.mineEntry.id, fields: { "Sales Volume": "", Keep: null } }));
  assert.deepEqual(rowOf("client_pipeline_entries", s.mineEntry.id)!.custom_fields_overrides, { "Sales Volume": "" });
});

test("A bulk move takes this portal's agents out of a custom stage (Manage stages), as a single move does", { skip }, async () => {
  const s = seed({ flags: { manage_stages: true } });
  rowOf("client_pipeline_entries", s.mineEntry.id)!.custom_stage_key = "custom_abc12345";
  rowOf("client_pipeline_entries", s.theirsEntry.id)!.custom_stage_key = "custom_theirs01";
  okResult(await run({ type: "entry.stage", ids: [s.mineEntry.id, s.intro.id, s.theirsEntry.id], stage: "interview" }));
  assert.equal(rowOf("client_pipeline_entries", s.mineEntry.id)!.custom_stage_key, null);
  assert.equal(rowOf("client_pipeline_entries", s.mineEntry.id)!.stage, "interview");
  assert.equal(rowOf("client_pipeline_entries", s.theirsEntry.id)!.custom_stage_key, "custom_theirs01", "another client's is untouched");
  assert.equal(rowOf("client_pipeline_entries", s.theirsEntry.id)!.stage, "phone_screen");
});

test("The Interested column: an agent moves into it and out of it, nothing else about them changes, and no announcement goes", { skip }, async () => {
  const s = seed({ flags: { manage_stages: true } });
  fake.seed("client_pipeline_stages", [{ client_id: PORTAL, key: "custom_interested", label: "Interested", kind: "custom", sort_order: 0, hidden: false, color: "#0891b2", canonical_stage: null }]);
  okResult(await run({ type: "entry.customStage", ids: [s.intro.id], key: "custom_interested" }));
  assert.equal(rowOf("client_pipeline_entries", s.intro.id)!.custom_stage_key, "custom_interested");
  assert.equal(rowOf("client_pipeline_entries", s.intro.id)!.stage, "introduction", "the real stage is untouched");
  await settle();
  const sentBefore = sent.length;
  // Into Introduction: the same real stage, so only the column changes.
  okResult(await run({ type: "entry.stage", ids: [s.intro.id], stage: "introduction" }));
  assert.equal(rowOf("client_pipeline_entries", s.intro.id)!.custom_stage_key, null);
  assert.equal(rowOf("client_pipeline_entries", s.intro.id)!.stage, "introduction");
  await settle();
  assert.equal(sent.length, sentBefore, "no Introduction announced: the agent was already at that stage");
  // On to a real next stage.
  okResult(await run({ type: "entry.customStage", ids: [s.intro.id], key: "custom_interested" }));
  okResult(await run({ type: "entry.stage", ids: [s.intro.id], stage: "phone_screen" }));
  assert.equal(rowOf("client_pipeline_entries", s.intro.id)!.custom_stage_key, null);
  assert.equal(rowOf("client_pipeline_entries", s.intro.id)!.stage, "phone_screen");
  // Another client's agent is out of reach; an unknown column is refused.
  await run({ type: "entry.customStage", ids: [s.theirsEntry.id], key: "custom_interested" });
  assert.equal(rowOf("client_pipeline_entries", s.theirsEntry.id)!.custom_stage_key ?? null, null);
  assert.equal((await run({ type: "entry.customStage", ids: [s.mineEntry.id], key: "custom_not_here" })).ok, false);
});

test("The Interested column can be renamed and moved, but never removed or hidden, on a portal that has it; other portals' stages save as ever", { skip }, async () => {
  const s2 = seed({ flags: { manage_stages: true } });
  const canonical = STAGE_ORDER.map((c) => ({ key: c, label: c, kind: "canonical", canonical_stage: c, hidden: false, color: null }));
  // No such column: saves as ever.
  okResult(await run({ type: "stages.save", stages: canonical }));
  const column = { key: "custom_interested", label: "Interested", kind: "custom", canonical_stage: null, hidden: false, color: "#0891b2" };
  okResult(await run({ type: "stages.save", stages: [column, ...canonical] }));
  const shown = () => fake.rows("client_pipeline_stages").find((r) => r.key === "custom_interested")!;
  rowOf("client_pipeline_entries", s2.intro.id)!.custom_stage_key = "custom_interested";
  // Removing it is refused, in words that reach the person, and its agent stays in it.
  const removed = await run({ type: "stages.save", stages: canonical });
  assert.equal(removed.ok, false);
  assert.match(String((removed as { error?: string }).error), /Interested.*always shows/);
  assert.ok(shown());
  assert.equal(rowOf("client_pipeline_entries", s2.intro.id)!.custom_stage_key, "custom_interested");
  // Sent hidden: saved shown, and the rest of the save goes through.
  okResult(await run({ type: "stages.save", stages: [{ ...column, hidden: true }, ...canonical.map((c) => (c.key === "hired" ? { ...c, label: "Joined" } : c))] }));
  assert.equal(shown().hidden, false);
  assert.equal(fake.rows("client_pipeline_stages").find((r) => r.key === "hired")!.label, "Joined");
  // Hidden from the old portal, which can't refuse it: this portal's saves still work, and put it back.
  shown().hidden = true;
  okResult(await run({ type: "stages.save", stages: [{ ...column, hidden: true }, ...canonical] }));
  assert.equal(shown().hidden, false);
  // Renamed and moved.
  okResult(await run({ type: "stages.save", stages: [...canonical.slice(0, 1), { ...column, label: "Hot Leads" }, ...canonical.slice(1)] }));
  assert.equal(shown().label, "Hot Leads");
  // Its row can't be read: nothing is saved, nothing removed.
  fake.failWhen = (c) => c.table === "client_pipeline_stages" && c.method === "GET";
  const unread = await run({ type: "stages.save", stages: canonical });
  fake.failWhen = null;
  assert.equal(unread.ok, false);
  assert.ok(shown());
  assert.equal(rowOf("client_pipeline_entries", s2.intro.id)!.custom_stage_key, "custom_interested");
});

test("A bulk move takes agents out of Interested by itself: the stage route's own write, on this portal only", { skip }, async () => {
  const s2 = seed({ flags: { manage_stages: true } });
  rowOf("client_pipeline_entries", s2.intro.id)!.custom_stage_key = "custom_interested";
  rowOf("client_pipeline_entries", s2.theirsEntry.id)!.custom_stage_key = "custom_interested";
  const pipelineRoute = await import("../../app/api/tools/master-inbox/portal/[token]/pipeline/route.ts");
  const res = await pipelineRoute.PATCH(
    new Request("https://os.test/x", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "stage", ids: [s2.intro.id, s2.theirsEntry.id], stage: "phone_screen" }) }),
    { params: Promise.resolve({ token: TOKEN }) },
  );
  assert.equal(res.status, 200);
  assert.equal(rowOf("client_pipeline_entries", s2.intro.id)!.custom_stage_key, null);
  assert.equal(rowOf("client_pipeline_entries", s2.intro.id)!.stage, "phone_screen");
  assert.equal(rowOf("client_pipeline_entries", s2.theirsEntry.id)!.custom_stage_key, "custom_interested", "another client's is untouched");
});

test("A file exported from a portal with an Interested column imports: under Introduction, whatever the column is called", { skip }, async () => {
  seed({ flags: { manage_stages: true, pipeline_csv_upload: true } });
  fake.seed("client_pipeline_stages", [
    { client_id: PORTAL, key: "custom_interested", label: "Hot Leads", kind: "custom", sort_order: 0, hidden: false, color: null, canonical_stage: null },
    ...STAGE_ORDER.map((c, i) => ({ client_id: PORTAL, key: c, label: c, kind: "canonical", canonical_stage: c, sort_order: i + 1, hidden: false, color: null })),
  ]);
  const r = await run({ type: "entry.import", rows: [{ lead_name: "From A File", lead_email: "file@x.test", stage: "Hot Leads" }] });
  assert.equal(r.ok, true, JSON.stringify(r));
  const made = fake.rows("client_pipeline_entries").find((e) => e.lead_name === "From A File")!;
  assert.equal(made.stage, "introduction");
  assert.equal(made.custom_stage_key ?? null, null);
});

test("Notes: edited and deleted through the current portal's own route — on this portal's agents only", { skip }, async () => {
  const s = seed();
  // The route checks the note's agent belongs to the portal by the database's join; the fake carries that join on the row.
  const [mine, theirs] = fake.seed("client_pipeline_notes", [
    { entry_id: s.mineEntry.id, body: "first", client_pipeline_entries: { client_id: PORTAL } },
    { entry_id: s.theirsEntry.id, body: "theirs", client_pipeline_entries: { client_id: OTHER } },
  ]);
  okResult(await run({ type: "note.edit", entry: s.mineEntry.id, note: mine.id, body: "second" }));
  assert.equal(rowOf("client_pipeline_notes", mine.id)!.body, "second");
  assert.deepEqual(await run({ type: "note.edit", entry: s.theirsEntry.id, note: theirs.id, body: "x" }), { ok: false, status: 404, error: "That note is no longer there." });
  assert.deepEqual(await run({ type: "note.delete", entry: s.mineEntry.id, note: theirs.id }), { ok: false, status: 404, error: "That note is no longer there." });
  assert.equal(rowOf("client_pipeline_notes", theirs.id)!.body, "theirs");
  okResult(await run({ type: "note.delete", entry: s.mineEntry.id, note: mine.id }));
  assert.equal(rowOf("client_pipeline_notes", mine.id), undefined);
});

test("Push to Follow Up Boss: the current portal's push, its own words either way", { skip }, async () => {
  const s = seed({ fubKey: "fub-key" });
  assert.deepEqual(await run({ type: "entry.push", id: s.mineEntry.id }), { ok: true, message: "Sent to Follow Up Boss." });
  assert.deepEqual(sentOf("fub.push").map((x) => x.args), [[PORTAL, s.mineEntry.id]]);
  fubOutcome = { ok: true, mode: "updated", personId: "p1" };
  assert.deepEqual(await run({ type: "entry.push", id: s.mineEntry.id }), { ok: true, message: "Updated in Follow Up Boss." });
  fubOutcome = { ok: false, reason: "no_contact", message: "Lead has no email or phone — nothing to push to Follow Up Boss" };
  assert.deepEqual(await run({ type: "entry.push", id: s.intro.id }), { ok: false, status: 400, error: "Lead has no email or phone — nothing to push to Follow Up Boss" });
});

test("Adds say what the current portal says", { skip }, async () => {
  seed();
  assert.equal(((await run({ type: "agent.add", name: "A", email: "a@x.test", phone: null, license: null })) as { message: string }).message, "Agent added");
  assert.equal(((await run({ type: "dnc.add", kind: "company", name: "C", email: null, phone: null, brokerage: null, domain: "c.test", notes: null })) as { message: string }).message, "Added · pushed to provider blocklists");
  // An agent added to the DNC List needs an email (3 Nov) — refused without one, nothing saved.
  const before = fake.rows("client_dnc_entries").length;
  const noEmail = await run({ type: "dnc.add", kind: "agent", name: "D", email: null, phone: "555", brokerage: null, domain: null, notes: null });
  assert.deepEqual([noEmail.ok, (noEmail as { error?: string }).error], [false, "Add the agent's email — it's how we keep them out of your outreach."]);
  assert.equal(fake.rows("client_dnc_entries").length, before);
});

test("Market (28 Oct audit): agents already on the list are blocked too; a client's own same-name entry is never taken off; added before anything is taken off", { skip }, async () => {
  seed();
  agentDb = [agent("a1", "Jane Agent", ["jane@kw.test", null]), agent("a2", "Sam Other", ["sam@kw.test", null])];
  // Jane is already on the DNC List by name (the client typed her, no email); Sam is on My Agents as a Market entry.
  fake.seed("client_dnc_entries", [{ client_id: PORTAL, kind: "agent", name: "Jane Agent", email: null, notes: null, dedup_key: "x1" }]);
  fake.seed("client_agents", [{ client_id: PORTAL, name: "Sam Other", email: null, notes: "From Market" }]);
  okResult(await run({ type: "market.move", ids: ["a1", "a2"], to: "DNC List" }));
  const dnc = fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL);
  assert.deepEqual(dnc.map((x) => x.name).sort(), ["Jane Agent", "Sam Other"], "Jane not added twice; Sam added");
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL).length, 0, "Sam's Market entry came off My Agents");
  await settle();
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]).sort(), ["jane@kw.test", "sam@kw.test"], "both blocked — Jane too, though already listed");
  assert.deepEqual((sentOf("stop")[0].args[0] as Array<{ email: string }>).map((x) => x.email).sort(), ["jane@kw.test", "sam@kw.test"]);
  // A client's own name-only DNC entry for a different "Jane Agent" stays when Jane is taken off every list.
  sent.length = 0;
  okResult(await run({ type: "market.move", ids: ["a1"], to: "Not on a list" }));
  assert.ok(fake.rows("client_dnc_entries").some((x) => x.client_id === PORTAL && x.name === "Jane Agent" && x.notes === null), "the client's own entry stays");
  // Added first: when the add fails, nothing has been taken off.
  seed();
  agentDb = [agent("a2", "Sam Other", ["sam@kw.test", null])];
  fake.seed("client_agents", [{ client_id: PORTAL, name: "Sam Other", email: null, notes: "From Market" }]);
  fake.failWhen = ({ method, table }) => method === "POST" && table === "client_dnc_entries";
  const r = await run({ type: "market.move", ids: ["a2"], to: "DNC List" });
  assert.equal(r.ok, false);
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL).length, 1, "still on My Agents");
  fake.failWhen = null;
});

test("Market → DNC: an agent already on the list by name gets its address kept against that entry; none twice; before migration 0044 the move still goes through", { skip }, async () => {
  seed();
  fake.seed("os_market_dnc_emails", []);
  agentDb = [agent("a1", "Jane Agent", ["jane@kw.test", "jane.alt@gmail.test"])];
  const [typed] = fake.seed("client_dnc_entries", [{ client_id: PORTAL, kind: "agent", name: "Jane Agent", email: null, notes: null, dedup_key: "t1" }]);
  okResult(await run({ type: "market.move", ids: ["a1"], to: "DNC List" }));
  okResult(await run({ type: "market.move", ids: ["a1"], to: "DNC List" }));
  assert.deepEqual(fake.rows("os_market_dnc_emails").map((x) => [x.entry_id, x.email]), [[typed.id, "jane@kw.test"]]);
  assert.equal(fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL).length, 1, "not added twice");
  // The table not there yet: still moved, blocked and stopped.
  seed();
  fake.missingTables.add("os_market_dnc_emails");
  agentDb = [agent("a1", "Jane Agent", ["jane@kw.test", null])];
  okResult(await run({ type: "market.move", ids: ["a1"], to: "DNC List" }));
  await settle();
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]), ["jane@kw.test"]);
  assert.equal(sentOf("stop").length, 1);
});

test("Edits keep a stored address whose case alone differs — nothing blocked or stopped again (28 Oct audit)", { skip }, async () => {
  seed();
  const [row] = fake.seed("client_dnc_entries", [{ client_id: PORTAL, kind: "agent", name: "Jane", email: "Jane.Doe@Gmail.com", dedup_key: "jane.doe@gmail.com" }]);
  okResult(await run({ type: "dnc.edit", id: row.id, name: "Jane", email: "jane.doe@gmail.com", phone: null, brokerage: null, domain: null, notes: "only the notes" }));
  await settle();
  assert.equal(sentOf("blockEmail").length, 0);
  assert.equal(sentOf("stop").length, 0);
  assert.equal(rowOf("client_dnc_entries", row.id)!.email, "Jane.Doe@Gmail.com");
  assert.equal(rowOf("client_dnc_entries", row.id)!.notes, "only the notes");
  // A real change still blocks and stops, as the current portal.
  okResult(await run({ type: "dnc.edit", id: row.id, name: "Jane", email: "jane.new@x.test", phone: null, brokerage: null, domain: null, notes: null }));
  await settle();
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]), ["jane.new@x.test"]);
  assert.equal(sentOf("stop").length, 1);
});

/* ---------------------------------------------- the second audit (28 Oct) --- */

test("Market → DNC of 450 agents: the kept addresses are looked up 200 entries at a time, and every one is kept", { skip }, async () => {
  seed();
  fake.seed("os_market_dnc_emails", []);
  agentDb = Array.from({ length: 450 }, (_, i) => agent(`b${i}`, `Bulk Agent ${String(i).padStart(3, "0")}`, [`bulk${i}@kw.test`, null]));
  okResult(await run({ type: "market.move", ids: agentDb.map((x) => x.id), to: "DNC List" }));
  const lookups = fake.calls.filter((c) => c.table === "os_market_dnc_emails" && c.method === "GET").map((c) => (c.query.get("entry_id") ?? "").split(",").length);
  assert.ok(lookups.length >= 3 && lookups.every((n) => n <= 200), JSON.stringify(lookups));
  assert.equal(fake.rows("os_market_dnc_emails").length, 450);
  await settle();
  assert.equal(sentOf("blockEmail").length, 450);
});

test("Market: a step after the add failing still blocks, stops and posts — and says so; trying again finishes it", { skip }, async () => {
  seed();
  agentDb = [agent("a1", "Jane Agent", ["jane@kw.test", null])];
  fake.seed("client_agents", [{ client_id: PORTAL, name: "Jane Agent", email: null, notes: "From Market" }]);
  fake.failWhen = ({ method, table }) => method === "DELETE" && table === "client_agents";
  const r = await run({ type: "market.move", ids: ["a1"], to: "DNC List" });
  assert.deepEqual(r, { ok: false, status: 409, error: "Jane Agent is on DNC List now, but the rest didn't finish — please try again." });
  await settle();
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]), ["jane@kw.test"]);
  assert.equal(sentOf("stop").length, 1);
  assert.equal(sentOf("slack.dncBulk").length, 1);
  fake.failWhen = null;
  sent.length = 0;
  okResult(await run({ type: "market.move", ids: ["a1"], to: "DNC List" }));
  assert.equal(fake.rows("client_agents").filter((x) => x.client_id === PORTAL).length, 0, "off My Agents on the retry");
  assert.equal(fake.rows("client_dnc_entries").filter((x) => x.client_id === PORTAL && x.name === "Jane Agent").length, 1, "not added twice");
  await settle();
  assert.equal(sentOf("slack.dncBulk").length, 0, "nothing added on the retry, so no second post");
});

test("Market: the enriched (guessed) address never matches — a different person's own entry with that address stays", { skip }, async () => {
  seed();
  agentDb = [agent("a1", "Jane Agent", ["jane@kw.test", "shared@guess.test"])];
  // The client's own entry for someone else, whose real address is Jane's guessed one.
  fake.seed("client_agents", [{ client_id: PORTAL, name: "Other Person", email: "shared@guess.test", notes: null }]);
  okResult(await run({ type: "market.move", ids: ["a1"], to: "DNC List" }));
  assert.ok(fake.rows("client_agents").some((x) => x.client_id === PORTAL && x.email === "shared@guess.test"), "the other person's entry stays");
  await settle();
  assert.deepEqual(sentOf("blockEmail").map((x) => x.args[0]), ["jane@kw.test"]);
});

test("'Delete selected' is the current portal's bulk delete even for one row (no Slack); a row's own delete posts", { skip }, async () => {
  const s = seed();
  okResult(await run({ type: "agent.delete", ids: [s.myAgent.id], bulk: true }));
  await settle();
  assert.equal(sentOf("slack.agent").length, 0);
  const [another] = fake.seed("client_agents", [...fake.rows("client_agents"), { client_id: PORTAL, name: "Row Delete", email: "row@x.test" }]).slice(-1);
  okResult(await run({ type: "agent.delete", ids: [another.id] }));
  await settle();
  assert.equal((sentOf("slack.agent")[0]?.args[0] as { op: string } | undefined)?.op, "removed");
});

test("Staff on a real portal (29 Oct): the same save, in their own name — their Market use counted as staff's, never a client's", { skip }, async () => {
  seed();
  agentDb = [agent("a1", "Jane Agent", ["jane@kw.test", null])];
  okResult(await runPortalAction(PORTAL, { type: "market.move", ids: ["a1"], to: "My Agents" }, "eddy@brokerstaffer.com", "staff"));
  await settle();
  const u = sentOf("usage")[0]?.args[1] as Record<string, unknown> | undefined;
  assert.deepEqual([u?.who, u?.role, u?.kind, u?.rows], ["eddy@brokerstaffer.com", "staff", "market", 1]);
  assert.equal((sentOf("moveAlert")[0]?.args[1] as { who?: string } | undefined)?.who, "eddy@brokerstaffer.com", "the bell names who moved them");
  // Any other save: the current portal's own, exactly as the client's.
  okResult(await runPortalAction(PORTAL, { type: "agent.add", name: "Staff Added", email: "staff.added@x.test", phone: null, license: null }, "eddy@brokerstaffer.com", "staff"));
  assert.ok(fake.rows("client_agents").some((x) => x.client_id === PORTAL && x.name === "Staff Added"));
});

test("a portal's Prospects are read page by page in one fixed order — rows saved together share a time, and a tie must never skip or repeat an agent between pages (3 Nov audit)", { skip }, async () => {
  seed();
  const orders: string[] = [];
  fake.failWhen = (c) => {
    if (c.method === "GET" && c.table === "os_demo_prospects") orders.push(String(c.query.get("order")));
    return false;
  };
  fake.seed("os_demo_prospects", [{ portal_id: PORTAL, agent_id: "a2", added_by: "x" }]);
  agentDb = [agent("a2", "Moved There", ["moved@x.test", null])];
  okResult(await run({ type: "market.move", ids: ["a2"], to: "Not on a list" }));
  fake.failWhen = null;
  assert.ok(orders.length > 0);
  // Since 3 Dec by the table's own key alone (agent_id is unique on a portal), several pages at once, then put newest
  // first in the server (bulk-read.ts newestFirst — the same order, tested there): a page never skips or repeats one.
  assert.ok(orders.every((o) => /^agent_id\.asc$/.test(o)), `ordered by a unique key: ${orders.join(" | ")}`);
});

/* A domain block is the whole sending workspace's, not one client's: gmail.com would stop every Gmail agent for every client (5 Nov). */
test("a public email domain is never blocked: added, edited or imported, in words, and nothing reaches a provider", { skip }, async () => {
  seed();
  const added = await run({ type: "dnc.add", kind: "company", name: "Oops", email: null, phone: null, brokerage: null, domain: "gmail.com", notes: null });
  assert.equal(added.ok, false);
  assert.match(String((added as { error?: string }).error), /public email domain/);
  await settle();
  assert.deepEqual(sentOf("blockDomain"), []);

  sent.length = 0;
  const before = fake.rows("client_dnc_entries").length;
  const imported = await run({ type: "dnc.import", rows: [{ kind: "company", name: "Sister Office", domain: "gmail.com" }, { kind: "company", name: "Real Co", domain: "realco.test" }] });
  okResult(imported);
  assert.match((imported as { message: string }).message, /1 row skipped/);
  await settle();
  assert.deepEqual(sentOf("blockDomain").map((x) => x.args[0]), ["realco.test"]);
  assert.equal(fake.rows("client_dnc_entries").length, before + 1);
  assert.equal(fake.rows("client_dnc_entries").some((r) => r.domain === "gmail.com"), false);

  sent.length = 0;
  const company = fake.rows("client_dnc_entries").find((r) => r.domain === "realco.test")!;
  const edited = await run({ type: "dnc.edit", id: company.id, name: "Real Co", email: null, phone: null, brokerage: null, domain: "yahoo.com", notes: null } as never);
  assert.equal(edited.ok, false);
  assert.match(String((edited as { error?: string }).error), /public email domain/);
  assert.equal(fake.rows("client_dnc_entries").find((r) => r.id === company.id)!.domain, "realco.test");
  await settle();
  assert.deepEqual(sentOf("blockDomain"), []);
});
