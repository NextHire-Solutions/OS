import { test, mock } from "node:test";
import assert from "node:assert/strict";

/*
 * Sends per step gate every step delete (the Sequence tab's save, its Live view, Copy sequence's Replace). One row per
 * step per day: a long campaign passes PostgREST's silent 1,000-row cap, and the step whose rows sat past it read as
 * "never sent". Run against a fake that caps every read at 1,000 and can fail.
 */
const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

let rows: Array<{ campaign_id: number; sequence_step_id: number; stat_date: string; sent: number }> = [];
let fail = false;
function from() {
  const q = { range: [0, 999] as [number, number], ordered: false };
  const b: Record<string, unknown> = {
    select: () => b, eq: () => b, gt: () => b,
    order: () => ((q.ordered = true), b),
    range: (a: number, z: number) => ((q.range = [a, z]), b),
    then: (ok: (v: unknown) => unknown) => Promise.resolve(
      fail ? { data: null, error: { message: "timeout" } }
        : { data: rows.slice(q.range[0], q.range[1] + 1).slice(0, 1000), error: null },
    ).then(ok),
  };
  return b;
}
let sentByStep: (id: number) => Promise<Map<number, number>>;
test("setup", { skip }, async () => {
  mock.module("@/lib/tools/analytics/supabase", { namedExports: { getAnalyticsSupabase: () => ({ from }) } });
  sentByStep = (await import("./step-sends.ts")).sentByStep;
});

test("a step whose rows sit past row 1,000 still reads as sent, with its whole total", { skip }, async () => {
  rows = [];
  for (let d = 0; d < 1100; d++) rows.push({ campaign_id: 5, sequence_step_id: 11, stat_date: `d${d}`, sent: 2 });
  for (let d = 0; d < 30; d++) rows.push({ campaign_id: 5, sequence_step_id: 12, stat_date: `d${d}`, sent: 1 });
  const sent = await sentByStep(5);
  assert.equal(sent.get(11), 2200);
  assert.equal(sent.get(12), 30, "the step past the cap");
});

test("a failed read throws, never 'nothing sent'", { skip }, async () => {
  fail = true;
  try {
    await assert.rejects(sentByStep(5), /campaign_step_stats_daily: timeout/);
  } finally {
    fail = false;
  }
});
