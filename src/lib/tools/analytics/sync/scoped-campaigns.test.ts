import { test, mock } from "node:test";
import assert from "node:assert/strict";

/*
 * The per-campaign sweeps (steps, day stats, series, replies, sends) read their
 * campaign list from the cache. The cache held 1,218 rows on 23 Nov, 792 of
 * them deleted, and PostgREST stops an unpaged read at 1,000 — so about 218
 * campaigns were silently never synced. This runs sync-steps for real against
 * a database that caps every read at 1,000 rows, as PostgREST does.
 */
const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

const CAP = 1000;
type Row = Record<string, unknown>;
const db: Record<string, Row[]> = { campaigns: [], sequence_steps: [] };
let failCampaignsRead = false;

function from(table: string) {
  const q = {
    eq: [] as Array<[string, unknown]>,
    isNull: [] as string[],
    order: [] as string[],
    range: null as null | [number, number],
    op: "select" as "select" | "delete",
  };
  const run = () => {
    if (table === "campaigns" && failCampaignsRead) return { data: null, error: { message: "statement timeout" } };
    if (q.op === "delete") return { data: null, error: null };
    let out = db[table].filter(
      (r) => q.eq.every(([c, v]) => r[c] === v) && q.isNull.every((c) => r[c] === null || r[c] === undefined),
    );
    // Storage order is not id order: without ORDER BY the newest rows sit last.
    if (q.order.length) out = [...out].sort((a, b) => Number(a[q.order[0]]) - Number(b[q.order[0]]));
    if (q.range) out = out.slice(q.range[0], q.range[1] + 1);
    return { data: out.slice(0, CAP), error: null };
  };
  const b: Record<string, unknown> = {
    select: () => b,
    eq: (c: string, v: unknown) => (q.eq.push([c, v]), b),
    is: (c: string, v: unknown) => (assert.equal(v, null), q.isNull.push(c), b),
    not: () => b,
    in: () => b,
    order: (c: string) => (q.order.push(c), b),
    range: (a: number, z: number) => ((q.range = [a, z]), b),
    delete: () => ((q.op = "delete"), b),
    upsert: async (chunk: Row[]) => {
      db[table].push(...chunk);
      return { error: null };
    },
    then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, bad),
  };
  return b;
}

const asked: number[] = [];
let syncSteps: (ctx: { teamId: number }) => Promise<{ rowsWritten?: number }>;

test("setup", { skip }, async () => {
  mock.module("@/lib/tools/analytics/supabase", {
    namedExports: { getAnalyticsSupabase: () => ({ from }), analyticsTeamId: () => 2, fetchAllRows: async () => [] },
  });
  mock.module("@/lib/tools/analytics/emailbison/client.ts", {
    namedExports: {
      createEmailBisonClient: () => ({
        getCampaignSequenceSteps: async (id: number) => {
          asked.push(id);
          return { data: { sequence_id: id, sequence_steps: [{ id: id * 10, order: 1, email_subject: "Hi" }] } };
        },
      }),
      EmailBisonApiError: class extends Error {},
    },
  });
  syncSteps = (await import("./jobs.ts")).syncSteps as unknown as typeof syncSteps;
});

test("1,218 cached campaigns, 426 live: every live one is swept, no deleted one is", { skip }, async () => {
  db.campaigns = [];
  db.sequence_steps = [];
  asked.length = 0;
  // Live campaigns are the newest ids, and the deleted ones are stored first —
  // the order in which an unpaged read used to reach only the first 1,000.
  for (let id = 1; id <= 792; id++) db.campaigns.push({ id, team_id: 2, name: `Old ${id}`, deleted_at: "2026-10-01" });
  for (let id = 793; id <= 1218; id++) db.campaigns.push({ id, team_id: 2, name: `Live ${id}`, deleted_at: null });
  // Stored out of id order, as an upserted table is.
  db.campaigns.reverse();

  await syncSteps({ teamId: 2 });

  assert.equal(asked.length, 426, "every live campaign, once");
  assert.deepEqual(
    [...asked].sort((a, b) => a - b),
    Array.from({ length: 426 }, (_, i) => 793 + i),
  );
});

test("more than 1,000 live campaigns: the read pages past the cap", { skip }, async () => {
  db.campaigns = [];
  db.sequence_steps = [];
  asked.length = 0;
  for (let id = 1; id <= 2500; id++) db.campaigns.push({ id, team_id: 2, name: `Live ${id}`, deleted_at: null });

  await syncSteps({ teamId: 2 });

  assert.equal(new Set(asked).size, 2500);
});

test("a failed campaigns read fails the job instead of sweeping nothing", { skip }, async () => {
  asked.length = 0;
  failCampaignsRead = true;
  try {
    await assert.rejects(syncSteps({ teamId: 2 }), /campaigns: statement timeout/);
    assert.equal(asked.length, 0);
  } finally {
    failCampaignsRead = false;
  }
});
