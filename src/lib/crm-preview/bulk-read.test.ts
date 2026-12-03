import { test } from "node:test";
import assert from "node:assert/strict";

import { createClient } from "@supabase/supabase-js";

import { FakePostgrest } from "../tools/master-inbox/test/fake-postgrest.ts";
import { agentMemory, micros, newestFirst, parts, pooled, readAllPages } from "./bulk-read.ts";

/*
 * Reading a big list fast (3 Dec: Keyes's 84,386 prospects never loaded). The helpers, and the moved-prospects read
 * against a fake database: no request leaves the process.
 */

process.env.AGENT_SEARCH_SUPABASE_URL = "https://supabase.test";
process.env.AGENT_SEARCH_SUPABASE_SERVICE_ROLE_KEY = "fake";
const fake = new FakePostgrest();
globalThis.fetch = fake.fetch as typeof fetch;
const db = createClient("https://supabase.test", "fake", { auth: { persistSession: false }, global: { fetch: fake.fetch as typeof fetch } });
const { agentsByIds, demoProspectIds } = await import("./demo-market.ts");

const tick = () => new Promise((r) => setTimeout(r, 1));

test("pooled: never more than n at once, results in the jobs' order", async () => {
  let running = 0, most = 0;
  const jobs = Array.from({ length: 20 }, (_, i) => async () => { running++; most = Math.max(most, running); await new Promise((r) => setTimeout(r, (20 - i) % 4)); running--; return i; });
  assert.deepEqual(await pooled(jobs, 6), Array.from({ length: 20 }, (_, i) => i));
  assert.ok(most <= 6 && most >= 2, `at most 6 at once (${most})`);
  assert.deepEqual(await pooled([], 6), []);
});

test("readAllPages: every row once, in page order, ending at the short page; a whole wave of full pages reads on", async () => {
  const all = Array.from({ length: 2345 }, (_, i) => i);
  const asked: number[] = [];
  const got = await readAllPages(async (from, to) => { asked.push(from); return all.slice(from, to + 1); }, 100, 6);
  assert.deepEqual(got, all);
  assert.ok(asked.length <= 30, "stops after the wave with the short page");
  // An exact multiple: the empty page after it ends the read.
  const even = Array.from({ length: 600 }, (_, i) => i);
  assert.deepEqual(await readAllPages(async (f, t) => even.slice(f, t + 1), 100, 6), even);
  assert.deepEqual(await readAllPages(async () => [], 100, 6), []);
  // A list that can't be read: null, as before.
  assert.equal(await readAllPages(async (f) => (f >= 200 ? null : all.slice(f, f + 100)), 100, 6), null);
  // A short page mid-wave: the pages after it are dropped, never read twice.
  const got2 = await readAllPages(async (f, t) => (f === 300 ? all.slice(300, 350) : all.slice(f, t + 1)), 100, 6);
  assert.deepEqual(got2, all.slice(0, 350));
});

test("micros: PostgREST's timestamps exactly, fractions of any length, offsets", () => {
  assert.equal(micros("2026-12-02T21:45:48+00:00"), Date.parse("2026-12-02T21:45:48Z") * 1000);
  assert.equal(micros("2026-12-02T21:45:48.872+00:00"), Date.parse("2026-12-02T21:45:48Z") * 1000 + 872000);
  assert.equal(micros("2026-12-02T21:45:48.872123+00:00"), Date.parse("2026-12-02T21:45:48Z") * 1000 + 872123);
  assert.equal(micros("2026-12-02T21:45:48.87+00"), Date.parse("2026-12-02T21:45:48Z") * 1000 + 870000);
  assert.equal(micros("2026-12-02T22:45:48.5+01:00"), micros("2026-12-02T21:45:48.5Z"));
  assert.ok(micros("2026-12-02T21:45:48.000001+00:00") > micros("2026-12-02T21:45:48+00:00"), "a microsecond apart is apart");
  assert.equal(micros(null), -Infinity);
  assert.equal(micros("nonsense"), -Infinity);
});

test("newestFirst: newest first, the given order kept among equals", () => {
  const rows = [
    { id: "a", added_at: "2026-12-01T10:00:00+00:00" }, { id: "b", added_at: "2026-12-02T10:00:00.5+00:00" },
    { id: "c", added_at: "2026-12-02T10:00:00.5+00:00" }, { id: "d", added_at: null }, { id: "e", added_at: "2026-12-02T10:00:00.500001+00:00" },
  ];
  assert.deepEqual(newestFirst(rows).map((r) => r.id), ["e", "b", "c", "a", "d"]);
});

test("parts", () => {
  assert.deepEqual(parts([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(parts([], 2), []);
});

test("demoProspectIds: the same ids in the same order as one ORDER BY added_at DESC, agent_id query — read in pages", async () => {
  fake.reset();
  const P = "22222222-2222-4222-8222-222222222222", Q = "33333333-3333-4333-8333-333333333333";
  const rows = Array.from({ length: 2500 }, (_, i) => ({
    portal_id: P, agent_id: `ag-${String((i * 7919) % 2500).padStart(5, "0")}`,
    // Three batches; most agents share their batch's moment, as one big move gives.
    added_at: i < 1000 ? "2026-12-02T21:45:48.872+00:00" : i < 2000 ? "2026-11-30T10:00:00+00:00" : "2026-12-03T09:00:00.123456+00:00",
  }));
  fake.seed("os_demo_prospects", [...rows, { portal_id: Q, agent_id: "other-portal", added_at: "2026-12-04T00:00:00+00:00" }]);
  const want = [...rows].sort((a, b) => micros(b.added_at) - micros(a.added_at) || (a.agent_id < b.agent_id ? -1 : 1)).map((r) => r.agent_id);
  const got = await demoProspectIds(db, P);
  assert.equal(got?.length, 2500, "every one, once — and none of another portal's");
  assert.deepEqual(got, want);
  assert.deepEqual(await demoProspectIds(db, "44444444-4444-4444-8444-444444444444"), []);
});

test("agentsByIds: every agent, in parts the URL limit allows, eight at once", async () => {
  fake.reset();
  const ids = Array.from({ length: 1234 }, (_, i) => `id-${i}`);
  fake.seed("agents", ids.map((id) => ({ id, full_name: id })));
  const before = fake.calls.length;
  const got = await agentsByIds(ids);
  assert.deepEqual(got.map((r) => r.id).sort(), [...ids].sort());
  assert.equal(fake.calls.length - before, Math.ceil(1234 / 250), "250 a request");
});

test("agentMemory: an agent is read once; a longer list reads only its new agents; a missing one is remembered", async () => {
  const reads: string[][] = [];
  const db1 = new Map(["a", "b", "c", "d"].map((id) => [id, { id, v: 1 }]));
  let t = 0;
  const mem = agentMemory<{ id: string; v: number }>(async (ids) => { reads.push([...ids]); return ids.flatMap((id) => (db1.has(id) ? [db1.get(id)!] : [])); }, { ttlMs: 1000, max: 100, now: () => t });
  assert.deepEqual((await mem.get(["b", "a", "zz"])).map((r) => r.id), ["b", "a"], "in the list's order, a missing one left out");
  assert.deepEqual(reads, [["b", "a", "zz"]]);
  assert.deepEqual((await mem.get(["a", "b", "c", "zz", "a"])).map((r) => r.id), ["a", "b", "c"], "each once");
  assert.deepEqual(reads, [["b", "a", "zz"], ["c"]], "only the new agent read — the missing one is not asked again yet");
});

test("agentMemory: past ttl an agent is served as it was and read again in the background; nobody waits", async () => {
  const reads: string[][] = [];
  let v = 1, t = 0;
  let release: () => void = () => {};
  const mem = agentMemory<{ id: string; v: number }>(async (ids) => {
    reads.push([...ids]);
    if (reads.length > 1) await new Promise<void>((r) => { release = r; });
    return ids.map((id) => ({ id, v }));
  }, { ttlMs: 1000, max: 100, now: () => t });
  await mem.get(["a"]);
  v = 2; t = 5000;
  assert.deepEqual(await mem.get(["a"]), [{ id: "a", v: 1 }], "the old one, at once");
  assert.equal(reads.length, 2, "read again in the background");
  assert.deepEqual(await mem.get(["a"]), [{ id: "a", v: 1 }], "still served while that read runs — and not read a third time");
  assert.equal(reads.length, 2);
  release(); await tick();
  assert.deepEqual(await mem.get(["a"]), [{ id: "a", v: 2 }], "the fresh one once it came");
});

test("agentMemory: two pages asking at once share one read; a failed read throws and is not remembered", async () => {
  let n = 0, fail = true;
  const mem = agentMemory<{ id: string }>(async (ids) => { n++; await tick(); if (fail) throw new Error("down"); return ids.map((id) => ({ id })); }, { ttlMs: 1000, max: 100 });
  await assert.rejects(Promise.all([mem.get(["a", "b"]), mem.get(["b", "a"])]), /down/);
  assert.equal(n, 1, "one read for both");
  fail = false;
  assert.deepEqual((await mem.get(["a"])).map((r) => r.id), ["a"], "asked again after the failure");
});

test("agentMemory: at most `max` agents, the oldest let go first", async () => {
  const mem = agentMemory<{ id: string }>(async (ids) => ids.map((id) => ({ id })), { ttlMs: 1000, max: 3 });
  await mem.get(["a", "b", "c"]);
  await mem.get(["d"]);
  assert.equal(mem.size(), 3);
  let asked: readonly string[] = [];
  const mem2 = agentMemory<{ id: string }>(async (ids) => { asked = ids; return ids.map((id) => ({ id })); }, { ttlMs: 1000, max: 3 });
  await mem2.get(["a", "b", "c"]); await mem2.get(["d"]); await mem2.get(["a"]);
  assert.deepEqual(asked, ["a"], "a, the oldest, was let go and read again");
});
