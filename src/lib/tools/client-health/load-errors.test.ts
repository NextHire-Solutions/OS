/*
 * loadDashboardClients with a failed read (audit, 30 Nov; 23 Nov Client Health M4): a failed page of weekly_metrics
 * or of a campaign table must be reported, not served as zero sends and no campaigns — the billing-cycle pause acts
 * on this data and refuses only when `error` is set.
 *
 * A real supabase-js client over the in-memory PostgREST; the OS lookups are mocked. Nothing leaves the process.
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { createClient } from "@supabase/supabase-js";

import { FakePostgrest } from "../master-inbox/test/fake-postgrest.ts";

const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;
mock.module("./supabase", { namedExports: { getSupabase: () => createClient("http://supabase.test", "k", { auth: { persistSession: false } }) } });
mock.module("../../clients/master-lookup", { namedExports: { masterByToolId: async () => new Map() } });
mock.module("../../clients/billing-align-load", { namedExports: { stripeFactsByClient: async () => new Map() } });
mock.module("./per-lead-load", { namedExports: { perLeadByHealthId: async () => new Map() } });

const { loadDashboardClients } = await import("./loadDashboard.ts");

function seed() {
  db.reset();
  db.seed("clients", [{ id: "c1", name: "Acme Realty", plan: "production", weekly_target: 3, instantly_campaign_ids: [], bison_campaign_ids: ["b1"] }]);
  db.seed("weekly_metrics", []);
  db.seed("instantly_campaigns", []);
  db.seed("bison_campaigns", [{ id: "b1", int_id: 1, name: "Acme Realty - Boston", status: "running" }]);
}

test("all reads succeed: no error", async () => {
  seed();
  const r = await loadDashboardClients();
  assert.equal(r.source, "supabase");
  assert.equal(r.error, undefined);
  assert.equal(r.clients[0].bisonCampaigns.length, 1);
});

for (const table of ["weekly_metrics", "bison_campaigns", "instantly_campaigns"]) {
  test(`a failed ${table} read is reported in error, not served as fact`, async () => {
    seed();
    db.failWhen = (c) => c.table === table && c.method === "GET";
    const r = await loadDashboardClients();
    assert.equal(r.source, "supabase");
    assert.match(r.error ?? "", /couldn't be read/);
  });
}
