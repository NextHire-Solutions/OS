import "server-only";

import { boundedCache } from "@/lib/cache/bounded";
import { ttlCache } from "@/lib/cache/ttl";
import { osTable } from "@/lib/clients/os-db";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { readOnly } from "@/lib/tools/assistant/read-only";
import { getCorofySupabase } from "@/lib/tools/corofy/supabase";
import { loadAgentEntries, loadDncEntries, loadPipelineEntries } from "@/lib/tools/master-inbox/portals/portal-data";
import { DEMO_MARKET_MLS, DEMO_PORTAL_ID, isDemoPortal } from "@/lib/crm-preview/demo";
import { searchMarket } from "@/lib/crm-preview/market-engine";
import { loadMarketZips, marketFromMemory, requestNameOrder, requestPriceProof } from "@/lib/crm-preview/market-memory";
import { agentMemory, parts, pooled, readAllPages } from "@/lib/crm-preview/bulk-read";
import { agentsByIds, demoProspectIds, dncAddresses, filterProspects, marketDncEmails, mergeProspects, placeOf, PROSPECTS_MIGRATION, shownProspects, sortProspects, type AgentRow } from "@/lib/crm-preview/demo-market";

import {
  byListOrder, dbSortOf, zipCounts, bandRows, clientForPortal, DEAL_BANDS, LIST_PILL, listFor, listSets, marketFilters, marketScope, marketTitles, ownListEmail, salespeopleOnly, PLACE_KINDS, rangeFilter, SETUP_PAGE_SIZE, resolveMls, SALES_BANDS,
  type GroupRow, type MarketQuery, type MlsRow, type OsClientRow, type PlaceKind, type ReportGroup,
} from "./market-model";

/*
 * The redesign's Market, Prospects and Reports, read for the preview. See
 * market-model.ts for what each is, and src/app/crm-preview/page.tsx for who
 * may see them.
 *
 * READ-ONLY. Both databases are reached through the assistant's read-only
 * guard (insert/update/delete throw before a request exists), and the agent
 * database only through the Database app's own STABLE search functions,
 * inside which Postgres itself refuses a write.
 *
 * The agent database is live — the Database app, the scraper and the
 * onboarding app use it — so a report's counts run four at a time, and a
 * market's report is kept for 30 minutes.
 */

const agentDb = () => readOnly(getCorofySupabase());
const mi = () => readOnly(createAdminSupabase());

type Rpc = { data: unknown; error: { message?: string } | null };

async function rpc(fn: "fn_filter_search" | "fn_facet_options", args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = (await agentDb().rpc(fn, args)) as Rpc;
  if (error) throw new Error(error.message ?? `${fn} failed`);
  return data;
}

async function search(filters: Record<string, unknown>, limit: number, offset = 0, sort: { by: string; dir: "asc" | "desc" } = { by: "sales_volume", dir: "desc" }) {
  const d = (await rpc("fn_filter_search", {
    p_mode: "agent", p_source: "all", p_filters: filters, p_sort_by: sort.by, p_sort_dir: sort.dir, p_limit: Math.max(limit, 1), p_offset: offset,
  })) as { data?: Array<Record<string, unknown>>; totalCount?: number; salesVolumeTotal?: number } | null;
  return { rows: d?.data ?? [], total: Number(d?.totalCount) || 0, salesVolume: Number(d?.salesVolumeTotal) || 0 };
}


const mlsRows = ttlCache(async (): Promise<MlsRow[]> => {
  const { data, error } = await agentDb().from("mls").select("id, code, name, aliases");
  if (error) throw new Error(error.message);
  return (data ?? []) as MlsRow[];
}, { ttlMs: 30 * 60_000, key: () => "mls", shared: "crm-preview-mls" });

/** The agent database's MLS boards (code, name, aliases), kept 30 minutes — e.g. to match an MLS by an alias. */
export const mlsCatalog = (): Promise<MlsRow[]> => mlsRows();

/**
 * How many salespeople a list of MLS codes brings — Onboard a client's preview of the new portal's market before the
 * client exists (28 Oct). The same rule as the portal's (resolveMls, marketScope), counted by the database — never
 * loaded into memory, so a preview never pushes out a market someone is using. Kept 30 minutes per set; reads only.
 */
export const marketSizeFor = ttlCache(async (codes: readonly string[]): Promise<{ total: number; matched: Array<{ code: string; name: string }>; unmatched: string[] }> => {
  const mls = resolveMls(codes, await mlsRows());
  if (!mls.ids.length) return { total: 0, matched: [], unmatched: mls.unmatched };
  const { total } = await search(marketScope(mls.ids), 1);
  return { total, matched: mls.matched, unmatched: mls.unmatched };
}, { ttlMs: 30 * 60_000, key: (codes) => [...codes].map((c) => c.trim().toUpperCase()).sort().join(","), shared: "crm-preview-market-size" });

export interface MarketContext {
  portal: { id: string; name: string };
  /** The titles its market holds — salespeople; BrokerStaffer's own portal: team leaders and managing brokers (market-model marketTitles). */
  titles: readonly string[];
  client: { id: string; name: string } | null;
  mls: { ids: string[]; matched: Array<{ code: string; name: string }>; unmatched: string[] };
  orchClientId: string | null;
}

/**
 * A portal's client record alone — no market, no agent database — for the
 * Billing link, which needs no MLS and must not wait on the agent database.
 * undefined: no such portal; null: a portal no client record is linked to.
 */
export async function portalClient(portalId: string): Promise<{ id: string; name: string } | null | undefined> {
  const { data: portal } = await mi().from("clients").select("id, name, slug, portal_token").eq("id", portalId).maybeSingle();
  const p = portal as { id: string; name: string | null; slug: string | null; portal_token: string | null } | null;
  if (!p || p.slug === "unknown" || !p.portal_token) return undefined;
  const { data: rows, error } = await osTable("os_clients").select("id, name, aliases, mi_client_id, mls_codes, orch_client_id");
  if (error) throw new Error(error.message);
  const client = clientForPortal({ id: p.id, name: p.name ?? "" }, (rows ?? []) as unknown as OsClientRow[]);
  return client ? { id: client.id, name: client.name } : null;
}

/**
 * A portal's client, its market's MLSs and its id in the agent database. Null
 * for no such portal. Kept a minute per portal (26 Oct, speed): every page,
 * filter change and choice list read the portal and every client record
 * first — ~0.7 s, the slowest part of a request once the market answers from
 * memory. A change to a client in the OS (its Markets, its name) clears it at
 * once (clients/after-change.ts); otherwise the minute-old answer is served
 * while the new one is read.
 */
export const marketContext = ttlCache(readMarketContext, { ttlMs: 60_000, staleMs: 30 * 60_000, key: (portalId) => portalId, shared: "crm-preview-market-context" });

async function readMarketContext(portalId: string): Promise<MarketContext | null> {
  const { data: portal } = await mi().from("clients").select("id, name, slug, portal_token").eq("id", portalId).maybeSingle();
  const p = portal as { id: string; name: string | null; slug: string | null; portal_token: string | null } | null;
  if (!p || p.slug === "unknown" || !p.portal_token) return null;
  const [{ data: rows, error }, mls] = await Promise.all([
    osTable("os_clients").select("id, name, aliases, mi_client_id, mls_codes, orch_client_id"),
    mlsRows(),
  ]);
  if (error) throw new Error(error.message);
  const client = clientForPortal({ id: p.id, name: p.name ?? "" }, (rows ?? []) as unknown as OsClientRow[]);
  // The Demo Portal has no client record: a sample market (demo.ts), and no lists of anyone's.
  if (!client && isDemoPortal(p.id)) {
    return { portal: { id: p.id, name: p.name ?? "Demo Portal" }, titles: marketTitles(p.id), client: { id: "demo-portal", name: p.name ?? "Demo Portal" }, mls: resolveMls([...DEMO_MARKET_MLS], mls), orchClientId: null };
  }
  return {
    portal: { id: p.id, name: p.name ?? "Unnamed client" },
    titles: marketTitles(p.id),
    client: client ? { id: client.id, name: client.name } : null,
    mls: resolveMls(client?.mls_codes, mls),
    orchClientId: client?.orch_client_id ?? null,
  };
}

// Salespeople (BrokerStaffer's own: team leaders and managing brokers) — the page, its choices and counts, Reports and every move read the market through this (market-model.ts).
const marketBase = (ctx: MarketContext) => marketScope(ctx.mls.ids, ctx.titles);
/*
 * Memory holds only the salesperson market, keyed by its MLSs alone (market-memory.ts): any other market never asks it
 * — asking with another title would prove a salesperson copy against the wrong market and set it aside for everyone.
 */
const inMemory = (ctx: MarketContext) => salespeopleOnly(ctx.titles);
/** A cache key's part for the market's titles: "sp" for salespeople (as before), the titles otherwise. */
const titlesKey = (ctx: MarketContext) => (salespeopleOnly(ctx.titles) ? "sp" : ctx.titles.join("+"));
const prospectsBase = (ctx: MarketContext) => ({ orchClientIds: [ctx.orchClientId], orchClientMode: "include" });

/** Why a list cannot be shown for this client, or null when it can. */
export function unavailable(ctx: MarketContext, list: "market" | "prospects"): string | null {
  if (!ctx.client) return "This portal is not linked to a client record, so its market is unknown.";
  if (list === "market" && ctx.mls.ids.length === 0) {
    return ctx.mls.unmatched.length
      ? `The MLS on ${ctx.client.name}'s record (${ctx.mls.unmatched.join(", ")}) is not in the agent database.`
      : `${ctx.client.name}'s record has no MLS yet (Clients → the client → Markets), so its market is unknown.`;
  }
  // Prospects always show: the Demo's own, or a real client's campaign leads and the ones it moved there — with no
  // agent-database link (BrokerStaffer's own portal, 31 Oct), only the moved ones (localProspects).
  return null;
}

/*
 * Which of these agents are in the client's lists — the Database app's own
 * rule (fn_agent_where, orchClientIds): the client's campaign leads, or its
 * lead list while it has no campaign leads at all.
 *
 * The whole set per client is held (27 Oct, speed: two queries a page were
 * ~0.3 s of every Market request) — read in the background, page by page,
 * and refreshed after 10 minutes while the held one is still used. Until a
 * client's set is first read, the page's agents are looked up directly, as
 * before. Never more than one read per client at a time.
 */
type ClientSet = { ids: Set<string> | null; at: number; loading: boolean; gen?: number; read?: Promise<Set<string>> };
const CLIENT_SET_MS = 10 * 60_000;
function clientSets(): Record<string, ClientSet> {
  const g = globalThis as unknown as Record<string, Record<string, ClientSet>>;
  return (g.__osCrmClientCampaignSets ??= {});
}

async function readClientSet(orchClientId: string): Promise<Set<string>> {
  const db = agentDb();
  const { data: probe, error: pErr } = await db.from("v_agent_campaigns").select("agent_id").eq("client_id", orchClientId).limit(1);
  if (pErr) throw new Error(pErr.message);
  const table = (probe ?? []).length ? "v_agent_campaigns" : "orch_client_leads";
  // Four pages at once (3 Dec: Keyes's 47,794 campaign records were 48 pages one after another, ~9 s).
  const rows = await readAllPages(async (from, to) => {
    const { data, error } = await db.from(table).select("agent_id").eq("client_id", orchClientId).not("agent_id", "is", null).order("agent_id", { ascending: true }).range(from, to);
    if (error) throw new Error(error.message);
    return (data ?? []) as Array<{ agent_id: string | null }>;
  }, 1000, 4);
  const ids = new Set<string>();
  for (const r of rows ?? []) if (r.agent_id) ids.add(r.agent_id);
  return ids;
}

function heldClientSet(orchClientId: string, now = Date.now()): Set<string> | null {
  const all = clientSets();
  const cur = all[orchClientId];
  if (!cur || (now - cur.at > CLIENT_SET_MS && !cur.loading)) {
    const gen = cur?.gen ?? 0;
    all[orchClientId] = { ids: cur?.ids ?? null, at: cur?.at ?? 0, loading: true, gen };
    // A read the client's records changed under (forgetClientSet) is never kept: it may hold agents just taken off.
    const mine = () => (all[orchClientId]?.gen ?? 0) === gen;
    const read = readClientSet(orchClientId);
    (all[orchClientId] as ClientSet).read = read;
    void read
      .then((ids) => { if (mine()) all[orchClientId] = { ids, at: Date.now(), loading: false, gen }; })
      .catch(() => { if (mine()) all[orchClientId] = { ids: cur?.ids ?? null, at: cur?.at ?? 0, loading: false, gen }; });
  }
  // A held set is used for up to six hours while a newer one is read; older than that, the page asks directly.
  const held = all[orchClientId];
  return held?.ids && now - held.at < 6 * 60 * 60_000 ? held.ids : null;
}

/**
 * Agents were just taken off the client's Prospects and its campaign records dropped (portal-save, 27 Nov): the held
 * set is let go, so Market's labels and the List sort stop counting them at once. The next page asks the agent
 * database directly while a fresh set is read; a read already under way is not kept.
 */
export function forgetClientSet(orchClientId: string): void {
  const all = clientSets();
  all[orchClientId] = { ids: null, at: 0, loading: false, gen: (all[orchClientId]?.gen ?? 0) + 1 };
}

/*
 * More agents than this to look up and no held set yet: wait for the client's whole set instead (3 Dec: Keyes's
 * 84,386 moved prospects were 563 lookups of 150, ~3.5 minutes; its whole set is 48 pages, read four at a time).
 */
const WAIT_FOR_SET_OVER = 1500;

async function inClientLists(orchClientId: string, agentIds: string[]): Promise<Set<string>> {
  if (!agentIds.length) return new Set();
  const held = heldClientSet(orchClientId);
  if (held) return new Set(agentIds.filter((id) => held.has(id)));
  if (agentIds.length > WAIT_FOR_SET_OVER) {
    const entry = clientSets()[orchClientId];
    const read = entry?.read;
    if (read) {
      const ids = await read.catch(() => null);
      // Used only if it is still the client's set: one read before agents were taken off (forgetClientSet) is not.
      if (ids && clientSets()[orchClientId]?.ids === ids) return new Set(agentIds.filter((id) => ids.has(id)));
    }
  }
  const db = agentDb();
  const { data: probe } = await db.from("v_agent_campaigns").select("agent_id").eq("client_id", orchClientId).limit(1);
  const table = (probe ?? []).length ? "v_agent_campaigns" : "orch_client_leads";
  // In parts the gateway's URL limit allows: a client's moved prospects can be hundreds (31 Oct review); four at once.
  const got = await pooled(parts(agentIds, 150).map((part) => async () => {
    const { data, error } = await db.from(table).select("agent_id").eq("client_id", orchClientId).in("agent_id", part);
    if (error) throw new Error(error.message);
    return (data ?? []) as Array<{ agent_id: string | null }>;
  }), 4);
  const out = new Set<string>();
  for (const r of got.flat()) if (r.agent_id) out.add(r.agent_id);
  return out;
}

/** Which of these agents are prospects through the client's campaigns (its campaign leads in the agent database). */
export async function campaignProspectsAmong(ctx: MarketContext, agentIds: string[]): Promise<Set<string>> {
  return ctx.orchClientId ? inClientLists(ctx.orchClientId, agentIds) : new Set();
}

export interface MarketRow {
  id: string;
  name: string;
  title: string | null;
  brokerage: string | null;
  officeCity: string | null;
  mostTransactedCity: string | null;
  salesVolume: number | null;
  units: number | null;
  /** Average sales price, the last 12 months — the agent database's own figure, as its filter tests it (17 Nov). */
  avgPrice: number | null;
  /** The office's own name (the Setup wizard's Office column). */
  office: string | null;
  /** Whole years in the industry, where the database records it. */
  years: number | null;
  /**
   * Only on the Setup wizard's eight-a-page tables (their design has an Email
   * column), and only for an agent already on the client's own lists — My
   * Agents, the DNC List, its pipeline. A market agent's or a prospect's
   * email never leaves the server (the user, 17 Oct: no one may extract the
   * data); it is only matched against the client's lists.
   */
  email?: string | null;
  list: string;
  pill: string;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** One page of Market or Prospects. Emails are read to place agents on lists and never leave the server. */
/* The client's own lists: the only agents whose email may reach the browser. */
const OWN_LISTS: ReadonlySet<string> = new Set(["My Agents", "DNC List", "In your pipeline"]);

/*
 * The agents of a list kept here (the Demo's prospects, the ones a client moved to Prospects). Every page, filter and
 * select-all reads them; read each time, a long list was a dozen queries to the shared agent database a request
 * (31 Oct review). Remembered BY AGENT since 3 Dec (bulk-read.ts agentMemory): kept by the whole list, a list of
 * 84,386 was read again from scratch whenever one agent was added and every 10 minutes, minutes each time. Now each
 * agent is read once, a moved agent shows at once (only it is read), and after 10 minutes an agent is still served
 * while it is read again in the background. Shared across the server's bundles; at most 200,000 agents (~1 KB each).
 */
const agentRows = (() => {
  const g = globalThis as unknown as { __osCrmListedAgents?: Map<string, { row: AgentRow | null; at: number }> };
  return (g.__osCrmListedAgents ??= new Map());
})();
const listedAgents = agentMemory<AgentRow>((ids) => agentsByIds(ids), { ttlMs: 10 * 60_000, max: 200_000, store: agentRows });
const agentsOf = (ids: readonly string[]): Promise<AgentRow[]> => listedAgents.get(ids);

/*
 * Prospects kept here rather than in the agent database: the Demo's own (migration 0041), and a real client's with no
 * agent-database link (BrokerStaffer's own portal, 31 Oct) — only the ones it moved there. Every one is filtered and
 * sorted here as Market's search would (demo-market.ts). Null for a linked client: its campaign leads, read from the
 * agent database, with the moved ones merged in (prospectsPage).
 */
async function localProspects(ctx: MarketContext): Promise<{ unavailable: string } | { rows: AgentRow[] } | null> {
  if (isDemoPortal(ctx.portal.id)) {
    const ids = await demoProspectIds(mi(), DEMO_PORTAL_ID);
    if (ids === null) return { unavailable: PROSPECTS_MIGRATION };
    const lists = await portalLists(ctx.portal.id);
    return { rows: ids.length ? shownProspects(await agentsOf(ids), dncAddresses(lists.dnc, lists.dncEmails)) : [] };
  }
  if (ctx.orchClientId) return null;
  const lists = await portalLists(ctx.portal.id);
  const ids = lists.movedProspectsAll ?? [];
  return { rows: ids.length ? shownProspects(await agentsOf(ids), dncAddresses(lists.dnc, lists.dncEmails)) : [] };
}

/*
 * The portal's own lists, kept 20 seconds (26 Oct, speed): every page and
 * every filter change read all three — ~0.7 s, the slowest part of a request
 * once the market answers from memory. A Demo save drops them at once
 * (invalidatePortalLists, from the Demo's save route); a real portal's lists
 * change only on the live portal, and show here within 20 seconds. Past 20 s
 * the last answer is served while the new one is read (staleMs): a large
 * client's My Agents list (Keyes: 3,170, 1.7 s) never holds up a page.
 */
const portalLists = ttlCache(async (portalId: string) => {
  const [myAgents, dnc, pipeline, movedProspectsAll, dncEmails] = await Promise.all([
    loadAgentEntries(portalId),
    loadDncEntries(portalId),
    loadPipelineEntries(portalId),
    // The agents moved to Prospects from Market — the Demo's, and a real client's since 31 Oct (one table, 0041).
    // Unreadable, the page still opens: those agents just show without their Prospects tag.
    demoProspectIds(mi(), portalId).catch((err) => { console.error("[crm-preview] moved prospects", err instanceof Error ? err.message : err); return null; }),
    // Unreadable, Prospects still opens: an agent on the DNC List by one of these just lists there again, reading "DNC List".
    marketDncEmails(mi(), portalId).catch((err) => { console.error("[crm-preview] market dnc emails", err instanceof Error ? err.message : err); return [] as string[]; }),
  ]);
  return { myAgents, dnc, pipeline, movedProspectsAll, dncEmails };
}, { ttlMs: 20_000, staleMs: 10 * 60_000, key: (portalId) => portalId, shared: "crm-preview-portal-lists" });

/*
 * A real client's Prospects (31 Oct, the user: "we just need to move the agents to prospects view. we do not have to
 * add them in campaigns"): the agents in its campaigns, from the agent database, and the agents it moved there from
 * Market — listed only, never added to a campaign. These are the moved ones that match the page's filters, less any
 * already in its campaigns (counted once). A short list, so filtered and sorted here, as the Demo's are.
 */
async function movedProspects(ctx: MarketContext, q: MarketQuery | null): Promise<AgentRow[]> {
  const lists = await portalLists(ctx.portal.id);
  const ids = lists.movedProspectsAll ?? [];
  if (!ids.length) return [];
  // None the client put on its DNC List by address, one record per address (shownProspects, 11 Nov).
  const all = shownProspects(await agentsOf(ids), dncAddresses(lists.dnc, lists.dncEmails));
  const rows = q ? filterProspects(all, q) : all;
  if (!rows.length || !ctx.orchClientId) return rows;
  const inCampaigns = await inClientLists(ctx.orchClientId, rows.map((a) => a.id));
  return rows.filter((a) => !inCampaigns.has(a.id));
}

/** An agent-database search row in the shape the moved prospects are sorted with (its numbers may come as text). */
const asAgentRow = (r: Record<string, unknown>): AgentRow => ({ ...(r as unknown as AgentRow), id: String(r.id), sales_volume: num(r.sales_volume), units: num(r.units), avg_sale_price: num(r.avg_sale_price) });

/*
 * A real client's Prospects page: its campaign agents and the moved ones as one list (mergeProspects) — the campaigns'
 * first offset + per (all any page can need; a page reaches the 1,000th agent at most) and every moved one. With none
 * moved, the campaigns' page as before.
 */
async function prospectsPage(ctx: MarketContext, q: MarketQuery, filters: Record<string, unknown>, sort: { by: string; dir: "asc" | "desc" }, offset: number) {
  const moved = await movedProspects(ctx, q);
  if (!moved.length) return search(filters, q.per, offset, sort);
  const top = await search(filters, offset + q.per, 0, sort);
  const page = mergeProspects({ ...top, rows: top.rows.map(asAgentRow) }, moved, q, offset);
  return { ...page, rows: page.rows as unknown as Array<Record<string, unknown>> };
}

/** After a save changed a portal's lists: the next page reads them fresh. */
export function invalidatePortalLists(portalId: string): void {
  portalLists.invalidate(portalId);
  // …and its List orders (listOrdered): an agent just moved sorts with its new list at once.
  listOrders.forget(`${portalId}:`);
  // …and its DNC List view (dncOnly): an agent just added or taken off shows so at once.
  dncOnlyOrders.forget(`${portalId}:`);
}

/*
 * The List sort (Amy, 11 Nov: "if I could see all my DNC, … all my not on a list together … prospects first, the DNC,
 * and then not on a list"). An agent's list isn't in the agent database — it is worked out from the client's own
 * lists (listFor) — so every agent the filters match is read, by sales volume, and put in list order here
 * (byListOrder: sales volume kept inside each list). Prospects is the client's own list, read whole. Market is the
 * whole filtered market, so it is ordered only from a market held in memory (market-memory.ts), with the client's
 * whole campaign set held (heldClientSet). Anything else is `pending`, in words: the page shows sales volume
 * meanwhile and says so, never a list order that is only partly right.
 */
const LIST_SORT_MAX = 10_000;
/* `retry`: it will be ready shortly (the market or the client's campaign set is still loading), so the page asks again. */
type ListPending = { pending: string; retry: boolean };
type ListOrdered = { rows: Array<Record<string, unknown>>; total: number; salesVolume: number } | ListPending;
const GETTING_READY: ListPending = { pending: "Sorting by List is getting ready for this market — showing the largest sales volume first until it is (about a minute).", retry: true };

/*
 * Each List order is kept a minute (review, 13 Nov): reading a large Prospects list or a whole market for every page,
 * every Next, every "select all" and every export would load the agent database and the server again each click. One
 * per portal, filters and direction; the newest 24 kept (cache/bounded.ts — one per search would otherwise only grow).
 * A change to the client's lists from the portal (invalidatePortalLists) starts that portal's orders over at once.
 * "Not yet" and failures are never kept.
 */
const listOrders = boundedCache<ListOrdered>("crm-preview-list-order", { ttlMs: 60_000, max: 24, keep: (v) => !("pending" in v) });

/*
 * ONLY THE AGENTS ON THE CLIENT'S DNC LIST, with every Market filter (Setup › Your DNC List — the client: "a single DNC
 * list in the Setup Wizard with the same functionality as the Markets section, allowing clients to search, filter, and
 * select agents"). DNC is the first list an agent is on (listFor), so it needs no campaign set: the whole filtered
 * market is read from memory, as the List sort reads it, and kept to the agents on the DNC List. Kept a minute; a save
 * starts the portal's over (invalidatePortalLists).
 */
const dncOnlyOrders = boundedCache<ListOrdered>("crm-preview-dnc-only", { ttlMs: 60_000, max: 24, keep: (v) => !("pending" in v) });

function dncOnly(ctx: MarketContext, q: MarketQuery): Promise<ListOrdered> {
  const { page: _page, per: _per, ...asked } = q;
  return dncOnlyOrders.get(`${ctx.portal.id}:${JSON.stringify(asked)}`, () => readDncOnly(ctx, q));
}

async function readDncOnly(ctx: MarketContext, q: MarketQuery): Promise<ListOrdered> {
  if (!inMemory(ctx)) return { pending: "Your DNC List can't be filtered for this market here — its agents are marked on the Market page.", retry: false };
  const base = marketBase(ctx);
  const mem = inMemory(ctx) ? await marketFromMemory(ctx.mls.ids, base, search) : null;
  if (!mem) return { pending: "Your DNC List is getting ready for this market — about a minute. Try again shortly.", retry: true };
  const sort = q.sort === "list" ? dbSortOf({ sort: "volume", dir: "desc" }) : dbSortOf(q);
  const found = searchMarket(mem, marketFilters(base, q), sort, Number.MAX_SAFE_INTEGER, 0);
  const priced = q.price.min !== null || q.price.max !== null;
  if (!found && priced && !mem.priceReady && !mem.priceTried && !mem.priceUnused) return { pending: "Your DNC List is getting ready for this filter — try again in a few seconds.", retry: true };
  if (!found && priced && !mem.priceReady) void requestPriceProof(ctx.mls.ids, base, search);
  if (!found) return { pending: "This search can't be used on your DNC List — change the search, the place or the sort.", retry: false };
  const lists = await portalLists(ctx.portal.id);
  const sets = listSets(lists.myAgents, lists.dnc, lists.pipeline, new Set());
  const emailsOf = (r: Record<string, unknown>) => [str(r.preferred_email), str(r.enriched_email)].filter((e): e is string => !!e);
  const rows = (found.rows as unknown as Array<Record<string, unknown>>).filter((r) => listFor({ id: String(r.id), full_name: str(r.full_name), emails: emailsOf(r) }, sets) === "DNC List");
  const cents = rows.reduce((t, r) => t + Math.round((num(r.sales_volume) ?? 0) * 100), 0);
  return { rows, total: rows.length, salesVolume: cents / 100 };
}

function listOrdered(ctx: MarketContext, q: MarketQuery): Promise<ListOrdered> {
  const { page: _page, per: _per, ...asked } = q;
  return listOrders.get(`${ctx.portal.id}:${JSON.stringify(asked)}`, () => readListOrdered(ctx, q));
}

async function readListOrdered(ctx: MarketContext, q: MarketQuery): Promise<ListOrdered> {
  const volume = dbSortOf({ sort: "volume", dir: "desc" });
  const lists = await portalLists(ctx.portal.id);
  let rows: Array<Record<string, unknown>>;
  let prospects: Set<string>;
  const local = q.list === "prospects" ? await localProspects(ctx) : null;
  if (local && "unavailable" in local) return { pending: local.unavailable, retry: false };
  if (local) {
    rows = sortProspects(filterProspects(local.rows, q), q) as unknown as Array<Record<string, unknown>>;
    prospects = new Set(rows.map((r) => String(r.id)));
  } else if (q.list === "prospects") {
    const filters = marketFilters(prospectsBase(ctx), q);
    const [first, moved] = await Promise.all([search(filters, 500, 0, volume), movedProspects(ctx, q)]);
    if (first.total + moved.length > LIST_SORT_MAX) return { pending: `Sorting by List works on up to ${LIST_SORT_MAX.toLocaleString("en-US")} agents — narrow the filters to sort these by list.`, retry: false };
    const campaign = [...first.rows];
    for (let offset = campaign.length; offset < first.total; offset += 500) {
      const more = await search(filters, 500, offset, volume);
      if (!more.rows.length) break;
      campaign.push(...more.rows);
    }
    const seen = new Set(campaign.map((r) => String(r.id)));
    const extra = moved.filter((a) => !seen.has(a.id)) as unknown as Array<Record<string, unknown>>;
    // One list by sales volume, largest first, unknown last: the campaign agents as the database read them, the moved slotted in.
    const vol = (r: Record<string, unknown>) => num(r.sales_volume) ?? -Infinity;
    rows = [...campaign, ...extra].map((r, i) => ({ r, i })).sort((a, b) => vol(b.r) - vol(a.r) || a.i - b.i).map((x) => x.r);
    prospects = new Set(rows.map((r) => String(r.id)));
  } else {
    const base = marketBase(ctx);
    // A market of several titles (BrokerStaffer's own) is never held in memory: no List order there, ever.
    if (!inMemory(ctx)) return { pending: "Sorting by List isn't available for this market — showing the largest sales volume first.", retry: false };
    const mem = inMemory(ctx) ? await marketFromMemory(ctx.mls.ids, base, search) : null;
    if (!mem) return GETTING_READY;
    const found = searchMarket(mem, marketFilters(base, q), volume, Number.MAX_SAFE_INTEGER, 0);
    // An average sales price filter just after the market loaded: its prices are proven a few seconds later — ask again.
    const priced = q.price.min !== null || q.price.max !== null;
    if (!found && priced && !mem.priceReady && !mem.priceTried && !mem.priceUnused) return GETTING_READY;
    if (!found && priced && !mem.priceReady) void requestPriceProof(ctx.mls.ids, base, search);
    // A search the memory doesn't answer (some name searches and places): no List order for it, however long one waits.
    if (!found) return { pending: "This search can't be sorted by List — showing the largest sales volume first. Change the search, the place or the average sales price filters to sort by list.", retry: false };
    const campaign = isDemoPortal(ctx.portal.id) ? new Set<string>() : ctx.orchClientId ? heldClientSet(ctx.orchClientId) : new Set<string>();
    if (!campaign) return GETTING_READY;
    rows = found.rows as unknown as Array<Record<string, unknown>>;
    prospects = new Set([...campaign, ...(lists.movedProspectsAll ?? [])]);
  }
  const sets = listSets(lists.myAgents, lists.dnc, lists.pipeline, prospects);
  const emailsOf = (r: Record<string, unknown>) => [str(r.preferred_email), str(r.enriched_email)].filter((e): e is string => !!e);
  const ordered = byListOrder(rows, (r) => listFor({ id: String(r.id), full_name: str(r.full_name), emails: emailsOf(r) }, sets), q.dir);
  // In whole cents, as searchMarket sums them.
  const cents = ordered.reduce((t, r) => t + Math.round((num(r.sales_volume) ?? 0) * 100), 0);
  return { rows: ordered, total: ordered.length, salesVolume: cents / 100 };
}

export async function marketPage(ctx: MarketContext, q: MarketQuery) {
  const why = unavailable(ctx, q.list);
  if (why) return { unavailable: why };
  const demo = isDemoPortal(ctx.portal.id);
  let page: { rows: Array<Record<string, unknown>>; total: number; salesVolume: number };
  // Only the DNC List (Setup › Your DNC List): every agent on it that the filters match — or why it can't be shown yet.
  if (q.onList === "DNC List") {
    const only = await dncOnly(ctx, q);
    if ("pending" in only) return { unavailable: only.pending, ...(only.retry ? { unavailableRetry: true } : {}) };
  }
  // Sorting by List: ordered here when it can be; otherwise the largest sales volume first, and the page says why.
  const ordered = q.onList === "DNC List" ? await dncOnly(ctx, q) : q.sort === "list" ? await listOrdered(ctx, q) : null;
  const pending = ordered && "pending" in ordered ? ordered : null;
  if (pending) q = { ...q, sort: "volume", dir: "desc" };
  const local = q.list === "prospects" && (!ordered || pending) ? await localProspects(ctx) : null;
  if (local && "unavailable" in local) return local;
  if (ordered && !("pending" in ordered)) {
    const from = (q.page - 1) * q.per;
    page = { rows: ordered.rows.slice(from, from + q.per), total: ordered.total, salesVolume: ordered.salesVolume };
  } else if (local) {
    const shown = sortProspects(filterProspects(local.rows, q), q);
    const from = (q.page - 1) * q.per;
    page = { rows: shown.slice(from, from + q.per) as unknown as Array<Record<string, unknown>>, total: shown.length, salesVolume: shown.reduce((t, a) => t + (a.sales_volume ?? 0), 0) };
  } else {
    const base = q.list === "prospects" ? prospectsBase(ctx) : marketBase(ctx);
    const filters = marketFilters(base, q);
    const sort = dbSortOf(q);
    const offset = (q.page - 1) * q.per;
    /*
     * From memory when this market is loaded and proven (market-memory.ts) —
     * milliseconds instead of seconds; otherwise, and for anything the memory
     * does not reproduce exactly, the database as before.
     */
    const mem = q.list === "market" && inMemory(ctx) ? await marketFromMemory(ctx.mls.ids, base, search) : null;
    // A name sort before this market's name order is read: the database answers, and the order starts loading.
    if (mem && sort.by === "full_name" && !mem.namesReady) requestNameOrder(ctx.mls.ids, base, search);
    // A price filter or order before the market's prices are proven: the database answers; a proof the database
    // couldn't finish is tried again (when its wait is over).
    if (mem && !mem.priceReady && (sort.by === "avg_sale_price" || "avgSalePrice" in filters)) void requestPriceProof(ctx.mls.ids, base, search);
    const fast = mem ? searchMarket(mem, filters, sort, q.per, offset) : null;
    page = fast
      ? { rows: fast.rows as unknown as Array<Record<string, unknown>>, total: fast.total, salesVolume: fast.salesVolume }
      : q.list === "prospects" ? await prospectsPage(ctx, q, filters, sort, offset)
      : await search(filters, q.per, offset, sort);
  }
  const ids = page.rows.map((r) => String(r.id));
  const lists = portalLists(ctx.portal.id);
  // On Market, a Prospect is an agent moved there — and, for a real client, one in its campaigns.
  const movedHere = lists.then(({ movedProspectsAll }) => { const s = new Set(movedProspectsAll ?? []); return ids.filter((id) => s.has(id)); });
  const [prospects, { myAgents, dnc, pipeline }] = await Promise.all([
    q.list === "prospects" ? Promise.resolve(new Set(ids))
    : demo ? movedHere.then((m) => new Set(m))
    : Promise.all([inClientLists(ctx.orchClientId ?? "", ctx.orchClientId ? ids : []), movedHere]).then(([c, m]) => new Set([...c, ...m])),
    lists,
  ]);
  const sets = listSets(myAgents, dnc, pipeline, prospects);
  const rows: MarketRow[] = page.rows.map((r) => {
    const emails = [str(r.preferred_email), str(r.enriched_email)].filter((e): e is string => !!e);
    const list = listFor({ id: String(r.id), full_name: str(r.full_name), emails }, sets);
    return {
      id: String(r.id),
      name: str(r.full_name) ?? "Unnamed agent",
      title: str(r.title),
      brokerage: str(r.brand) ?? str(r.office_name),
      officeCity: str(r.office_city),
      mostTransactedCity: str(r.most_transacted_city),
      salesVolume: num(r.sales_volume),
      units: num(r.units),
      avgPrice: num(r.avg_sale_price),
      office: str(r.office_name),
      years: num(r.est_time_in_industry_months) !== null ? Math.floor((num(r.est_time_in_industry_months) as number) / 12) : null,
      // Only an address the client already has on its own list — never the agent database's (ownListEmail).
      ...(q.per === SETUP_PAGE_SIZE && OWN_LISTS.has(list) ? { email: ownListEmail(emails, sets) } : {}),
      list,
      pill: LIST_PILL[list],
    };
  });
  return { total: page.total, salesVolume: page.salesVolume, page: q.page, pageSize: q.per, rows, ...(pending ? { sortPending: pending.pending, sortRetry: pending.retry } : {}) };
}

export type FacetKind = "brand" | "office" | "city" | "county" | "state" | "zip" | "title";
type PlaceLevel = "city" | "county" | "state";
const isPlace = (k: FacetKind): k is PlaceLevel => k === "city" || k === "county" || k === "state";

/*
 * The Title filter's choices (29 Oct — BrokerStaffer's own portal only): each of the market's titles with its agents,
 * counted by the agent database, kept 30 minutes. Only a market with several titles has the filter.
 */
const titleCounts = ttlCache(async (mlsIds: readonly string[], titles: readonly string[]): Promise<Array<{ v: string; n: number }>> => {
  const out: Array<{ v: string; n: number }> = [];
  for (const t of titles) out.push({ v: t, n: (await search(marketScope(mlsIds, [t]), 1)).total });
  return out;
}, { ttlMs: 30 * 60_000, staleMs: 6 * 60 * 60_000, key: (mlsIds, titles) => `titles:${[...titles].join("+")}:${[...mlsIds].sort().join(",")}`, shared: "crm-preview-title-counts" });

/** A filter's choices: names and agent counts; for places also how many match the search and the agents they cover. */
export type FacetResult = { unavailable: string } | { options: Array<{ v: string; n: number }>; total?: number; agents?: number };

/*
 * The choices for a Location or Brokerage filter — FAST (24 Oct, the user:
 * "this is very slow"). Counted under the other filters, a list took the
 * agent database 4 s (brokerages) to 13.5 s (cities), and again for every
 * letter typed: with the market being salespeople only, its quick per-MLS
 * lists no longer apply. So each list is the whole MARKET's (or the client's
 * prospects'), worked out once and kept 30 minutes for everyone:
 *
 *   places      every city / county / state with its agents at the chosen
 *               locations (office, most transacted) — the Database app's
 *               Location view, one count per agent per place, which is the
 *               number the filter then gives (Atlanta, GA: 16,013 both ways).
 *               Searched here, in memory, as the person types.
 *   brokerages  the Database app's brand / office lists, kept per search.
 *
 * The page asks for the city list as it opens, so the first look is quick
 * too; and after 30 minutes a list is served as it was while it refreshes
 * behind (staleMs) — nobody waits on a list twice. warmMarkets keeps the
 * lists of the markets in use loaded before anyone opens them. The other filters don't narrow these lists (the counts are the
 * market's); a filter never narrowed its own list anyway. Names and counts
 * only: no agent leaves the server.
 */
const placeList = ttlCache(async (base: Record<string, unknown>, level: PlaceLevel, kinds: readonly string[]): Promise<Array<{ v: string; n: number }>> => {
  const out: Array<{ v: string; n: number }> = [];
  for (let page = 0; page < 10; page++) {
    const d = (await rpc("fn_filter_search", {
      p_mode: "location", p_source: "all", p_filters: { ...base, locGranularity: level, locKinds: [...kinds] },
      p_sort_by: "agents", p_sort_dir: "desc", p_limit: 5000, p_offset: page * 5000,
    })) as { data?: Array<{ location?: string; agents?: number }> } | null;
    const got = d?.data ?? [];
    for (const r of got) if (r.location) out.push({ v: r.location, n: Number(r.agents) || 0 });
    if (got.length < 5000) break;
  }
  return out;
}, { ttlMs: 30 * 60_000, staleMs: 6 * 60 * 60_000, key: (base, level, kinds) => `places:${JSON.stringify(base)}:${level}:${kinds.join("+")}`, shared: "crm-preview-place-lists", inflightTimeoutMs: 180_000 });

const orgList = ttlCache(async (base: Record<string, unknown>, kind: "brand" | "office", text: string): Promise<Array<{ v: string; n: number }>> => {
  const d = await rpc("fn_facet_options", { p_type: kind, p_q: text, p_field: null, p_source: "all", p_filters: base });
  return ((Array.isArray(d) ? d : []) as Array<{ v?: unknown; n?: unknown }>)
    .map((o) => ({ v: str(o.v) ?? "", n: num(o.n) ?? 0 }))
    .filter((o) => o.v)
    .slice(0, 50);
}, { ttlMs: 30 * 60_000, staleMs: 6 * 60 * 60_000, key: (base, kind, text) => `orgs:${JSON.stringify(base)}:${kind}:${text.toLowerCase()}`, shared: "crm-preview-org-lists", inflightTimeoutMs: 120_000 });

/** A place list searched by name: up to 100, with how many places match and the agents they cover. A zip code by its start. */
function searchPlaces(all: ReadonlyArray<{ v: string; n: number }>, text: string, fromStart = false) {
  const needle = text.trim().toLowerCase();
  const hits = needle ? all.filter((o) => (fromStart ? o.v.toLowerCase().startsWith(needle) : o.v.toLowerCase().includes(needle))) : all;
  return { options: hits.slice(0, 100), total: hits.length, agents: hits.reduce((t, o) => t + o.n, 0) };
}

export class ZipListUnproven extends Error {}

/*
 * The market's zip codes (5 Nov, a client: "can we add zip code filtering"), each with its agents at office, at most transacted
 * and at both — counted from the market's agents (market-memory loadMarketZips), since no agent database function lists them at
 * just those two. CHECKED BEFORE SHOWN: the biggest zips' counts must be exactly what the zip filter then finds, at each set of
 * locations; one difference and the list isn't shown (logged). Kept three hours (an agent's zip changes far less often than a
 * list is asked for), and served stale for a day while it reloads behind.
 */
const zipLists = ttlCache(async (mlsIds: readonly string[], titles: readonly string[]): Promise<Record<string, Array<{ v: string; n: number }>>> => {
  const agents = await loadMarketZips(mlsIds, titles);
  const base = marketScope(mlsIds, titles);
  const out: Record<string, Array<{ v: string; n: number }>> = {};
  for (const kinds of [["office"], ["transacted"], ["office", "transacted"]] as PlaceKind[][]) {
    const list = zipCounts(agents, kinds);
    for (const o of list.slice(0, kinds.length > 1 ? 3 : 1)) {
      const db = (await search({ ...base, location: { field: "zip", appliesTo: kinds, values: [{ f: "zip", v: o.v }], excludeValues: [], excludeField: "zip" } }, 1)).total;
      if (db !== o.n) throw new ZipListUnproven(`zip ${o.v} at ${kinds.join("+")}: ${o.n} counted, the filter finds ${db}`);
    }
    out[kinds.join(",")] = list;
  }
  return out;
}, { ttlMs: 3 * 60 * 60_000, staleMs: 24 * 60 * 60_000, key: (mlsIds, titles) => `zips:${[...titles].join("+")}:${[...mlsIds].sort().join(",")}`, shared: "crm-preview-zip-lists", inflightTimeoutMs: 300_000 });

export async function marketFacet(ctx: MarketContext, q: MarketQuery, kind: FacetKind, text: string): Promise<FacetResult> {
  const why = unavailable(ctx, q.list);
  if (why) return { unavailable: why };
  if (kind === "title") {
    if (q.list !== "market" || ctx.titles.length < 2) return { options: [] };
    const needle = text.trim().toLowerCase();
    return { options: (await titleCounts(ctx.mls.ids, ctx.titles)).filter((o) => o.v.toLowerCase().includes(needle)) };
  }
  const needle = text.trim().toLowerCase();
  // Zip codes are Market's alone: Prospects come from campaign lists the database can't count by zip.
  if (kind === "zip") {
    if (q.list !== "market") return { options: [] };
    try {
      const lists = await zipLists(ctx.mls.ids, ctx.titles);
      return searchPlaces(lists[PLACE_KINDS.filter((k) => q.kinds.includes(k)).join(",")] ?? [], text.replace(/\D/g, ""), true);
    } catch (e) {
      console.error(JSON.stringify({ at: "[crm-preview] zip list", portal: ctx.portal.id, error: e instanceof Error ? e.message.slice(0, 200) : "unknown" }));
      return { unavailable: "The zip codes couldn't be counted just now. Please try again in a few minutes." };
    }
  }
  // Prospects kept here (localProspects — a short list): the choices among all of them, as the market's are.
  const local = q.list === "prospects" ? await localProspects(ctx) : null;
  if (local && "unavailable" in local) return local;
  if (local) {
    const all = localChoices(local.rows, kind, q.kinds);
    if (isPlace(kind)) return searchPlaces(all, text);
    return { options: all.filter((o) => o.v.toLowerCase().includes(needle)).slice(0, 50) };
  }
  const base = q.list === "prospects" ? prospectsBase(ctx) : marketBase(ctx);
  // A real client's Prospects: the campaigns' choices and the moved agents' (all of them, as the campaigns' are), as one list.
  const moved = q.list === "prospects" ? localChoices(await movedProspects(ctx, null), kind, q.kinds) : [];
  if (isPlace(kind)) return searchPlaces(mergeChoices(await placeList(base, kind, q.kinds), moved), text);
  const orgs = await orgList(base, kind, text.replace(/[\u0000-\u001f%_]/g, " ").trim().slice(0, 60));
  return { options: moved.length ? mergeChoices(orgs, moved.filter((o) => o.v.toLowerCase().includes(needle))).slice(0, 50) : orgs };
}

/** A short list of agents' choices for a filter, counted here: largest first. A place is written as the agent database writes it ("Atlanta, GA"); an agent counts once a place. */
function localChoices(rows: readonly AgentRow[], kind: Exclude<FacetKind, "title" | "zip">, kinds: readonly PlaceKind[]): Array<{ v: string; n: number }> {
  const counts = new Map<string, number>();
  const placeName = (p: ReturnType<typeof placeOf>) => {
    const st = (p.state ?? "").trim().toUpperCase();
    const at = kind === "city" ? p.city : kind === "county" ? p.county : st || null;
    if (!at || !at.trim()) return null;
    return kind === "city" || kind === "county" ? `${at.trim()}${st ? `, ${st}` : ""}` : at.trim();
  };
  for (const a of rows) {
    const vals = kind === "brand" ? [a.brand] : kind === "office" ? [a.office_name] : kinds.map((k) => placeName(placeOf(a, k)));
    for (const v of new Set(vals.filter((x): x is string => !!x && !!x.trim()))) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([v, n]) => ({ v, n }));
}

/** Two choice lists as one — a name in both counts the agents of each. Largest first. */
function mergeChoices(a: ReadonlyArray<{ v: string; n: number }>, b: ReadonlyArray<{ v: string; n: number }>): Array<{ v: string; n: number }> {
  if (!b.length) return [...a];
  const m = new Map(a.map((o) => [o.v, o.n]));
  for (const o of b) m.set(o.v, (m.get(o.v) ?? 0) + o.n);
  return [...m].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([v, n]) => ({ v, n }));
}

/** The chips' choices for a market: its brokerages and counties, largest first. */
export const marketOptions = ttlCache(async (ctx: MarketContext): Promise<{ brokerages: string[]; counties: string[] }> => {
  if (unavailable(ctx, "market")) return { brokerages: [], counties: [] };
  const [brands, counties] = await Promise.all([
    rpc("fn_facet_options", { p_type: "brand", p_q: "", p_field: null, p_source: "all", p_filters: marketBase(ctx) }),
    rpc("fn_facet_options", { p_type: "location", p_q: "", p_field: "county", p_source: "all", p_filters: marketBase(ctx) }),
  ]);
  return {
    brokerages: ((Array.isArray(brands) ? brands : []) as Array<{ v: string }>).map((b) => b.v).slice(0, 40),
    counties: (((counties as { options?: Array<{ v: string }> } | null)?.options ?? []).map((c) => c.v)).slice(0, 40),
  };
}, { ttlMs: 30 * 60_000, staleMs: 6 * 60 * 60_000, key: (ctx) => `options:${titlesKey(ctx)}:${[...ctx.mls.ids].sort().join(",")}`, shared: "crm-preview-market-options", inflightTimeoutMs: 120_000 });

/*
 * Reports › All market. Every figure is an exact count of agents in the
 * market, from the Database app's own STABLE functions:
 *   - brokerages: its brand list (fn_facet_options), an exact count per brand
 *     (checked on 16 Oct: Keller Williams in C21's market 11,863 both ways). It
 *     lists the largest 50, so how many brokerages there are is not known;
 *   - office cities: its Location view (fn_filter_search, location mode, by
 *     office, city level) — every office city with its agents, and how many
 *     cities (C21: 1,450; Atlanta 15,114, the same as filtering by office city);
 *     the agents with no office city are "Unknown";
 *   - the sales and deals bands: one count each.
 */
export interface MarketReport {
  total: number;
  groups: ReportGroup[];
  /** Every brokerage the Database app lists for the market (its largest 50), for "See all". */
  allBrokerages: GroupRow[];
}

/* Every office city in the market with its agents (the Location view's rows), and how many cities there are. */
async function officeCities(base: Record<string, unknown>): Promise<{ rows: GroupRow[]; cities: number }> {
  const rows: GroupRow[] = [];
  let cities = 0;
  for (let page = 0; page < 10; page++) {
    const d = (await rpc("fn_filter_search", {
      p_mode: "location", p_source: "all", p_filters: { ...base, locGranularity: "city", locKinds: ["office"] },
      p_sort_by: "agents", p_sort_dir: "desc", p_limit: 5000, p_offset: page * 5000,
    })) as { data?: Array<{ location?: string; agents?: number }>; totalCount?: number } | null;
    const got = d?.data ?? [];
    cities = Number(d?.totalCount) || 0;
    for (const r of got) if (r.location) rows.push({ label: r.location, n: Number(r.agents) || 0 });
    if (got.length < 5000 || rows.length >= cities) break;
  }
  return { rows, cities };
}

/*
 * The report for a portal — "why not" worked out fresh, and only a REAL report
 * cached (21 Oct). The cache is keyed by the market's MLS ids; every portal
 * with no MLS shares the empty key, so a cached "why not" named the first
 * client's record and MLS codes to the next client's Reports page and chat.
 */
export async function marketReport(ctx: MarketContext): Promise<MarketReport | { unavailable: string }> {
  const why = unavailable(ctx, "market");
  if (why) return { unavailable: why };
  return cachedReport(ctx);
}

const cachedReport = ttlCache(async (ctx: MarketContext): Promise<MarketReport> => {
  const base = marketBase(ctx);
  const [all, brands, cities] = await Promise.all([
    search(base, 1),
    rpc("fn_facet_options", { p_type: "brand", p_q: "", p_field: null, p_source: "all", p_filters: base }),
    officeCities(base),
  ]);
  const brandRows = ((Array.isArray(brands) ? brands : []) as Array<{ v: string; n: number }>).map((b) => ({ label: b.v, n: Number(b.n) || 0 }));

  const jobs: Array<() => Promise<number>> = [
    ...SALES_BANDS.map((b) => () => search({ ...base, salesVolume: rangeFilter(b) }, 1).then((r) => r.total)),
    ...DEAL_BANDS.map((b) => () => search({ ...base, closedTransactions: rangeFilter(b) }, 1).then((r) => r.total)),
  ];
  const counts = await pooled(jobs, 4);
  const salesCounts = counts.slice(0, SALES_BANDS.length);
  const dealCounts = counts.slice(SALES_BANDS.length);

  const bands = (labels: ReadonlyArray<{ label: string }>, n: number[]): GroupRow[] => {
    const m = new Map(labels.map((b, i) => [b.label, n[i]]));
    const known = n.reduce((s, x) => s + x, 0);
    if (all.total > known) m.set("Unknown", all.total - known);
    return bandRows(m, labels);
  };
  // City names as the design shows them ("Atlanta"); "City, ST" only when the market crosses states
  // (C21's has Charlotte, NC; ChuckTown's Columbia is SC, and another market's could be MO).
  const largest = cities.rows.filter((r) => r.n > 0).slice(0, 50);
  const states = new Set(largest.map((r) => (/,\s*([A-Z]{2})$/.exec(r.label)?.[1] ?? "")));
  const oneState = states.size === 1 && !states.has("");
  const placed = cities.rows.reduce((s, r) => s + r.n, 0);
  const cityRows: GroupRow[] = [
    ...largest.map((r) => ({ label: oneState ? r.label.replace(/,\s*[A-Z]{2}$/, "") : r.label, n: r.n })),
    ...(all.total > placed ? [{ label: "Unknown", n: all.total - placed }] : []),
  ];
  return {
    total: all.total,
    groups: [
      // The list stops at 50, so "of N" is only said when it is all of them.
      { title: "Current brokerage", rows: brandRows.slice(0, 8), ...(brandRows.length < 50 ? { of: { shown: Math.min(8, brandRows.length), total: brandRows.length, noun: "brokerages" } } : {}) },
      { title: "Office city", rows: cityRows, of: { shown: Math.min(8, largest.length), total: cities.cities, noun: "cities" } },
      { title: "Sales volume, last 12 months", rows: bands(SALES_BANDS, salesCounts) },
      { title: "Deals closed, last 12 months", rows: bands(DEAL_BANDS, dealCounts) },
    ],
    allBrokerages: brandRows,
  };
  // Fresh for 30 minutes; after that the last report is shown at once while a new one is counted (28 Oct, the user: "this reports section is slow" — a cold count is 20–35 s).
}, { ttlMs: 30 * 60_000, staleMs: 24 * 60 * 60_000, key: (ctx) => `report:${titlesKey(ctx)}:${[...ctx.mls.ids].sort().join(",")}`, shared: "crm-preview-market-report", inflightTimeoutMs: 180_000 });

/**
 * Every agent matching a page's filters, for "Select all that match" → Move to
 * (Demo Portal, 23 Oct): their ids, at most `cap`; `total` says how many there
 * are, so a list longer than the cap is refused rather than cut short.
 */
export async function matchingIds(ctx: MarketContext, q: MarketQuery, cap: number): Promise<{ unavailable: string } | { ids: string[]; total: number }> {
  const why = unavailable(ctx, q.list);
  if (why) return { unavailable: why };
  // Only the DNC List (Setup › Your DNC List's "Select all" — to take them off): exactly the agents that view lists.
  if (q.onList === "DNC List") {
    const only = await dncOnly(ctx, q);
    if ("pending" in only) return { unavailable: only.pending };
    return only.total > cap ? { ids: [], total: only.total } : { ids: only.rows.map((r) => String(r.id)), total: only.total };
  }
  // Sorted by List: the same order as the page (listOrdered); when it can't be, by sales volume, as the page shows.
  if (q.sort === "list") {
    const ordered = await listOrdered(ctx, q);
    if (!("pending" in ordered)) return ordered.total > cap ? { ids: [], total: ordered.total } : { ids: ordered.rows.map((r) => String(r.id)), total: ordered.total };
    q = { ...q, sort: "volume", dir: "desc" };
  }
  const local = q.list === "prospects" ? await localProspects(ctx) : null;
  if (local && "unavailable" in local) return local;
  if (local) {
    const rows: AgentRow[] = filterProspects(local.rows, q);
    return { ids: rows.slice(0, cap).map((a) => a.id), total: rows.length };
  }
  const base = q.list === "prospects" ? prospectsBase(ctx) : marketBase(ctx);
  /*
   * Market from memory when this market is held and proven (market-memory.ts) — milliseconds, where the database pages
   * 500 at a time, ~5 s a page deep into a large market (2 Nov: 9,266 of Keyes' agents took 104 s — past a setup pick's
   * time). Anything the memory does not reproduce exactly (searchMarket → null), or a market not held yet, as before.
   */
  const mem = q.list === "market" && inMemory(ctx) ? await marketFromMemory(ctx.mls.ids, base, search) : null;
  const fast = mem ? searchMarket(mem, marketFilters(base, q), dbSortOf(q), cap, 0) : null;
  if (fast) return fast.total > cap ? { ids: [], total: fast.total } : { ids: fast.rows.map((r) => String(r.id)), total: fast.total };
  // A real client's Prospects: the moved ones that match too (movedProspects).
  const moved = q.list === "prospects" ? (await movedProspects(ctx, q)).map((a) => a.id) : [];
  const first = await search(marketFilters(base, q), Math.min(cap, 500), 0, dbSortOf(q));
  if (first.total + moved.length > cap) return { ids: [], total: first.total + moved.length };
  const ids = first.rows.map((r) => String(r.id));
  for (let offset = ids.length; offset < first.total; offset += 500) {
    const more = await search(marketFilters(base, q), 500, offset, dbSortOf(q));
    ids.push(...more.rows.map((r) => String(r.id)));
    if (!more.rows.length) break;
  }
  const all = [...new Set([...ids, ...moved])];
  return { ids: all, total: moved.length ? all.length : first.total };
}

/*
 * A market into memory (its load starts if none is running; one at a time across the server), then its Location and
 * Brokerage lists and its Reports, one after another — the agent database is shared. So Reports opens counted.
 */
async function readyMarket(ctx: MarketContext, base: Record<string, unknown>): Promise<void> {
  if (inMemory(ctx)) await marketFromMemory(ctx.mls.ids, base, search);
  for (const level of ["city", "county", "state"] as const) await placeList(base, level, PLACE_KINDS).catch(() => []);
  await zipLists(ctx.mls.ids, ctx.titles).catch(() => null);
  await orgList(base, "brand", "").catch(() => []);
  await cachedReport(ctx).catch(() => null);
}

/**
 * One portal's market made ready as its client opens the portal (28 Oct): the
 * Setup wizard's first step is the team, so by the market steps a minute later
 * their filters answer from memory — even when warmMarkets' three are taken
 * (several clients onboarding at once). Reads only; a cache hit once warm.
 */
export async function warmPortalMarket(portalId: string): Promise<void> {
  const ctx = await marketContext(portalId);
  if (!ctx || unavailable(ctx, "market")) return;
  await readyMarket(ctx, marketBase(ctx));
}

/*
 * KEPT WARM (27 Oct — the client: "if we're using this during onboarding,
 * clients need to be able to see the data instantly as new filters are being
 * applied"). The markets likely to be shown — the Demo, every client in
 * Onboarding, and the portals whose Market was opened in the last two days —
 * are loaded into memory, with their name order, their Location and
 * Brokerage lists and their Reports read before anyone opens them, so the first look is as
 * fast as the hundredth. At most
 * three (market-memory holds four; one stays free for any other). Called
 * every two minutes by instrumentation (Railway only); once warm it costs a
 * cache hit and, once a minute, the one-row freshness check. Reads only.
 */
export async function warmMarkets(now = new Date()): Promise<string[]> {
  const portals: string[] = [DEMO_PORTAL_ID];
  const { data: onboarding } = await osTable("os_clients").select("mi_client_id").eq("status", "onboarding");
  for (const r of (onboarding ?? []) as unknown as Array<{ mi_client_id: string | null }>) if (r.mi_client_id) portals.push(r.mi_client_id);
  const since = new Date(now.getTime() - 2 * 86_400_000).toISOString().slice(0, 10);
  const { data: used } = await mi().from("os_portal_usage").select("portal_id, requests").eq("kind", "market").gte("day", since);
  const byUse = new Map<string, number>();
  for (const r of (used ?? []) as Array<{ portal_id: string; requests: number }>) byUse.set(r.portal_id, (byUse.get(r.portal_id) ?? 0) + (Number(r.requests) || 0));
  portals.push(...[...byUse].sort((a, b) => b[1] - a[1]).map(([id]) => id));

  const warmed: string[] = [];
  const held: Array<{ ids: readonly string[]; base: Record<string, unknown> }> = [];
  const seen = new Set<string>();
  for (const portalId of portals) {
    if (warmed.length >= 3) break;
    const ctx = await marketContext(portalId).catch(() => null);
    if (!ctx || unavailable(ctx, "market")) continue;
    const key = `${titlesKey(ctx)}:${[...ctx.mls.ids].sort().join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const base = marketBase(ctx);
    await readyMarket(ctx, base);
    // The page's badges: the portal's own lists and, for a real client, its campaign set.
    await portalLists(ctx.portal.id).catch(() => null);
    if (ctx.orchClientId) heldClientSet(ctx.orchClientId);
    if (inMemory(ctx)) held.push({ ids: ctx.mls.ids, base });
    warmed.push(ctx.portal.name);
  }
  // Then their name orders — only once no market is loading (markets first), one at a time.
  for (const m of held) requestNameOrder(m.ids, m.base, search);
  return warmed;
}
