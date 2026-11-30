/*
 * Snooze (the inbox's and the connector's inbox_snooze), against the fake PostgREST (audit, 30 Nov): a failed write is
 * reported, and a conversation is never left snoozed with no reminder to bring it back.
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "../test/fake-postgrest.ts";

configureFakeEnvironment("MASTER_INBOX_");
const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;
for (const m of ["log", "warn", "error", "info"] as const) mock.method(console, m, () => {});

const { snoozeThread, unsnoozeThread } = await import("./snooze.ts");

const WS = "00000000-0000-4000-8000-000000000001";
const UNTIL = "2026-12-01T14:00:00.000Z";

function seed() {
  db.reset();
  const [t] = db.seed("threads", [{ workspace_id: WS, status: "open" }]);
  db.seed("reminders", [{ workspace_id: WS, thread_id: t.id, remind_at: "2026-11-30T14:00:00.000Z", status: "pending" }]);
  return t.id;
}

test("snooze: the new reminder is the only pending one, and the thread is snoozed", async () => {
  const t = seed();
  assert.deepEqual(await snoozeThread(t, UNTIL, "call back"), { ok: true, remind_at: UNTIL });
  const pending = db.rows("reminders").filter((r) => r.status === "pending");
  assert.deepEqual(pending.map((r) => [r.remind_at, r.note]), [[UNTIL, "call back"]]);
  assert.equal(db.rows("threads")[0].status, "reminder");
});

test("snooze: a reminder that cannot be saved leaves everything as it was and says so", async () => {
  const t = seed();
  db.failWhen = (c) => c.method === "POST" && c.table === "reminders";
  const r = await snoozeThread(t, UNTIL, null);
  assert.equal(r.ok, false);
  assert.equal(db.rows("threads")[0].status, "open", "never snoozed with nothing to bring it back");
  assert.deepEqual(db.rows("reminders").map((x) => x.status), ["pending"], "the earlier reminder is untouched");
});

test("snooze / unsnooze: a failed thread update is reported, not answered ok", async () => {
  const t = seed();
  db.failWhen = (c) => c.method === "PATCH" && c.table === "threads";
  assert.equal((await snoozeThread(t, UNTIL, null)).ok, false);
  assert.equal((await unsnoozeThread(t)).ok, false);
});
