/*
 * sending_volume's "partial" week (audit 23 Nov L2, re-checked 30 Nov): only the RUNNING week (Client Health's
 * week_key, the UTC Monday) is partial. On a Monday before the sync has written this week, the newest row is last
 * week — complete — and calling it partial made client_report skip it as "the last full week". Client Health is an
 * in-memory fake (fake-db.test-helper.ts).
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { FakeDb } from "./fake-db.test-helper.ts";

const ch = new FakeDb();
const none = new FakeDb();
mock.module("@/lib/tools/client-health/supabase", { namedExports: { getSupabase: () => ch.client() } });
mock.module("@/lib/tools/corofy/supabase", { namedExports: { getCorofySupabase: () => none.client() } });
mock.module("./identity.ts", { namedExports: { findClient: async () => ({ match: null, candidates: [] }), resolveAll: async () => [] } });

const { sendingVolumeTool } = await import("./tools-phase5.ts");

const row = (week_key: string) => ({ client_id: "h1", week_key, emails_sent: 1000, replies: 10, intros_corofy: 1 });

test("Monday morning, this week not written yet: last week is complete, nothing is partial", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-30T09:00:00Z") }); // a Monday
  ch.seed("weekly_metrics", [row("2026-11-23"), row("2026-11-16")]);
  const r = await sendingVolumeTool({ weeks: 4 });
  assert.ok("weeks" in r && r.weeks.length === 2, JSON.stringify(r));
  if (!("weeks" in r)) return;
  assert.deepEqual(r.weeks.map((w) => [w.week, "partial" in w]), [["2026-11-23", false], ["2026-11-16", false]]);
});

test("mid-week, this week written: only this week is partial", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-02T09:00:00Z") }); // a Wednesday
  ch.seed("weekly_metrics", [row("2026-11-30"), row("2026-11-23")]);
  const r = await sendingVolumeTool({ weeks: 4 });
  if (!("weeks" in r)) return assert.fail(JSON.stringify(r));
  assert.deepEqual(r.weeks.map((w) => [w.week, "partial" in w]), [["2026-11-30", true], ["2026-11-23", false]]);
});
