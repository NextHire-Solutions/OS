/*
 * setThreadLabel (the inbox's label click, and the Claude connector's inbox_set_label), against the fake PostgREST
 * (audit, 30 Nov): the assignment carries the thread's own workspace, whatever MASTER_INBOX_WORKSPACE_ID says.
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "../test/fake-postgrest.ts";

configureFakeEnvironment("MASTER_INBOX_");
delete process.env.MASTER_INBOX_WORKSPACE_ID;
const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;
for (const m of ["log", "warn", "error", "info"] as const) mock.method(console, m, () => {});
const later: Array<() => unknown> = [];
mock.module("next/server", { namedExports: { after: (task: () => unknown) => { later.push(task); } } });

const { setThreadLabel } = await import("./set-label.ts");

const WS = "00000000-0000-4000-8000-000000000001";

function seed() {
  db.reset();
  later.length = 0;
  const [t] = db.seed("threads", [{ workspace_id: WS, status: "open" }]);
  const [ooo, kw] = db.seed("labels", [{ workspace_id: WS, name: "OOO" }, { workspace_id: WS, name: "Keep Warm" }]);
  db.seed("label_assignments", [{ workspace_id: WS, label_id: ooo.id, target_type: "thread", target_id: t.id, assigned_by: "ai" }]);
  return { t: t.id, kw: kw.id };
}

test("the new label is written with the thread's workspace even with MASTER_INBOX_WORKSPACE_ID unset", async () => {
  const { t, kw } = seed();
  assert.deepEqual(await setThreadLabel(t, kw), { ok: true });
  const rows = db.rows("label_assignments");
  assert.deepEqual(rows.map((r) => [r.label_id, r.workspace_id]), [[kw, WS]]);
});

test("an unknown thread is refused before anything is wiped", async () => {
  const { kw } = seed();
  const r = await setThreadLabel("99999999-9999-4999-8999-999999999999", kw);
  assert.equal(r.ok, false);
  assert.equal(db.rows("label_assignments").length, 1, "nothing removed");
});
