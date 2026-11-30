import { test, mock } from "node:test";
import assert from "node:assert/strict";

/*
 * sync-entities against a database that caps every read at 1,000 rows and can
 * fail a read, as PostgREST does (audit 23 Nov, H5).
 *
 *  - The hand-pin read failing used to read as "no pins": every pinned campaign
 *    was rewritten as an automatic match by name, for good.
 *  - The client read failing used to unassign every campaign until the next run.
 *  - A cut-short EmailBison walk marked the campaigns it did not reach deleted.
 */
const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

const CAP = 1000;
type Row = Record<string, unknown>;
const db: Record<string, Row[]> = { teams: [], campaigns: [], clients: [], campaign_clients: [], outcome_events: [] };
const failRead = new Set<string>();

function from(table: string) {
  const q = {
    eq: [] as Array<[string, unknown]>,
    isNull: [] as string[],
    notNull: [] as string[],
    notIn: null as null | [string, Set<number>],
    in: null as null | [string, Set<unknown>],
    order: null as null | string,
    range: null as null | [number, number],
    head: false,
    update: null as null | Row,
  };
  const match = (r: Row) =>
    q.eq.every(([c, v]) => r[c] === v) &&
    q.isNull.every((c) => r[c] == null) &&
    q.notNull.every((c) => r[c] != null) &&
    (!q.notIn || !q.notIn[1].has(Number(r[q.notIn[0]]))) &&
    (!q.in || q.in[1].has(r[q.in[0]]));
  const run = () => {
    if (q.update) {
      const hit = db[table].filter(match);
      for (const r of hit) Object.assign(r, q.update);
      return { data: hit.map((r) => ({ id: r.id })), error: null };
    }
    if (failRead.has(table)) return { data: null, count: null, error: { message: "canceling statement due to statement timeout" } };
    let out = db[table].filter(match);
    if (q.head) return { data: null, count: out.length, error: null };
    if (q.order) out = [...out].sort((a, b) => Number(a[q.order!]) - Number(b[q.order!]));
    if (q.range) out = out.slice(q.range[0], q.range[1] + 1);
    return { data: out.slice(0, CAP), error: null };
  };
  const b: Record<string, unknown> = {
    select: (_cols?: string, opts?: { head?: boolean }) => ((q.head = !!opts?.head), b),
    eq: (c: string, v: unknown) => (q.eq.push([c, v]), b),
    is: (c: string, v: unknown) => (assert.equal(v, null), q.isNull.push(c), b),
    not: (c: string, op: string, v: unknown) => {
      if (op === "is") q.notNull.push(c);
      else q.notIn = [c, new Set(String(v).replace(/[()]/g, "").split(",").filter(Boolean).map(Number))];
      return b;
    },
    in: (c: string, vs: unknown[]) => ((q.in = [c, new Set(vs)]), b),
    order: (c: string) => ((q.order = q.order ?? c), b),
    limit: () => b,
    range: (a: number, z: number) => ((q.range = [a, z]), b),
    update: (patch: Row) => ((q.update = patch), b),
    upsert: (rows: Row | Row[], opts?: { onConflict?: string }) => {
      const key = opts?.onConflict ?? "id";
      for (const row of Array.isArray(rows) ? rows : [rows]) {
        const at = db[table].findIndex((r) => r[key] === row[key]);
        if (at >= 0) Object.assign(db[table][at], row);
        else db[table].push({ ...row });
      }
      return Promise.resolve({ error: null });
    },
    then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, bad),
  };
  return b;
}

let listed: Array<{ id: number; name: string }> = [];
let syncEntities: (ctx: { teamId: number }) => Promise<{ detail?: Record<string, unknown> }>;
let syncOutcomeAttribution: (ctx: { teamId: number }) => Promise<unknown>;

test("setup", { skip }, async () => {
  delete process.env.ANALYTICS_PORTAL_BASE_URL;
  mock.method(console, "warn", () => {});
  mock.module("@/lib/tools/analytics/supabase", {
    namedExports: { getAnalyticsSupabase: () => ({ from }), analyticsTeamId: () => 2, fetchAllRows: async () => [] },
  });
  mock.module("@/lib/tools/analytics/emailbison/client.ts", {
    namedExports: {
      createEmailBisonClient: () => ({
        getAllCampaigns: async () => listed,
        searchLeads: async () => [{ id: 77 }],
        // The person was first emailed by campaign 1,190 — Acme's, past row 1,000 of campaign_clients.
        getLeadSentEmails: async () => ({ data: [{ sent_at: "2026-11-01T10:00:00Z", campaign_id: 1190 }] }),
      }),
      EmailBisonApiError: class extends Error {},
    },
  });
  const jobs = await import("./jobs.ts");
  syncEntities = jobs.syncEntities as unknown as typeof syncEntities;
  syncOutcomeAttribution = jobs.syncOutcomeAttribution as unknown as typeof syncOutcomeAttribution;
});

/** 1,200 campaigns named for "Acme" or "Beta"; #7 and #1,150 pinned by hand to "Hand Pick" (client 3). */
function seed() {
  db.teams = [];
  db.clients = [
    { id: 1, team_id: 2, name: "Acme", aliases: [], match_mode: "contains" },
    { id: 2, team_id: 2, name: "Beta", aliases: [], match_mode: "contains" },
    { id: 3, team_id: 2, name: "Hand Pick", aliases: [], match_mode: "contains" },
  ];
  db.campaigns = [];
  db.campaign_clients = [];
  listed = [];
  for (let id = 1; id <= 1200; id++) {
    const name = `${id % 2 ? "Acme" : "Beta"} campaign ${id}`;
    listed.push({ id, name });
    db.campaigns.push({ id, team_id: 2, name, deleted_at: null });
    db.campaign_clients.push({ campaign_id: id, client_id: id % 2 ? 1 : 2, match_method: "auto" });
  }
  for (const id of [7, 1150]) Object.assign(db.campaign_clients[id - 1], { client_id: 3, match_method: "manual" });
}
const pin = (id: number) => db.campaign_clients.find((r) => r.campaign_id === id);

test("hand pins stay hand pins; the rest are matched by name", { skip }, async () => {
  seed();
  await syncEntities({ teamId: 2 });
  assert.deepEqual(pin(7), { campaign_id: 7, client_id: 3, match_method: "manual" });
  assert.equal(pin(1150)?.match_method, "manual");
  assert.equal(pin(1150)?.client_id, 3);
  assert.equal(pin(8)?.client_id, 2, "the rest are matched by name as before");
});

test("the pin read failing fails the job and rewrites no pin", { skip }, async () => {
  seed();
  failRead.add("campaign_clients");
  try {
    await assert.rejects(syncEntities({ teamId: 2 }), /campaign_clients: canceling statement/);
  } finally {
    failRead.delete("campaign_clients");
  }
  assert.equal(pin(7)?.match_method, "manual");
  assert.equal(pin(7)?.client_id, 3);
});

test("the client read failing fails the job and unassigns nothing", { skip }, async () => {
  seed();
  failRead.add("clients");
  try {
    await assert.rejects(syncEntities({ teamId: 2 }), /clients: canceling statement/);
  } finally {
    failRead.delete("clients");
  }
  assert.ok(db.campaign_clients.every((r) => r.client_id != null), "no campaign left without its client");
});

test("a cut-short EmailBison walk marks nothing deleted", { skip }, async () => {
  seed();
  listed = listed.slice(0, 400); // the cursor stopped advancing a third of the way through
  const out = await syncEntities({ teamId: 2 });
  assert.equal(db.campaigns.filter((c) => c.deleted_at != null).length, 0);
  assert.equal(out.detail?.markedDeleted, 0);
  assert.ok(out.detail?.deleteSkipped);
});

test("real deletions are still marked", { skip }, async () => {
  seed();
  listed = listed.filter((c) => c.id !== 5 && c.id !== 6);
  const out = await syncEntities({ teamId: 2 });
  assert.deepEqual(
    db.campaigns.filter((c) => c.deleted_at != null).map((c) => c.id),
    [5, 6],
  );
  assert.equal(out.detail?.markedDeleted, 2);
});

test("attribution: a campaign whose owner row sits past row 1,000 is credited to its client, not thrown out as a mismatch", { skip }, async () => {
  seed();
  // Stored in an order where the unpaged read never reached #1,190's owner row.
  db.campaign_clients.reverse();
  db.campaign_clients.push(...db.campaign_clients.splice(0, 100));
  Object.assign(db.campaign_clients.find((r) => r.campaign_id === 1190)!, { client_id: 3 });
  db.outcome_events = [{ id: "o1", team_id: 2, email: "agent@x.test", source_lead_id: null, resolved_client_id: 3, resolution: null, source_platform: "direct" }];
  await syncOutcomeAttribution({ teamId: 2 });
  assert.equal(db.outcome_events[0].resolution, "email");
  assert.equal(db.outcome_events[0].resolved_campaign_id, 1190);
});
