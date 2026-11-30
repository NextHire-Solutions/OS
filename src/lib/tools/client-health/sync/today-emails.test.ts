/*
 * "Daily Emails Sent" (clients.emails_today) when a source fails (audit, 30 Nov; 23 Nov Client Health L4, now live
 * because the OS sync is the writer). It is Instantly + EmailBison for today; a failed source, or a campaign whose
 * daily figures couldn't be read, must leave the stored figure alone rather than write a partial sum (or 0) over it.
 *
 * The whole runSync over a real supabase-js client and the in-memory PostgREST; Instantly and EmailBison are a
 * stubbed fetch. Nothing leaves the process.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { FakePostgrest } from "../../master-inbox/test/fake-postgrest.ts";
import { todayInET } from "../derive.ts";
import { runSync } from "./runSync.ts";

const db = new FakePostgrest();
const realFetch = globalThis.fetch;
const TODAY = todayInET();
/** EmailBison's answer for a path, or a status to fail with. */
let bison: (path: string) => { status: number; body: unknown } = () => ({ status: 500, body: { error: "down" } });

const ENV = ["CLIENT_HEALTH_INSTANTLY_API_KEY", "CLIENT_HEALTH_BISON_API_KEY", "CLIENT_HEALTH_BISON_BASE_URL", "CLIENT_HEALTH_COROFY_ADMIN_TOKEN", "CLIENT_HEALTH_COROFY_BASE_URL"];
const saved = new Map(ENV.map((k) => [k, process.env[k]]));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  db.reset();
  for (const m of ["log", "warn", "error"] as const) mock.method(console, m, () => {});
  process.env.CLIENT_HEALTH_INSTANTLY_API_KEY = "inst-key";
  process.env.CLIENT_HEALTH_BISON_API_KEY = "22|bison";
  process.env.CLIENT_HEALTH_BISON_BASE_URL = "https://bison.example";
  delete process.env.CLIENT_HEALTH_COROFY_ADMIN_TOKEN; // the Corofy step is skipped
  delete process.env.CLIENT_HEALTH_COROFY_BASE_URL;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "api.instantly.ai") {
      if (url.pathname === "/api/v2/campaigns") return json({ items: [{ id: "i1", name: "Acme Realty - Boston", status: 1 }, { id: "i2", name: "Beta Homes - Austin", status: 1 }] });
      if (url.pathname === "/api/v2/campaigns/analytics") return json([]);
      if (url.pathname === "/api/v2/campaigns/analytics/daily") return json([{ date: TODAY, sent: 5, replies: 0 }]);
    }
    if (url.host === "bison.example") {
      const r = bison(url.pathname);
      return json(r.body, r.status);
    }
    return db.fetch(input, init);
  }) as typeof fetch;
  db.seed("clients", [
    { id: "c-acme", name: "Acme Realty", campaign_aliases: [], instantly_campaign_ids: ["i1"], bison_campaign_ids: ["b1"], emails_today: 40, emails_today_date: TODAY },
    { id: "c-beta", name: "Beta Homes", campaign_aliases: [], instantly_campaign_ids: ["i2"], bison_campaign_ids: [], emails_today: 7, emails_today_date: TODAY },
  ]);
  db.seed("sync_runs", []);
  db.seed("weekly_metrics", []);
  db.seed("instantly_campaigns", []);
  db.seed("bison_campaigns", []);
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
const todayOf = (id: string) => db.rows("clients").find((c) => c.id === id)?.emails_today;

test("EmailBison down: a client with EmailBison campaigns keeps its figure; an Instantly-only one is written", async () => {
  bison = () => ({ status: 500, body: { error: "down" } });
  const r = await runSync({ db: sb() });
  assert.equal(r.instantly.ok, true);
  assert.equal(r.bison.ok, false);
  assert.equal(todayOf("c-acme"), 40, "not written as Instantly alone");
  assert.equal(todayOf("c-beta"), 5, "Beta has no EmailBison campaign: its figure is complete");
});

test("Instantly down: EmailBison-only clients are still written (a retired Instantly never freezes them)", async () => {
  db.seed("clients", [
    { id: "c-acme", name: "Acme Realty", campaign_aliases: [], instantly_campaign_ids: ["i1"], bison_campaign_ids: ["b1"], emails_today: 40, emails_today_date: TODAY },
    { id: "c-gamma", name: "Gamma Group", campaign_aliases: [], instantly_campaign_ids: [], bison_campaign_ids: ["b2"], emails_today: 9, emails_today_date: TODAY },
  ]);
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "api.instantly.ai") return json({ error: "down" }, 500);
    return real(input, init);
  }) as typeof fetch;
  bison = (path) => path === "/api/campaigns"
    ? { status: 200, body: { data: [{ id: 11, uuid: "b1", name: "Acme Realty - Boston", status: "active" }, { id: 12, uuid: "b2", name: "Gamma Group - Denver", status: "active" }], meta: { current_page: 1, last_page: 1 } } }
    : { status: 200, body: { data: [{ label: "Sent", dates: [[TODAY, 3]] }, { label: "Replied", dates: [] }] } };
  const r = await runSync({ db: sb() });
  assert.equal(r.instantly.ok, false);
  assert.equal(r.bison.ok, true);
  assert.equal(todayOf("c-acme"), 40, "Acme has an Instantly campaign: kept");
  assert.equal(todayOf("c-gamma"), 3, "Gamma is EmailBison only: written");
});

test("one EmailBison campaign unreadable: only its client is left alone", async () => {
  bison = (path) => path === "/api/campaigns"
    ? { status: 200, body: { data: [{ id: 11, uuid: "b1", name: "Acme Realty - Boston", status: "active" }], meta: { current_page: 1, last_page: 1 } } }
    : { status: 500, body: { error: "stats down" } };
  const r = await runSync({ db: sb() });
  assert.equal(r.bison.ok, true);
  assert.equal(todayOf("c-acme"), 40, "b1's daily stats were unreadable");
  assert.equal(todayOf("c-beta"), 5, "Beta's figure is known and written");
});

test("both sources read: every client is written", async () => {
  bison = (path) => path === "/api/campaigns"
    ? { status: 200, body: { data: [{ id: 11, uuid: "b1", name: "Acme Realty - Boston", status: "active" }], meta: { current_page: 1, last_page: 1 } } }
    : { status: 200, body: { data: [{ label: "Sent", dates: [[TODAY, 3]] }, { label: "Replied", dates: [] }] } };
  await runSync({ db: sb() });
  assert.equal(todayOf("c-acme"), 8);
  assert.equal(todayOf("c-beta"), 5);
});

// Audit 30 Nov: an empty EmailBison campaign list is a failed answer; relinking from it unlinked every client.
test("EmailBison listing no campaigns at all: nothing is unlinked", async () => {
  db.seed("bison_campaigns", [{ id: "b1", int_id: 11, name: "Acme Realty - Boston", status: "running", status_changed_at: null }]);
  bison = (path) => path === "/api/campaigns"
    ? { status: 200, body: { data: [], meta: { current_page: 1, last_page: 1 } } }
    : { status: 500, body: {} };
  const r = await runSync({ db: sb() });
  assert.equal(r.bison.ok, false);
  assert.match(r.bison.error ?? "", /listed no campaigns/);
  assert.deepEqual(db.rows("clients").find((c) => c.id === "c-acme")?.bison_campaign_ids, ["b1"]);
});
