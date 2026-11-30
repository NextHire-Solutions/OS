/*
 * Which Analytics rows a pause (status → paused/churned, delete) acts on (audit 23 Nov, C2). By name alone, a client
 * renamed in the OS paused nothing while its campaigns kept sending, and the status leg said "This client has no
 * campaigns"; and a name or alias another client is linked by paused THAT client's campaigns. Now: the stored link
 * (os_clients.an_client_id) ∪ name/alias matches − rows linked to another client (mi-status-mirror's rule).
 * Callers that pass no OS id (prospect-sync, the My Agents / DNC sweep, the portal's Campaigns page) are unchanged.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "../tools/master-inbox/test/fake-postgrest.ts";

const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

configureFakeEnvironment("MASTER_INBOX_");
process.env.ANALYTICS_SUPABASE_URL = "http://supabase.test";
process.env.ANALYTICS_SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;
for (const m of ["log", "warn", "error", "info"] as const) mock.method(console, m, () => {});

type Mod = typeof import("./pause-campaigns.ts");
let mod: Mod | null = null;
/* What propagateStatus hands the pause (the campaigns leg). */
const pauseAsks: unknown[] = [];
type Prop = typeof import("./status-propagate.ts");
let prop: Prop | null = null;

if (canMock) {
  mod = (await import("./pause-campaigns.ts")) as Mod;
}

function seed() {
  db.reset();
  // Analytics: the renamed client's own row still carries the OLD name; another client's row is named "Acme".
  db.seed("clients", [
    { id: "an-own", name: "Acme Realty" },
    { id: "an-other", name: "Acme" },
    { id: "an-second", name: "Acme Group Florida" },
  ]);
  db.seed("campaign_clients", [
    { campaign_id: 101, client_id: "an-own", excluded: false, ambiguous: false },
    { campaign_id: 202, client_id: "an-other", excluded: false, ambiguous: false },
    { campaign_id: 303, client_id: "an-second", excluded: false, ambiguous: false },
  ]);
  db.seed("instantly_campaign_clients", []);
  db.seed("campaigns", [
    { id: 101, name: "Acme Realty - Tampa", status: "active", deleted_at: null },
    { id: 202, name: "Acme - Austin", status: "active", deleted_at: null },
    { id: 303, name: "Acme Group Florida - Miami", status: "active", deleted_at: null },
  ]);
  // The OS: this client renamed to "Acme Group" (aliases "Acme", "Acme Group Florida"); "Acme" is another client, linked.
  db.seed("os_clients", [
    { id: "os-acme-group", name: "Acme Group", aliases: ["Acme", "Acme Group Florida"], an_client_id: "an-own" },
    { id: "os-acme", name: "Acme", aliases: [], an_client_id: "an-other" },
  ]);
}

const ids = (r: Awaited<ReturnType<Mod["pauseCampaignsForClient"]>>) => r.plan.pausable.map((c) => c.id).sort();

test("renamed in the OS: the campaigns of its linked Analytics row are still paused", { skip }, async () => {
  seed();
  const r = await mod!.pauseCampaignsForClient({ id: "os-acme-group", name: "Acme Group", aliases: [], anClientId: "an-own" }, { apply: false });
  assert.equal(r.error, undefined);
  assert.deepEqual(ids(r), ["101"], "the linked row's campaign, though no spelling of the client names it");
});

test("a row another client is linked to is never paused for this one; an unlinked second market's row is", { skip }, async () => {
  seed();
  const r = await mod!.pauseCampaignsForClient(
    { id: "os-acme-group", name: "Acme Group", aliases: ["Acme", "Acme Group Florida"], anClientId: "an-own" },
    { apply: false },
  );
  assert.deepEqual(ids(r), ["101", "303"], "own link + its second market by alias; never os-acme's row through the alias \"Acme\"");
});

test("the os_clients read failing stops the pause plan with an error — never a guess", { skip }, async () => {
  seed();
  db.failWhen = ({ table }) => table === "os_clients";
  const r = await mod!.pauseCampaignsForClient({ id: "os-acme-group", name: "Acme Group", aliases: ["Acme"], anClientId: "an-own" }, { apply: false });
  assert.match(r.error ?? "", /os_clients/);
  assert.deepEqual(r.plan.pausable, []);
});

test("callers without an OS id (prospect-sync, the sweep, the portal): by name, alias and extra ids, as before", { skip }, async () => {
  seed();
  const strict = await mod!.campaignsOfClient({ name: "Acme Group", aliases: ["Acme"] }, ["an-own"]);
  assert.deepEqual(strict.map((c) => c.id).sort(), ["101", "202"], "unchanged: no exclusion without the OS id");
  const all = await mod!.allCampaignsOfClient({ name: "Acme Realty", aliases: [] });
  assert.deepEqual(all.map((c) => c.id), ["101"]);
  // The sweep's OwnerClient carries the OS id: still read by name and alias only.
  const owner = { id: "os-acme-group", name: "Acme Group", aliases: ["Acme"], miClientId: null, analyticsClientId: "an-own" };
  assert.deepEqual((await mod!.campaignsOfClient(owner)).map((c) => c.id), ["202"]);
});

test("a status change hands the pause the client's id and its Analytics link", { skip }, async () => {
  mock.module("@/lib/clients/pause-campaigns", {
    namedExports: {
      pauseCampaignsForClient: async (client: unknown) => {
        pauseAsks.push(client);
        return { plan: { pausable: [], skipped: [] }, applied: false, results: [] };
      },
    },
  });
  mock.module("@/lib/clients/analytics-direct", { namedExports: { updateAnalyticsClient: async () => {} } });
  mock.module("@/lib/tools/client-health/clientWrites", { namedExports: { updateClientRow: async () => ({ ok: true }) } });
  mock.module("@/lib/tools/client-health/supabase", { namedExports: { getSupabase: () => ({}) } });
  mock.module("@/lib/portals/status-push", { namedExports: { pushPortalStatus: () => {} } });
  mock.module("@/lib/clients/stripe-billing-live", { namedExports: { billingEnabled: () => false, syncBillingForClient: async () => ({ ok: true }) } });
  mock.module("@/lib/clients/billing-account", { namedExports: { otherCollectingSubscriptions: async () => [] } });
  mock.module("@/lib/tools/onboarding/db", { namedExports: { getOnboardingDb: () => ({}) } });
  mock.module("@/lib/clients/mi-status-mirror", {
    namedExports: { analyticsSecondRows: async () => [], miRowsFor: async () => [], writeMiStatusMirror: async () => 0 },
  });
  prop = (await import("./status-propagate.ts")) as Prop;
  await prop.propagateStatus(
    { id: "os-acme-group", name: "Acme Group", aliases: ["Acme"], links: { clientHealth: null, analytics: "an-own", masterInbox: null, onboarding: null } } as never,
    "churned",
  );
  assert.equal(pauseAsks.length, 1);
  assert.deepEqual(pauseAsks[0], { id: "os-acme-group", name: "Acme Group", aliases: ["Acme"], anClientId: "an-own" });
});
