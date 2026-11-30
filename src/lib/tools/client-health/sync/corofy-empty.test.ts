/*
 * The Corofy step against a bad answer from the intros feed (audit, 30 Nov). Since the standalone Client Health app
 * was switched off (24 Nov) this sync is the live writer: a feed that answers 200 with no introductions must not be
 * written as zero introductions for every client and every week.
 *
 * A real supabase-js client over the in-memory PostgREST; the feed is a stubbed fetch. Nothing leaves the process.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { FakePostgrest } from "../../master-inbox/test/fake-postgrest.ts";
import { newRunContext, refuseEmptyFeed, runCorofy } from "./runSync.ts";

const db = new FakePostgrest();
const realFetch = globalThis.fetch;
let feed: Record<string, unknown> = {};

const ENV = ["CLIENT_HEALTH_COROFY_ADMIN_TOKEN", "CLIENT_HEALTH_COROFY_BASE_URL", "MASTER_INBOX_SUPABASE_URL", "MASTER_INBOX_SUPABASE_SERVICE_ROLE_KEY"];
const saved = new Map(ENV.map((k) => [k, process.env[k]]));

beforeEach(() => {
  db.reset();
  for (const m of ["log", "warn", "error"] as const) mock.method(console, m, () => {});
  process.env.CLIENT_HEALTH_COROFY_ADMIN_TOKEN = "admin-jwt";
  process.env.CLIENT_HEALTH_COROFY_BASE_URL = "https://corofy.example";
  delete process.env.MASTER_INBOX_SUPABASE_URL;
  delete process.env.MASTER_INBOX_SUPABASE_SERVICE_ROLE_KEY;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "corofy.example") {
      if (url.pathname.endsWith("/portals")) return new Response("{}", { status: 404 });
      const label = url.searchParams.get("label") ?? "Introduction";
      return new Response(JSON.stringify(feed[label] ?? { ok: true, intros: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return db.fetch(input, init);
  }) as typeof fetch;
  db.seed("clients", [
    { name: "Acme Realty", campaign_aliases: [], billing_anchor_date: null, billing_interval: "biweekly", billing_interval_days: null, start_date: "2026-01-05", total_intros_corofy: 12, total_interested_corofy: 30, intro_dates: ["2026-09-01T10:00:00Z"] },
  ]);
  db.seed("sync_runs", []);
  db.seed("weekly_metrics", []);
});
afterEach(() => {
  globalThis.fetch = realFetch;
  mock.restoreAll();
  for (const k of ENV) {
    const v = saved.get(k);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const sb = () => createClient("http://supabase.test", "test-service-role", { auth: { persistSession: false } }) as unknown as SupabaseClient;
const NOW = new Date("2026-11-30T15:00:00.000Z");

test("an empty Introduction feed while clients hold introductions writes nothing and fails the step", async () => {
  feed = { Introduction: { ok: true, label: "Introduction", intros: [] } };
  const r = await runCorofy(newRunContext({ db: sb(), now: NOW }));
  assert.equal(r.ok, false);
  assert.match(r.error ?? "", /returned no rows while clients hold 12/);
  assert.equal(db.writes("weekly_metrics", "POST").length, 0, "no zero weeks written");
  assert.equal(db.writes("clients", "PATCH").length, 0, "no client's counts or intro dates wiped");
  assert.equal(db.rows("clients")[0].total_intros_corofy, 12);
});

test("{ ok: false } from the feed writes nothing", async () => {
  feed = { Introduction: { ok: false, error: "label lookup failed" } };
  const r = await runCorofy(newRunContext({ db: sb(), now: NOW }));
  assert.equal(r.ok, false);
  assert.equal(db.writes("weekly_metrics", "POST").length, 0);
  assert.equal(db.writes("clients", "PATCH").length, 0);
});

test("an empty Interested feed leaves the Interested counts alone; the introductions still sync", async () => {
  feed = {
    Introduction: { ok: true, intros: [{ client_name: "Acme Realty", assigned_at: "2026-11-24T15:00:00Z" }] },
    Interested: { ok: true, intros: [] },
    Hired: { ok: true, intros: [] },
  };
  const r = await runCorofy(newRunContext({ db: sb(), now: NOW }));
  assert.equal(r.ok, true);
  assert.equal(db.rows("clients")[0].total_intros_corofy, 1);
  assert.equal(db.rows("clients")[0].total_interested_corofy, 30, "not zeroed");
  const interestedWrites = db.writes("weekly_metrics", "POST").filter((c) => JSON.stringify(c.body).includes("interested_corofy"));
  assert.equal(interestedWrites.length, 0);
});

test("refuseEmptyFeed: a fresh install with nothing stored may be empty", () => {
  assert.doesNotThrow(() => refuseEmptyFeed("Introduction", [], [{ total_intros_corofy: 0 }, { total_intros_corofy: null }], "total_intros_corofy"));
  assert.doesNotThrow(() => refuseEmptyFeed("Introduction", [{}], [{ total_intros_corofy: 9 }], "total_intros_corofy"));
  assert.doesNotThrow(() => refuseEmptyFeed("Introduction", [], null, "total_intros_corofy"));
  assert.throws(() => refuseEmptyFeed("Introduction", [], [{ total_intros_corofy: 3 }], "total_intros_corofy"));
});
