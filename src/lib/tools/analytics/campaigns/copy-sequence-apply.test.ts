import { test, mock } from "node:test";
import assert from "node:assert/strict";

/*
 * applyCopy against a fake EmailBison and database (audit 23 Nov, H3 + M4).
 *
 *  - Replace creates the new emails first and deletes the old ones after. A
 *    target step that had sent is refused at the delete — so the campaign was
 *    left sending the OLD sequence followed by the new one, reported as
 *    {created: 0}, and the Push panel's Retry appended it once more.
 *  - The "only copy" snapshot of the old emails was written with its error
 *    ignored, and the deletes went ahead anyway.
 *  - The sent-step read was unpaged (one row per step per day).
 */
const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

type Step = { id: number; order: number | null; email_subject: string; email_body: string; wait_in_days: number; variant: boolean; variant_from_step_id: number | null; thread_reply: boolean };
const live: Record<number, Step[]> = {};
let nextStepId = 900;
const ebCalls: string[] = [];
let refuseDelete = new Set<number>();
let createFails: null | { statusCode?: number; message: string } = null;

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = { campaigns: [], campaign_step_stats_daily: [], campaign_audit_log: [], sequence_steps: [], copy_tags: [] };
let auditInsertFails = false;
let statsReadFails = false;
const CAP = 1000;

function from(table: string) {
  const q = { eq: [] as Array<[string, unknown]>, gt: [] as Array<[string, number]>, in: null as null | [string, unknown[]], range: null as null | [number, number], op: "select", payload: null as unknown };
  const run = () => {
    if (q.op === "insert") {
      if (table === "campaign_audit_log" && auditInsertFails) return { data: null, error: { message: "insert refused" } };
      const row = { id: tables[table].length + 1, ...(q.payload as Row) };
      tables[table].push(row);
      return { data: { id: row.id }, error: null };
    }
    if (q.op === "update") {
      for (const r of tables[table]) if (q.eq.every(([c, v]) => r[c] === v)) Object.assign(r, q.payload as Row);
      return { data: null, error: null };
    }
    if (q.op !== "select") return { data: null, error: null };
    if (table === "campaign_step_stats_daily" && statsReadFails) return { data: null, error: { message: "timeout" } };
    let out = tables[table].filter((r) => q.eq.every(([c, v]) => r[c] === v) && q.gt.every(([c, v]) => Number(r[c]) > v) && (!q.in || q.in[1].includes(r[q.in[0]])));
    if (q.range) out = out.slice(q.range[0], q.range[1] + 1);
    return { data: out.slice(0, CAP), error: null };
  };
  const b: Record<string, unknown> = {
    select: () => b,
    insert: (p: unknown) => ((q.op = "insert"), (q.payload = p), b),
    update: (p: unknown) => ((q.op = "update"), (q.payload = p), b),
    upsert: () => ((q.op = "upsert"), b),
    delete: () => ((q.op = "delete"), b),
    eq: (c: string, v: unknown) => (q.eq.push([c, v]), b),
    gt: (c: string, v: number) => (q.gt.push([c, v]), b),
    in: (c: string, v: unknown[]) => ((q.in = [c, v]), b),
    order: () => b,
    range: (a: number, z: number) => ((q.range = [a, z]), b),
    single: () => b,
    then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, bad),
  };
  return b;
}

class FakeEbError extends Error {
  statusCode?: number;
  constructor(message: string, statusCode?: number) { super(message); this.statusCode = statusCode; }
}

let applyCopy: typeof import("./copy-sequence.ts").applyCopy;

test("setup", { skip }, async () => {
  mock.module("@/lib/tools/analytics/supabase", { namedExports: { getAnalyticsSupabase: () => ({ from }), analyticsTeamId: () => 2 } });
  mock.module("@/lib/tools/analytics/emailbison/client.ts", {
    namedExports: {
      createEmailBisonClient: () => ({
        getCampaignSequenceSteps: async (id: number) => ({ data: { sequence_id: id * 10, sequence_steps: (live[id] ?? []).map((s) => ({ ...s })) } }),
        createSequenceSteps: async (id: number, _t: string, steps: Array<Record<string, unknown>>) => {
          ebCalls.push(`create ${id} x${steps.length}`);
          if (createFails) throw new FakeEbError(createFails.message, createFails.statusCode);
          for (const s of steps) live[id].push({ id: nextStepId++, order: Number(s.order), email_subject: String(s.email_subject), email_body: String(s.email_body), wait_in_days: 1, variant: false, variant_from_step_id: null, thread_reply: false });
          return { data: {} };
        },
        deleteSequenceStep: async (stepId: number) => {
          ebCalls.push(`delete ${stepId}`);
          if (refuseDelete.has(stepId)) throw new FakeEbError("The sequence step can not be deleted as emails have already been sent out for it.", 422);
          for (const k of Object.keys(live)) live[Number(k)] = live[Number(k)].filter((s) => s.id !== stepId);
          return {};
        },
        updateSequenceSteps: async () => ({}),
      }),
    },
  });
  mock.module("@/lib/tools/analytics/emailbison/errors.ts", { namedExports: { describeEmailBisonError: (e: unknown) => (e instanceof Error ? e.message : String(e)) } });
  mock.module("./client-fields-load", { namedExports: { clientFieldValuesForCampaign: async () => ({}) } });
  applyCopy = (await import("./copy-sequence.ts")).applyCopy;
});

const step = (id: number, order: number, subject: string): Step => ({ id, order, email_subject: subject, email_body: `<p>${subject}</p>`, wait_in_days: 1, variant: false, variant_from_step_id: null, thread_reply: false });
const OPTS = { includeVariants: true, includeAttachments: false, includeCopyTags: false };

function seed() {
  live[10] = [step(101, 1, "New 1"), step(102, 2, "New 2")];
  live[20] = [step(201, 1, "Old 1"), step(202, 2, "Old 2")];
  tables.campaigns = [{ id: 10, team_id: 2, name: "Source" }, { id: 20, team_id: 2, name: "Target" }];
  tables.campaign_step_stats_daily = [];
  tables.campaign_audit_log = [];
  ebCalls.length = 0;
  refuseDelete = new Set();
  createFails = null;
  auditInsertFails = false;
  statsReadFails = false;
}
const subjects = (id: number) => live[id].map((s) => s.email_subject);

test("Replace into a target whose first email has sent: refused before anything is written", { skip }, async () => {
  seed();
  // The step has sent, and the stats say so — but only past row 1,000 (one row per step per day).
  for (let d = 0; d < 1200; d++) tables.campaign_step_stats_daily.push({ campaign_id: 20, sequence_step_id: d < 1100 ? 202 : 201, stat_date: `day-${d}`, sent: 3 });
  refuseDelete = new Set([201]);
  const out = await applyCopy(10, 20, "replace", OPTS, "amy@x", 2);
  assert.equal(out.ok, false);
  assert.match(out.error ?? "", /already sent/);
  assert.deepEqual(ebCalls, [], "no create, no delete");
  assert.deepEqual(subjects(20), ["Old 1", "Old 2"]);
});

test("a delete refused after the new emails went in: reported as both, and never as 'nothing created'", { skip }, async () => {
  seed();
  // The stats had not caught up (day stats run every 3 hours): the pre-check passes, EmailBison refuses.
  refuseDelete = new Set([201]);
  const out = await applyCopy(10, 20, "replace", OPTS, "amy@x", 2);
  assert.equal(out.ok, false);
  assert.equal(out.created, 2, "the new emails are on the campaign");
  assert.equal(out.checkFirst, true, "not to be retried blind");
  assert.match(out.error ?? "", /WERE added/);
  assert.deepEqual(subjects(20), ["Old 1", "Old 2", "New 1", "New 2"]);
  const audit = tables.campaign_audit_log[0];
  assert.equal(audit.status, "error");
  assert.equal((audit.after_state as Row).created, 2);
});

test("the snapshot of the old emails not saved: nothing is written", { skip }, async () => {
  seed();
  auditInsertFails = true;
  const out = await applyCopy(10, 20, "replace", OPTS, "amy@x", 2);
  assert.equal(out.ok, false);
  assert.match(out.error ?? "", /could not be recorded/);
  assert.deepEqual(ebCalls, []);
});

test("the sent-step read failing: Replace refused, nothing written", { skip }, async () => {
  seed();
  statsReadFails = true;
  const out = await applyCopy(10, 20, "replace", OPTS, "amy@x", 2);
  assert.equal(out.ok, false);
  assert.deepEqual(ebCalls, []);
});

test("a create that came back 502: said it may have gone in, not to be retried blind", { skip }, async () => {
  seed();
  createFails = { statusCode: 502, message: "EmailBison 502 Bad Gateway" };
  const out = await applyCopy(10, 20, "append", OPTS, "amy@x", 2);
  assert.equal(out.ok, false);
  assert.equal(out.checkFirst, true);
  assert.match(out.error ?? "", /may have added/);
});

test("a create refused with a 422: a plain failure, retryable", { skip }, async () => {
  seed();
  createFails = { statusCode: 422, message: "The email body is required" };
  const out = await applyCopy(10, 20, "append", OPTS, "amy@x", 2);
  assert.equal(out.ok, false);
  assert.equal(out.checkFirst, false);
  assert.equal(out.created, 0);
});

test("a clean Replace still works: new in, old out", { skip }, async () => {
  seed();
  const out = await applyCopy(10, 20, "replace", OPTS, "amy@x", 2);
  assert.equal(out.ok, true);
  assert.equal(out.created, 2);
  assert.equal(out.deleted, 2);
  assert.deepEqual(subjects(20), ["New 1", "New 2"]);
});
