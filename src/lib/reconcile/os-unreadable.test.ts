/*
 * A failed read of the master list is a failed check, never "0 clients, all accounted for" (audit 23 Nov, Roster L3).
 * The coverage, link and count reports read os_clients again and never looked at `unreadable`: coverage said every
 * client was accounted for, the link check found nothing, and the count panel listed every tool row as "not a client".
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

import { FakePostgrest } from "../tools/master-inbox/test/fake-postgrest.ts";

const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;
for (const m of ["log", "warn", "error", "info"] as const) mock.method(console, m, () => {});
const sb = () => createClient("http://supabase.test", "k", { auth: { persistSession: false } });

type Mod = typeof import("./status-readers.ts");
let mod: Mod | null = null;
if (canMock) {
  mock.module("@/lib/tools/analytics/supabase", { namedExports: { getAnalyticsSupabase: sb } });
  mock.module("@/lib/tools/client-health/supabase", { namedExports: { getSupabase: sb } });
  mock.module("@/lib/tools/master-inbox/supabase", { namedExports: { getMasterInboxSupabase: sb } });
  mock.module("@/lib/tools/onboarding/db", { namedExports: { getOnboardingDb: sb } });
  mock.module("@/lib/clients/os-db", { namedExports: { osTable: (t: string) => sb().from(t) } });
  mod = (await import("./status-readers.ts")) as Mod;
}

function seed() {
  db.reset();
  db.seed("clients", [{ id: "t1", name: "Acme Realty", status: "active" }]);
  db.seed("orch_clients", [{ id: "o1", client_name: "Acme Realty" }]);
  db.seed("os_client_tool_exceptions", []);
  db.seed("os_clients", [{ id: "c1", name: "Acme Realty", status: "active", aliases: [], mi_client_id: "t1", ch_client_id: "t1", an_client_id: "t1", orch_client_id: "o1" }]);
}

test("readable: the reports run", { skip }, async () => {
  seed();
  const coverage = await mod!.gatherCoverageReport();
  assert.equal(coverage.rows.length, 1);
  await mod!.gatherLinkReport();
  await mod!.gatherCountReport();
});

test("os_clients unreadable: coverage, links and counts fail, never report an empty all-clear", { skip }, async () => {
  seed();
  db.failWhen = ({ table }) => table === "os_clients";
  await assert.rejects(mod!.gatherCoverageReport(), /os_clients/);
  await assert.rejects(mod!.gatherLinkReport(), /os_clients/);
  await assert.rejects(mod!.gatherCountReport(), /os_clients/);
});
