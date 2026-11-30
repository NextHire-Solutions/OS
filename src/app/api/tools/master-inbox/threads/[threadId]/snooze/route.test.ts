/*
 * The inbox screen's Snooze (POST /threads/<id>/snooze), against the fake PostgREST (audit, 30 Nov): it runs the shared
 * lib, so a reminder that can't be saved is reported and the conversation is never left snoozed with nothing to bring
 * it back.
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "../../../../../../../lib/tools/master-inbox/test/fake-postgrest.ts";

configureFakeEnvironment("MASTER_INBOX_");
const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;
for (const m of ["log", "warn", "error", "info"] as const) mock.method(console, m, () => {});
mock.module("server-only", { namedExports: {} });
mock.module("@/lib/auth/workspace", { namedExports: { requireSession: async () => ({ user: { id: null }, activeWorkspace: { id: "ws" } }) } });
const { getMasterInboxSupabase } = await import("@/lib/tools/master-inbox/supabase");
mock.module("@/lib/supabase/server", { namedExports: { createServerSupabase: async () => getMasterInboxSupabase() } });

const { POST } = await import("./route.ts");

const WS = "00000000-0000-4000-8000-000000000001";
const UNTIL = "2026-12-01T14:00:00.000Z";
const call = (id: string, body: unknown) => POST(new Request("http://os.test/x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ threadId: id }) });

function seed() {
  db.reset();
  const [t] = db.seed("threads", [{ workspace_id: WS, status: "open" }]);
  db.seed("reminders", []);
  return t.id;
}

test("snooze: one pending reminder, the thread snoozed, ok", async () => {
  const t = seed();
  const res = await call(t, { remind_at: UNTIL, note: "call back" });
  assert.equal(res.status, 200);
  assert.deepEqual(db.rows("reminders").map((r) => [r.status, r.remind_at, r.note]), [["pending", UNTIL, "call back"]]);
  assert.equal(db.rows("threads")[0].status, "reminder");
});

test("a reminder that can't be saved: 500, and the conversation stays in the inbox", async () => {
  const t = seed();
  db.failWhen = (c) => c.method === "POST" && c.table === "reminders";
  const res = await call(t, { remind_at: UNTIL });
  assert.equal(res.status, 500);
  assert.equal(db.rows("threads")[0].status, "open");
});

test("un-snooze puts it back; an unknown thread is 404", async () => {
  const t = seed();
  db.rows("threads")[0].status = "reminder";
  assert.equal((await call(t, { dismiss: true })).status, 200);
  assert.equal(db.rows("threads")[0].status, "open");
  assert.equal((await call("99999999-9999-4999-8999-999999999999", { dismiss: true })).status, 404);
});
