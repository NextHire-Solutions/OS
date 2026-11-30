/*
 * The Campaigns list's client filter (audit 23 Nov, M1). It used to read both mapping tables whole and build an id
 * list; unpaged, with 1,218 EmailBison mapping rows only 1,000 came back, so a client's campaigns past the cap left its
 * filter and "Unassigned" listed campaigns that HAVE a client — and Select all → Pause or Assign acted on them. The
 * filter now runs in the database on campaigns_unified's own client_id/excluded. A fake that caps every read at 1,000.
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

type Row = Record<string, unknown>;
const CAP = 1000;
const tables: Record<string, Row[]> = { campaigns_unified: [], campaign_clients: [], clients: [], campaigns: [] };

function from(table: string) {
  const q = { eq: [] as Array<[string, unknown]>, isNull: [] as string[], in: [] as Array<[string, string[], boolean]>, range: null as null | [number, number], count: false };
  const run = () => {
    let rows = (tables[table] ?? []).filter((r) =>
      q.eq.every(([c, v]) => r[c] === v) && q.isNull.every((c) => r[c] == null) &&
      q.in.every(([c, vs, neg]) => vs.includes(String(r[c])) !== neg));
    const count = rows.length;
    if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
    rows = rows.slice(0, CAP);
    return { data: rows, error: null, count: q.count ? count : null };
  };
  const b: Record<string, unknown> = {
    select: (_c?: string, o?: { count?: string }) => ((q.count = !!o?.count), b),
    eq: (c: string, v: unknown) => (q.eq.push([c, v]), b),
    is: (c: string, v: unknown) => (assert.equal(v, null), q.isNull.push(c), b),
    in: (c: string, vs: unknown[]) => (q.in.push([c, vs.map(String), false]), b),
    not: (c: string, op: string, v: string) => (op === "in" && q.in.push([c, v.replace(/[()"]/g, "").split(","), true]), b),
    or: () => b, ilike: () => b, filter: () => b,
    order: () => b,
    range: (a: number, z: number) => ((q.range = [a, z]), b),
    then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
  };
  return b;
}

mock.module("@/lib/tools/analytics/supabase", { namedExports: { getAnalyticsSupabase: () => ({ from }), analyticsTeamId: () => 2 } });
mock.module("@/lib/tools/analytics/sending-capacity-load", { namedExports: { loadSendingCapacity: async () => null } });
const { GET } = await import("./route.ts");

const ACME = "11111111-1111-4111-8111-111111111111";
const BETA = "22222222-2222-4222-8222-222222222222";
// 1,218 mapping rows (most for deleted campaigns, written first); 426 live campaigns, the Acme ones last.
for (let id = 1; id <= 1218; id++) {
  const client = id > 1150 ? ACME : id % 3 === 0 ? null : BETA;
  const excluded = id % 97 === 0;
  tables.campaign_clients.push({ campaign_id: id, client_id: client, excluded });
  if (id > 792) tables.campaigns_unified.push({ id: String(id), platform: "emailbison", team_id: 2, status: "active", name: `C${id}`, client_id: client, excluded });
}

const list = async (client: string) => {
  const res = await GET(new NextRequest(`http://os.test/api/tools/analytics/campaigns?client_ids=${client}&limit=500&status=all`));
  const body = (await res.json()) as { items: Array<{ id: string; clientId: string | null; excluded: boolean }>; total: number };
  return body;
};

test("a client's filter finds every one of its campaigns, past row 1,000 of the mapping", async () => {
  const b = await list(ACME);
  // 1151–1218, less #1164 (excluded).
  assert.equal(b.total, 67);
  assert.ok(b.items.every((c) => c.clientId === ACME && !c.excluded));
});

test("Unassigned lists only campaigns with no client and not excluded — never one that has a client", async () => {
  const b = await list("unassigned");
  assert.ok(b.items.length > 0);
  assert.ok(b.items.every((c) => c.clientId === null && !c.excluded), JSON.stringify(b.items.find((c) => c.clientId !== null || c.excluded)));
  const want = tables.campaigns_unified.filter((c) => c.client_id === null && !c.excluded).length;
  assert.equal(b.total, want);
});

test("Excluded lists only excluded campaigns", async () => {
  const b = await list("excluded");
  assert.ok(b.items.length > 0 && b.items.every((c) => c.excluded));
});

test("a value that is not a client id lists nothing, never everything", async () => {
  const b = await list("not-a-client");
  assert.equal(b.total, 0);
});
