/*
 * The client roster behind every assistant (and Claude connector) tool that takes a client name (audit 23 Nov M1,
 * re-checked 30 Nov): a Master Inbox read that fails must never be kept as an EMPTY roster for ten minutes — that made
 * every find_client, client_overview, campaigns_for_client, sending_volume … answer "No client named X" until the cache
 * ran out, long after Master Inbox was back. Every database is an in-memory fake (fake-db.test-helper.ts).
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { FakeDb } from "./fake-db.test-helper.ts";

for (const m of ["warn", "error"] as const) mock.method(console, m, () => {});

const mi = new FakeDb();
const os = new FakeDb();
const empty = new FakeDb();
mock.module("@/lib/supabase/admin", { namedExports: { createAdminSupabase: () => mi.client() } });
mock.module("@/lib/clients/os-db", { namedExports: { osTable: (t: string) => os.client().from(t) } });
mock.module("@/lib/tools/analytics/supabase", { namedExports: { getAnalyticsSupabase: () => empty.client(), analyticsTeamId: () => 2 } });
mock.module("@/lib/tools/client-health/supabase", { namedExports: { getSupabase: () => empty.client() } });
mock.module("@/lib/tools/corofy/supabase", { namedExports: { getCorofySupabase: () => empty.client() } });

const { findClient, _resetRosterCache } = await import("./identity.ts");

mi.seed("clients", [{ id: "c-homebase", name: "Homebase Realty" }, { id: "c-keyes", name: "The Keyes Company" }]);
os.seed("os_client_aliases", []);

test("Master Inbox's client list unreadable: the lookup fails loudly, and the next one (Master Inbox back) finds the client", async () => {
  mi.failing.add("clients");
  const first = await findClient("Homebase Realty").then((r) => r, (e: unknown) => e);
  mi.failing.delete("clients");
  const { match } = await findClient("Homebase Realty");
  assert.equal(match?.id, "c-homebase", "Master Inbox is back: the failed read was not kept as an empty roster for ten minutes");
  assert.ok(first instanceof Error && /Master Inbox/.test(first.message), "while it was down it said so, not 'no client named Homebase'");
});

test("the aliases unreadable: refused too, not kept as a roster with every alias-linked product missing", async () => {
  os.failing.add("os_client_aliases");
  _resetRosterCache(); // the roster above is cached for ten minutes: start this one cold
  const first = await findClient("Keyes").then((r) => r, (e: unknown) => e);
  os.failing.delete("os_client_aliases");
  const { match } = await findClient("Keyes");
  assert.equal(match?.id, "c-keyes");
  assert.ok(first instanceof Error && /aliases/.test(first.message));
});
