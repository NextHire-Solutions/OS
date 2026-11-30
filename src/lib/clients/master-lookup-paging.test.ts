/*
 * The per-portal team / agents / DNC counts page client_agents (~11k rows) and client_dnc_entries (~14k) in 1,000s.
 * Offset paging needs a unique order, or pages can skip or repeat rows (audit 23 Nov, Roster L7).
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "../tools/master-inbox/test/fake-postgrest.ts";

const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

configureFakeEnvironment("MASTER_INBOX_");
const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;

type Mod = typeof import("./master-lookup.ts");
const mod: Mod | null = canMock ? ((await import("./master-lookup.ts")) as Mod) : null;

test("every page of the people counts is read in id order, and every row counted once", { skip }, async () => {
  db.reset();
  db.pageLimit = 1000;
  db.seed("client_team_members", [{ id: 1, client_id: "p1" }]);
  db.seed("client_agents", Array.from({ length: 2500 }, (_, i) => ({ id: i + 1, client_id: i % 2 ? "p1" : "p2" })));
  db.seed("client_dnc_entries", [{ id: 1, client_id: "p2" }]);
  const counts = await mod!.portalPeopleByMiId();
  assert.deepEqual(counts.get("p1"), { team: 1, agents: 1250, dnc: 0 });
  assert.deepEqual(counts.get("p2"), { team: 0, agents: 1250, dnc: 1 });
  const reads = db.calls.filter((c) => c.method === "GET" && ["client_team_members", "client_agents", "client_dnc_entries"].includes(c.table));
  assert.ok(reads.length >= 5);
  for (const r of reads) assert.equal(r.query.get("order"), "id.asc", `${r.table} offset ${r.query.get("offset") ?? 0}`);
});
