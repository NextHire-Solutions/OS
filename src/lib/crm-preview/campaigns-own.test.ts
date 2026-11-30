/*
 * Which campaigns a client's portal lists on its Campaigns page — the emails a CLIENT edits live in EmailBison. Found by
 * the client's name, aliases and its own Analytics link (prospect-sync's rule); but a name or alias that another OS
 * client's linked Analytics row also carries must never put THAT client's campaigns on this page (audit 30 Nov; the
 * pause's rule since audit 23 Nov C2, mi-status-mirror's analyticsSecondRows). Run against the in-memory PostgREST.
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

const PORTAL = "11111111-2222-3333-4444-555555555555";
type Mod = typeof import("./campaigns.ts");
let mod: Mod | null = null;
if (canMock) {
  mock.module("./market", {
    namedExports: {
      marketContext: async () => ({ portal: { id: PORTAL, name: "Acme Group" }, client: { id: "os-acme-group", name: "Acme Group" }, orchClientId: null, mls: { ids: [], matched: [], unmatched: [] }, titles: [] }),
      mlsCatalog: async () => [],
    },
  });
  mod = (await import("./campaigns.ts")) as Mod;
}

function seed() {
  db.reset();
  db.seed("clients", [
    { id: "an-own", name: "Acme Realty" },
    { id: "an-other", name: "Acme" },
  ]);
  db.seed("campaign_clients", [
    { campaign_id: 101, client_id: "an-own", excluded: false, ambiguous: false },
    { campaign_id: 202, client_id: "an-other", excluded: false, ambiguous: false },
  ]);
  db.seed("instantly_campaign_clients", []);
  db.seed("campaigns", [
    { id: 101, name: "Acme Realty + Tampa, FL + ZF NS1 (EST)", status: "active", deleted_at: null },
    { id: 202, name: "Acme + Austin, TX + ZF NS2 (CST)", status: "active", deleted_at: null },
  ]);
  // This client was once called "Acme" (kept as an alias); "Acme" is now ANOTHER client, linked to its own row.
  db.seed("os_clients", [
    { id: "os-acme-group", name: "Acme Group", aliases: ["Acme"], an_client_id: "an-own", mi_client_id: PORTAL },
    { id: "os-acme", name: "Acme", aliases: [], an_client_id: "an-other", mi_client_id: "22222222-2222-3333-4444-555555555555" },
  ]);
  db.seed("os_setup_campaigns", []);
  db.seed("os_campaign_portals", []);
}

test("a client's Campaigns page never lists another client's campaigns through a shared name or alias", { skip }, async () => {
  seed();
  const own = await mod!.realDeps().ownCampaigns(PORTAL);
  assert.deepEqual((own ?? []).map((c) => c.id).sort(), ["101"], "its own linked row's campaign only — never os-acme's 202");
});
