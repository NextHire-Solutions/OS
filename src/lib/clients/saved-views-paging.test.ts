/*
 * Database saved views are read in pages (audit 23 Nov, Roster L6): `.limit(5000)` without an order was capped at the
 * server's 1,000 rows — an arbitrary 1,000 — so a client whose view fell outside read "Saved view missing".
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

import { FakePostgrest } from "../tools/master-inbox/test/fake-postgrest.ts";

const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;

type Mod = typeof import("./saved-views.ts");
let mod: Mod | null = null;
if (canMock) {
  mock.module("@/lib/tools/corofy/supabase", { namedExports: { getCorofySupabase: () => createClient("http://supabase.test", "k", { auth: { persistSession: false } }) } });
  mod = (await import("./saved-views.ts")) as Mod;
}

test("more than 1,000 saved views: every one is read", { skip }, async () => {
  db.reset();
  db.pageLimit = 1000;
  db.seed("saved_lists", Array.from({ length: 1500 }, (_, i) => ({ id: String(i + 1).padStart(5, "0"), name: `View ${i + 1}`, filters: { orchClientId: `o${i}` }, cached_count: i })));
  const views = await mod!.loadViews();
  assert.equal(views.length, 1500);
  assert.equal(new Set(views.map((v) => v.id)).size, 1500);
  assert.deepEqual(views.find((v) => v.id === "01500")?.orchClientIds, ["o1499"]);
});
