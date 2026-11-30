/*
 * The portal loaders read past Supabase's 1,000-row cap, and a large pipeline keeps its notes (audit 23 Nov, portal
 * M3). Before: entries were one `.range(0, 9_999)` read (cut at 1,000 by the server), and every entry's notes were
 * one `.in("entry_id", <all ids>)` read — past ~400 ids that URL overflows undici's 16 KB cap and the read comes
 * back empty with no error, so every note vanished for that client (the new portal, its chat, the OS's copy of the
 * old portal). Run against the in-memory PostgREST, which caps pages at 1,000 and fails an over-long `.in()`.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "../test/fake-postgrest.ts";

const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

configureFakeEnvironment("MASTER_INBOX_");
const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;
for (const m of ["error", "warn"] as const) mock.method(console, m, () => {});

type Mod = typeof import("./portal-data.ts");
const mod: Mod | null = canMock ? ((await import("./portal-data.ts")) as Mod) : null;

/** The URL-length trap: a read whose `in.(…)` list is longer than ~300 uuids never comes back (chunked-in.ts). */
function failLongIn(call: { method: string; table: string; query: URLSearchParams }): boolean {
  const v = call.query.get("entry_id") ?? "";
  return call.method === "GET" && v.startsWith("in.(") && v.split(",").length > 300;
}

test("a 1,500-entry pipeline loads every entry, and every entry keeps its notes, newest first", { skip }, async () => {
  db.reset();
  db.pageLimit = 1000;
  db.failWhen = failLongIn;
  const day = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 3_600_000).toISOString();
  const entries = db.seed(
    "client_pipeline_entries",
    Array.from({ length: 1500 }, (_, i) => ({ client_id: "c1", stage: "introduced", lead_name: `Lead ${i}`, introduced_at: day(i) })),
  );
  db.tables.get("client_pipeline_entries")!.push({ id: "other", client_id: "c2", stage: "introduced", introduced_at: day(0) });
  db.seed(
    "client_pipeline_notes",
    entries.flatMap((e, i) => [
      { entry_id: e.id, body: `first ${i}`, created_at: day(i), updated_at: day(i) },
      { entry_id: e.id, body: `second ${i}`, created_at: day(i + 1), updated_at: day(i + 1) },
    ]),
  );

  const out = await mod!.loadPipelineEntries("c1");
  assert.equal(out.length, 1500, "every entry, not the first 1,000");
  assert.equal(new Set(out.map((e) => e.id)).size, 1500, "no entry twice");
  assert.ok(!out.some((e) => e.id === "other"), "only this client's");
  const withNotes = out.filter((e) => e.notes_log.length === 2);
  assert.equal(withNotes.length, 1500, "every entry keeps both its notes");
  const e7 = out.find((e) => e.lead_name === "Lead 7")!;
  assert.deepEqual(e7.notes_log.map((n) => n.body), ["second 7", "first 7"]);
  // Newest introduction first, as before.
  assert.equal(out[0].lead_name, "Lead 1499");
  for (const c of db.calls.filter((c) => c.table === "client_pipeline_entries")) {
    assert.equal(c.query.get("order"), "introduced_at.desc,id.asc", "a unique order, so pages never skip or repeat");
  }
});

test("the My Agents, DNC and team lists page in a unique order (a Market move inserts rows with one created_at)", { skip }, async () => {
  db.reset();
  db.pageLimit = 1000;
  const at = "2026-11-24T20:00:00.000Z";
  db.seed("client_agents", Array.from({ length: 2300 }, (_, i) => ({ client_id: "c1", name: `A${i}`, created_at: at })));
  db.seed("client_dnc_entries", Array.from({ length: 1200 }, (_, i) => ({ client_id: "c1", kind: "agent", name: `D${i}`, created_at: at })));
  db.seed("client_team_members", [{ client_id: "c1", name: "T", created_at: at }]);
  assert.equal((await mod!.loadAgentEntries("c1")).length, 2300);
  assert.equal((await mod!.loadDncEntries("c1")).length, 1200);
  assert.equal((await mod!.loadTeamMembers("c1")).length, 1);
  const orders = new Map<string, Set<string>>();
  for (const c of db.calls.filter((c) => c.method === "GET")) orders.set(c.table, (orders.get(c.table) ?? new Set()).add(c.query.get("order") ?? ""));
  assert.deepEqual([...orders.get("client_agents")!], ["created_at.desc,id.asc"]);
  assert.deepEqual([...orders.get("client_dnc_entries")!], ["created_at.desc,id.asc"]);
  assert.deepEqual([...orders.get("client_team_members")!], ["created_at.asc,id.asc"]);
});
