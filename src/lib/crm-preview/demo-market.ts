import "server-only";

import { z } from "zod";

import { readOnly } from "@/lib/tools/assistant/read-only";
import { getCorofySupabase } from "@/lib/tools/corofy/supabase";

import { newestFirst, parts, pooled, readAllPages } from "./bulk-read";
import type { Db, Res } from "./demo";
import { MAX_EXCEPT, personKey, type ListName, type MarketQuery, type PlaceKind } from "./market-model";

/*
 * Market's "Move to" on the Demo Portal (23 Oct — the client: Market's buttons
 * said "drawn only"). Ticked agents, or one agent from its List menu, go to
 * Prospects, My Agents or the DNC List, or come off every list — on the Demo
 * Portal only, with none of a live portal's side effects (nothing reaches a
 * campaign, Slack, a text or Follow Up Boss).
 *
 * An agent is on one list: the page shows the first of DNC, My Agents, its
 * pipeline, Prospects (market-model listFor). So a move takes the agent off
 * the lists it is leaving — by its addresses, or by its name where a list
 * entry has no address, as listFor matches — and onto the one it goes to.
 *
 * NO EMAIL FROM THE AGENT DATABASE IS COPIED onto a list (the user, 17 Oct: no
 * one may extract the agent data). My Agents and the DNC List show their
 * entries' emails and export them; an agent moved there from Market is saved
 * by name, brokerage and phone, and the page still places it by name. The
 * Demo's Prospects keep only the agent's id (migration 0041); a real client's
 * prospects are its campaign leads in the agent database.
 *
 * This file only READS (the agent database, the Demo's prospects) and checks
 * the request; the moves themselves are in demo.ts, the preview's one writer.
 */

export const MOVE_TARGETS = ["Prospects", "My Agents", "DNC List", "Not on a list"] as const satisfies readonly ListName[];
export type MoveTarget = (typeof MOVE_TARGETS)[number];
/** At most this many agents in one move — "Select all that match" past it asks for narrower filters. */
export const MAX_MOVE = 1000;

/** The agents a "Select all" found, less the ones unticked after it. */
export function withoutExcept(ids: readonly string[], except: readonly string[] | undefined): string[] {
  if (!except?.length) return [...ids];
  const out = new Set(except);
  return ids.filter((id) => !out.has(id));
}

const agentId = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
export const marketAction = z.discriminatedUnion("type", [
  // `setup`: the Setup wizard's "Who we email" — its picks go to Prospects with the setup's own limit (portal-save.ts).
  // `dncOnly` (with "Not on a list"): off the DNC List only — Setup › Your DNC List's Remove; My Agents and Prospects untouched.
  // `keepListed`: Market's and Prospects' own moves (3 Dec, Gabriel: "prevent agents already in My Agents, DNC, or the
  // Pipeline from having their status removed directly from the Market section"). Anyone on those lists stays exactly
  // where they are; they change only on My Agents, the DNC List or the Pipeline.
  z.object({ type: z.literal("market.move"), ids: z.array(agentId).min(1).max(MAX_MOVE), to: z.enum(MOVE_TARGETS), onlyUnlisted: z.boolean().optional(), keepListed: z.boolean().optional(), setup: z.boolean().optional(), dncOnly: z.boolean().optional() }),
  // Every agent matching the page's filters (the query string the page sends for its list) — less `except`, the agents
  // unticked after "Select all" (3 Dec, Gabriel: "keep the remaining agents selected and only deselect that agent").
  z.object({ type: z.literal("market.moveAll"), list: z.enum(["market", "prospects"]), query: z.string().max(4000), to: z.enum(MOVE_TARGETS), onlyUnlisted: z.boolean().optional(), keepListed: z.boolean().optional(), setup: z.boolean().optional(), dncOnly: z.boolean().optional(), except: z.array(agentId).max(MAX_EXCEPT).optional() }),
]);
export type MarketAction = z.infer<typeof marketAction>;

const agentDb = () => readOnly(getCorofySupabase());

/** The fields the Demo's Prospects page and a move need, from the agent database. Emails stay on the server. */
export interface AgentRow {
  id: string;
  full_name: string | null;
  preferred_email: string | null;
  enriched_email: string | null;
  preferred_phone: string | null;
  brand: string | null;
  office_name: string | null;
  title: string | null;
  office_city: string | null;
  office_county: string | null;
  home_city: string | null;
  home_county: string | null;
  most_transacted_city: string | null;
  most_transacted_county: string | null;
  office_zip: string | null;
  most_transacted_zip: string | null;
  office_state: string | null;
  home_state: string | null;
  transacted_state: string | null;
  sales_volume: number | null;
  units: number | null;
  /** Average sales price, the last 12 months — the agent's own, as these lists show sales volume and units (17 Nov). */
  avg_sale_price: number | null;
  est_time_in_industry_months: number | null;
  /** The enrichment's verdict on enriched_email ("ok", "verified", "not_found"…) — whether the campaign sync would use it. */
  enriched_email_status?: string | null;
  /* Each source's own address (source_ids->…->>email) — which the campaign sync may email instead of the preferred one. Only these four, never the whole record. */
  source_email_agent_provided?: string | null;
  source_email_courted?: string | null;
  source_email_zillow?: string | null;
  source_email_realtor?: string | null;
}
const AGENT_COLS = "id, full_name, preferred_email, enriched_email, enriched_email_status, source_email_agent_provided:source_ids->agent_provided->>email, source_email_courted:source_ids->courted->>email, source_email_zillow:source_ids->zillow->>email, source_email_realtor:source_ids->realtor->>email, preferred_phone, brand, office_name, title, office_city, office_county, home_city, home_county, most_transacted_city, most_transacted_county, office_zip, most_transacted_zip, office_state, home_state, transacted_state, sales_volume, units, avg_sale_price, est_time_in_industry_months";

/*
 * Agents by id, in parts the gateway's URL limit allows (~16 KB, about 400 ids; 250 leaves room for the columns),
 * eight parts at once (3 Dec: one after another, Keyes's 84,386 prospects took ~4 minutes — eight at once answer in
 * the time of one). In the parts' order.
 */
const BY_ID_PART = 250;
const BY_ID_AT_ONCE = 8;
export async function agentsByIds(ids: readonly string[]): Promise<AgentRow[]> {
  const got = await pooled(parts(ids, BY_ID_PART).map((part) => async () => {
    const { data, error } = await agentDb().from("agents").select(AGENT_COLS).in("id", part);
    if (error) throw new Error(`agents: ${error.message}`);
    return (data ?? []) as unknown as AgentRow[];
  }), BY_ID_AT_ONCE);
  return got.flat();
}

export const missingTable = (r: Res) => !!r.error && /os_demo_prospects|does not exist|schema cache|PGRST205/i.test(r.error.message);
export const PROSPECTS_MIGRATION = "The Demo Portal's Prospects need migration 0041_demo_prospects.sql run first.";

/*
 * A portal's prospects (agent ids) — the Demo's, or the ones a real client moved there — newest first; null before
 * migration 0041. Read in the table's own key order (portal_id, agent_id), six pages at once, then put newest first
 * here (3 Dec: ordered by added_at in the database, every page sorted the whole list again — 0.66 s a page, ~56 s
 * for Keyes's 84,386 — and the pages came one after another). The order is exactly the old query's (bulk-read.ts
 * newestFirst).
 */
export async function demoProspectIds(db: Db, portalId: string): Promise<string[] | null> {
  const rows = await readAllPages(async (from, to) => {
    const r: Res = await db.from("os_demo_prospects").select("agent_id, added_at").eq("portal_id", portalId).order("agent_id", { ascending: true }).range(from, to);
    if (missingTable(r)) return null;
    if (r.error) throw new Error(`os_demo_prospects: ${r.error.message}`);
    return (r.data ?? []) as Array<{ agent_id: string; added_at: string | null }>;
  });
  if (rows === null) return null;
  // A row added while the pages were read can shift a page and be met twice: each agent once.
  const seen = new Set<string>();
  return newestFirst(rows).map((x) => x.agent_id).filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
}

/** The addresses Market kept for the agents it moved onto a portal's DNC List (os_market_dnc_emails, migration 0044) — never on the list itself. */
export async function marketDncEmails(db: Db, portalId: string): Promise<string[]> {
  const out: string[] = [];
  for (let from = 0; ; from += 1000) {
    const r: Res = await db.from("os_market_dnc_emails").select("email").eq("client_id", portalId).order("entry_id", { ascending: true }).order("email", { ascending: true }).range(from, from + 999);
    if (r.error) throw new Error(`os_market_dnc_emails: ${r.error.message}`);
    const rows = (r.data ?? []) as Array<{ email: string }>;
    out.push(...rows.map((x) => x.email));
    if (rows.length < 1000) return out;
  }
}

export const lower = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();
export const emailsOf = (a: AgentRow) => [a.preferred_email, a.enriched_email].map(lower).filter(Boolean);

/* ------------------------------------------------- one agent, two records --- */

/*
 * The agent database holds some agents twice (11 Nov, Hetherington: 19,396 Realtracs agents are also filed under the
 * Georgia MLS, with no brokerage, city or sales — kept apart there because their phones differ). Two records are one
 * agent here when they share BOTH the preferred address and the name: a team inbox shared by several agents is several
 * people (11 Nov review), each its own lead in the campaign. On a portal's Prospects the page lists one record of an
 * agent, and a move off Prospects takes its other records along.
 */

/** How much of the agent a record holds: a brokerage or office, then a city, then any sales. */
const fullness = (a: AgentRow) => (a.brand || a.office_name ? 4 : 0) + (a.office_city || a.most_transacted_city ? 2 : 0) + ((a.sales_volume ?? 0) > 0 || (a.units ?? 0) > 0 ? 1 : 0);
/* Above zero when `a` is the record to show: the fuller, then the larger sales and units, then the lower id. */
const rank = (a: AgentRow, b: AgentRow) =>
  fullness(a) - fullness(b) || (a.sales_volume ?? 0) - (b.sales_volume ?? 0) || (a.units ?? 0) - (b.units ?? 0) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
/* The agent a record is: its preferred address and its name (market-model personKey). None without an address. */
const agentKey = (a: AgentRow) => (lower(a.preferred_email) ? `${lower(a.preferred_email)}|${personKey(a.full_name)}` : "");

/** One record for each agent — the one to show (rank); a record with no address is its own. In the order given. */
export function onePerAgent(rows: readonly AgentRow[]): AgentRow[] {
  const best = new Map<string, AgentRow>();
  for (const a of rows) {
    const key = agentKey(a);
    const cur = key ? best.get(key) : undefined;
    if (key && (!cur || rank(a, cur) > 0)) best.set(key, a);
  }
  return rows.filter((a) => !agentKey(a) || best.get(agentKey(a)) === a);
}

/** The other records among `rows` of these agents — the same preferred address and name; never one of `agents` itself. */
export function copiesOf(rows: readonly AgentRow[], agents: readonly AgentRow[]): AgentRow[] {
  const ids = new Set(agents.map((a) => a.id));
  const keys = new Set(agents.map(agentKey).filter(Boolean));
  return keys.size ? rows.filter((a) => !ids.has(a.id) && keys.has(agentKey(a))) : [];
}

export interface DncBlocks { emails: ReadonlySet<string>; domains: ReadonlySet<string> }

/** What a portal's DNC List blocks by address (shownProspects): its people's own addresses and the ones Market kept (marketDncEmails), its companies' domains. */
export function dncAddresses(dnc: ReadonlyArray<{ kind: string; email: string | null; domain: string | null }>, kept: readonly string[]): DncBlocks {
  return {
    emails: new Set([...dnc.filter((d) => d.kind === "agent").map((d) => lower(d.email)), ...kept.map(lower)].filter(Boolean)),
    domains: new Set(dnc.filter((d) => d.kind === "company").map((d) => lower(d.domain).replace(/^@/, "")).filter(Boolean)),
  };
}

/* The enrichment verdicts that mean an address passed a check: the campaign sync emails such an address first (prospect-sync lead-map databaseEmail). */
const VERIFIED = new Set(["ok", "verified"]);
/* The sources an agent's address is taken from, in the campaign sync's order (prospect-sync lead-map PRIORITY_ORDERS.courted). */
const SOURCE_ORDER = ["agent_provided", "courted", "zillow", "realtor"] as const;

/**
 * Every address the campaign sync could email this agent at (prospect-sync lead-map databaseEmail): a verified
 * enrichment; unless the enrichment's check failed (then never emailed), each source's own address and the preferred one.
 */
function sendable(a: AgentRow): string[] {
  const text = (v: unknown) => (typeof v === "string" ? lower(v) : "");
  const out = VERIFIED.has(a.enriched_email_status ?? "") ? [text(a.enriched_email)] : [];
  if (a.enriched_email_status !== "not_found") out.push(...SOURCE_ORDER.map((s) => text(a[`source_email_${s}`])), text(a.preferred_email));
  return out.filter(Boolean);
}

/**
 * The moved prospects a portal's Prospects page lists: one record of each agent (onePerAgent), and none the client put
 * on its DNC List — 11 Nov, Hetherington: moving an agent's blank copy to the DNC List left its full record on
 * Prospects, reading "DNC List". Left out only where nothing can reach the agent: its preferred address on the client's
 * DNC List (an entry's address or the one Market kept — five of Hetherington's under another surname) or at a DNC'd
 * company's domain, and EVERY address the campaign could use for it blocked the same way (11 Nov review). Anyone else
 * stays and reads as listFor says: a name alone, an agent reachable elsewhere.
 */
export function shownProspects(rows: readonly AgentRow[], dnc: DncBlocks): AgentRow[] {
  const blocked = (e: string) => dnc.emails.has(e) || dnc.domains.has(e.split("@")[1] ?? "");
  const unreachable = (a: AgentRow) => !!lower(a.preferred_email) && blocked(lower(a.preferred_email)) && sendable(a).every(blocked);
  return onePerAgent(rows.filter((a) => !unreachable(a)));
}

/* ------------------------------------------------- the Demo's Prospects page --- */

const inRange = (v: number | null, r: { min: number | null; max: number | null }) => (r.min === null || (v !== null && v >= r.min)) && (r.max === null || (v !== null && v <= r.max));
const years = (a: AgentRow) => (a.est_time_in_industry_months === null ? null : Math.floor(a.est_time_in_industry_months / 12));

/** An agent's place at its office or where it sold most, at each level. */
export function placeOf(a: AgentRow, kind: PlaceKind): { city: string | null; county: string | null; state: string | null; zip: string | null } {
  if (kind === "office") return { city: a.office_city, county: a.office_county, state: a.office_state, zip: a.office_zip ?? null };
  return { city: a.most_transacted_city, county: a.most_transacted_county, state: a.transacted_state, zip: a.most_transacted_zip ?? null };
}

/*
 * Whether a place's value names it, as the agent database matches
 * (fn_agent_where): "Atlanta, GA" is Atlanta in Georgia, "Atlanta" Atlanta
 * anywhere; a state by its two letters.
 */
function names(level: "city" | "county" | "state", value: string, p: ReturnType<typeof placeOf>): boolean {
  const v = value.trim();
  if (level === "state") return !!p.state && p.state.trim().toUpperCase() === v.toUpperCase();
  const at = level === "city" ? p.city : p.county;
  if (!at) return false;
  const m = /^(.*?),\s*([A-Za-z]{2})$/.exec(v);
  if (!m) return lower(at) === v.toLowerCase();
  return lower(at) === m[1].trim().toLowerCase() && (p.state ?? "").trim().toUpperCase() === m[2].toUpperCase();
}

type Places = { cities: string[]; counties: string[]; states: string[]; zips: string[] };
const anyPlace = (c: Places) => c.cities.length + c.counties.length + c.states.length + c.zips.length > 0;
/** At any of the chosen locations, the agent is in any of these places. */
const inPlaces = (a: AgentRow, c: Places, kinds: readonly PlaceKind[]) =>
  kinds.some((k) => {
    const p = placeOf(a, k);
    // A zip code as the database matches it: the stored value exactly.
    return c.cities.some((v) => names("city", v, p)) || c.counties.some((v) => names("county", v, p)) || c.states.some((v) => names("state", v, p))
      || (p.zip !== null && c.zips.includes(p.zip));
  });

/* A title's parts, as the agent database compares them (fn_title_tokens): "Salesperson, Team Leader" is both. */
const titleTokens = (t: string | null) => (t ?? "").split(",").map((x) => x.toLowerCase().replace(/[^a-z0-9]/g, "")).filter(Boolean);

/**
 * The Demo's prospects that match the page's filters, as Market's search
 * applies them: sales volume, units and years as ranges; any of the
 * brokerages, offices and titles; any of the cities, counties or states at the
 * chosen locations (office, most transacted) — and none of the left-out ones, where an agent with nothing on
 * record stays (fn_agent_where's rule) — and the search box: only names
 * containing the text, any case (27 Oct, as Market now does).
 */
export function filterProspects(rows: AgentRow[], q: MarketQuery): AgentRow[] {
  const set = (xs: string[]) => new Set(xs.map((x) => x.toLowerCase()));
  const tokens = (xs: string[]) => new Set(xs.flatMap((t) => titleTokens(t)));
  const [brands, offices, titles] = [set(q.brokerages), set(q.offices), tokens(q.titles)];
  const [noBrands, noOffices, noTitles] = [set(q.not.brokerages), set(q.not.offices), tokens(q.not.titles)];
  const needle = q.q.toLowerCase();
  return rows.filter((a) =>
    (!needle || (a.full_name ?? "").toLowerCase().includes(needle))
    && inRange(a.sales_volume, q.volume) && inRange(a.units, q.units) && inRange(a.avg_sale_price ?? null, q.price) && inRange(years(a), q.years)
    && (!brands.size || brands.has(lower(a.brand))) && (!offices.size || offices.has(lower(a.office_name)))
    && (!anyPlace(q) || inPlaces(a, q, q.kinds))
    && (!titles.size || titleTokens(a.title).some((t) => titles.has(t)))
    && !noBrands.has(lower(a.brand)) && !noOffices.has(lower(a.office_name))
    && !(anyPlace(q.not) && inPlaces(a, q.not, q.kinds))
    && !titleTokens(a.title).some((t) => noTitles.has(t)));
}

const SORT_FIELD: Record<Exclude<MarketQuery["sort"], "list">, (a: AgentRow) => string | number | null> = {
  name: (a) => a.full_name, brokerage: (a) => a.brand, officeCity: (a) => a.office_city, transactedCity: (a) => a.most_transacted_city,
  title: (a) => a.title, volume: (a) => a.sales_volume, units: (a) => a.units, price: (a) => a.avg_sale_price ?? null,
};

/** The page's order for agents sorted here: by the sort's field, blanks last either way. */
function prospectOrder(q: MarketQuery): (a: AgentRow, b: AgentRow) => number {
  // A List sort reads them by sales volume, largest first, and orders them by list after (market.ts listOrdered).
  const get = SORT_FIELD[q.sort === "list" ? "volume" : q.sort];
  const dir = q.sort === "list" ? -1 : q.dir === "asc" ? 1 : -1;
  return (a, b) => {
    const x = get(a), y = get(b);
    if (x === null || x === "") return y === null || y === "" ? 0 : 1;
    if (y === null || y === "") return -1;
    return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
  };
}

export function sortProspects(rows: AgentRow[], q: MarketQuery): AgentRow[] {
  return [...rows].sort(prospectOrder(q));
}

/**
 * One page of a real client's Prospects (31 Oct): its campaigns' agents — `top`, the first offset + per of them in the
 * database's order, which is all any page needs — and the agents it moved there from Market, each agent once. The
 * totals count both.
 *
 * The campaign agents keep the database's own order and the moved ones are slotted in between them — never all
 * re-sorted here: the database orders text its own way (a blank brokerage first, A to Z), and re-sorting a longer
 * stretch for each later page repeated agents on two pages and skipped others (review, 31 Oct). Merged this way,
 * every page is a slice of the same one list.
 */
export function mergeProspects(top: { rows: AgentRow[]; total: number; salesVolume: number }, moved: readonly AgentRow[], q: MarketQuery, offset: number): { rows: AgentRow[]; total: number; salesVolume: number } {
  const seen = new Set(top.rows.map((a) => a.id));
  const extra = sortProspects(moved.filter((a) => !seen.has(a.id)), q);
  const order = prospectOrder(q);
  const out: AgentRow[] = [];
  for (let i = 0, j = 0; out.length < offset + q.per && (i < top.rows.length || j < extra.length);) {
    out.push(j < extra.length && (i >= top.rows.length || order(extra[j], top.rows[i]) < 0) ? extra[j++] : top.rows[i++]);
  }
  return {
    rows: out.slice(offset, offset + q.per),
    total: top.total + extra.length,
    salesVolume: top.salesVolume + extra.reduce((t, a) => t + (a.sales_volume ?? 0), 0),
  };
}
