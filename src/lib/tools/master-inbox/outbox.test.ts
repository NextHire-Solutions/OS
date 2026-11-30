/*
 * The introduction outbox (audit, 30 Nov): each side effect runs ONCE however
 * the immediate attempt and the drains from open tabs overlap. The notifiers
 * are stand-ins; the database is the in-memory PostgREST.
 */

import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "./test/fake-postgrest.ts";

configureFakeEnvironment("MASTER_INBOX_");
const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;
for (const m of ["log", "warn", "error", "info"] as const) mock.method(console, m, () => {});

const sent: string[] = [];
/** Runs inside the first n8n call — where a drain from another tab lands in the race. */
let duringN8n: (() => Promise<unknown>) | null = null;
mock.module("@/lib/tools/master-inbox/webhooks/n8n-introduction", {
  namedExports: {
    notifyIntroductionForThreads: async (ids: string[]) => {
      sent.push(`n8n:${ids.join(",")}`);
      const hook = duringN8n;
      duringN8n = null;
      if (hook) await hook();
    },
  },
});
mock.module("@/lib/tools/master-inbox/webhooks/slack-portal", {
  namedExports: { notifyPortalIntroductionForThreads: async (ids: string[]) => { sent.push(`slack:${ids.join(",")}`); } },
});
mock.module("@/lib/tools/master-inbox/integrations/push-pipeline-entry", {
  namedExports: { pushIntroPipelineEntriesForThreadsToFub: async (ids: string[]) => { sent.push(`fub:${ids.join(",")}`); } },
});
mock.module("@/lib/tools/master-inbox/interested-alerts", {
  namedExports: { deliverInterestedAlert: async (id: string) => { sent.push(`interested:${id}`); } },
});

const { enqueueIntroduction, drain } = await import("./outbox.ts");

const WS = "00000000-0000-4000-8000-000000000001";
const count = (prefix: string) => sent.filter((s) => s.startsWith(prefix)).length;

function seed() {
  db.reset();
  sent.length = 0;
  duringN8n = null;
  db.seed("workspaces", [{ id: WS }]);
  db.seed("side_effect_outbox", []);
}

test("a drain landing while the immediate attempt is still sending runs nothing twice", async () => {
  seed();
  let drained: Awaited<ReturnType<typeof drain>> | null = null;
  duringN8n = async () => { drained = await drain(); };
  await enqueueIntroduction("t1");
  assert.deepEqual(sent, ["n8n:t1", "slack:t1", "fub:t1"], "each notice once");
  assert.equal(drained!.claimed, 0, "the drain left the rows the attempt holds");
  assert.deepEqual(db.rows("side_effect_outbox").map((r) => r.status), ["done", "done", "done"]);
  assert.equal((await drain()).claimed, 0, "nothing left behind");
});

test("two drains at once (two open tabs) never run the same row twice", async () => {
  seed();
  db.seed("side_effect_outbox", ["n8n_introduction", "slack_introduction", "fub_push"].map((kind) => ({
    workspace_id: WS, kind, subject_id: "t2", payload: { thread_id: "t2" }, status: "pending", claimed_at: null, attempts: 1,
    created_at: "2026-11-30T10:00:00.000Z",
  })));
  const [a, b] = await Promise.all([drain(), drain()]);
  assert.equal(a.claimed + b.claimed, 3, "three rows, claimed once between them");
  assert.equal(count("n8n:"), 1);
  assert.equal(count("slack:"), 1);
  assert.equal(count("fub:"), 1);
});

test("an introduction enqueued twice at once (a double click) sends once", async () => {
  seed();
  await Promise.all([enqueueIntroduction("t3"), enqueueIntroduction("t3")]);
  assert.equal(count("n8n:"), 1);
  assert.equal(count("slack:"), 1);
  assert.equal(count("fub:"), 1);
});

test("a later re-introduction (the label taken off and put back) announces again, as before", async () => {
  seed();
  await enqueueIntroduction("t4");
  await enqueueIntroduction("t4");
  assert.equal(count("n8n:"), 2);
  assert.equal(count("slack:"), 2);
  assert.equal(count("fub:"), 2);
});

test("a stale claim (the process died mid-send) is retried by the drain", async () => {
  seed();
  db.seed("side_effect_outbox", [{
    workspace_id: WS, kind: "slack_introduction", subject_id: "t5", payload: {}, status: "pending",
    claimed_at: new Date(Date.now() - 10 * 60_000).toISOString(), attempts: 0, created_at: "2026-11-30T10:00:00.000Z",
  }]);
  const r = await drain();
  assert.deepEqual([r.claimed, r.done], [1, 1]);
  assert.deepEqual(sent, ["slack:t5"]);
});

test("with the outbox table missing the notices still go, once each (fire-and-forget)", async () => {
  seed();
  db.missingTables.add("side_effect_outbox");
  await enqueueIntroduction("t6");
  assert.deepEqual(sent, ["n8n:t6", "slack:t6", "fub:t6"]);
});
