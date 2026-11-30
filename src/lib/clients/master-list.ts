import "server-only";

import { analyticsRead } from "@/lib/tools/analytics/in-process";
import { billingSnapshot, dayNumber, dayToDate, scheduleFor } from "@/lib/tools/client-health/billing";
import { nextBillingDate } from "@/lib/tools/client-health/derive";
import { leadSnapshot, type PerLead } from "@/lib/tools/client-health/per-lead";
import { perLeadByHealthId } from "@/lib/tools/client-health/per-lead-load";
import { alignWithStripe, stripeAnchor, type BillingAlignment } from "./billing-align.ts";
import { stripeFactsByClient } from "./billing-align-load";
import { easternDay } from "@/lib/commissions/schedule";
import { listClientRows } from "@/lib/tools/client-health/publish";
import { getSupabase as getHealthSupabase } from "@/lib/tools/client-health/supabase";
import type { BillingInterval } from "@/lib/tools/client-health/types";
import { loadDatabaseClients } from "@/lib/tools/database/clients";
import { ttlCache } from "@/lib/tools/master-inbox/cache/ttl";
import { loadCombinedIntroSummaryByClient } from "@/lib/tools/master-inbox/portals/intro-leads";
import { getMasterInboxSupabase } from "@/lib/tools/master-inbox/supabase";
import { getOnboardingPipeline } from "@/lib/tools/onboarding/pipeline";

import type { ClientStatus } from "./client-status";
import { portalPeopleByMiId } from "./master-lookup";
import { listOsClients, type OsClient } from "./os-clients";
import { osTable } from "./os-db";
import { type MiPortalRow } from "./people";
import { clientPortalLinks, linkedRows, ownPortalRows, type PortalSourceRow } from "./portal-links.ts";
import { keyOf } from "./roster";
import { EMPTY_COVERAGE, type Coverage } from "./coverage";
import { listCoverage } from "./coverage-db";
import { listClientDates, type ClientDates } from "./client-dates";
import { listClientProfiles, type ClientProfile } from "./client-profile";
import type { StripeSummary } from "./stripe-summary";

/*
 * THE MASTER CLIENT LIST — every §6 field for every client, in one read.
 *
 * The client's document, §23: "We should be able to open one system and know
 * exactly who our clients are, their current status, their plan, their
 * lifecycle dates, their billing information, their assigned team, their
 * agents, their account manager, their campaigns, their relevant operational
 * information." This is that read.
 *
 * Nothing is copied. Each value is read from the system that owns it (see
 * field-registry.ts for the owner of every field) and joined to the master
 * record by the tool link stored on `os_clients`, falling back to the name and
 * aliases for the handful of rows whose link is not yet stored.
 *
 * Every source is read independently: one tool being down blanks its own
 * columns and is named in `unavailable`, it never takes the list down. A blank
 * is `null` — "we could not look" — never a zero.
 */


export interface MasterCampaign {
  id: string;
  platform: "Instantly" | "EmailBison";
  name: string;
  /** running / paused / finished, or the platform's own word. */
  status: string | null;
  /** Leads the campaign is sized for (Client Health's campaign_size). */
  leads: number | null;
}

export interface MasterClient {
  /* Client Information */
  id: string;
  name: string;
  aliases: string[];
  status: ClientStatus;
  statusSince: string | null;
  plan: string | null;
  startDate: string | null;
  onboardingDate: string | null;
  dateAdded: string | null;
  /** §6 Market / MLS / Area, as the client data sheet has them (0022). Null when unreadable. */
  markets: Coverage | null;
  timezone: string | null;
  team: number | null;
  agents: number | null;
  dnc: number | null;
  sender: string | null;
  salesperson: string | null;
  accountManager: string | null;
  /* Billing Information */
  firstBillingDate: string | null;
  billingAnchorDate: string | null;
  billingInterval: string | null;
  billingIntervalDays: number | null;
  nextBillingDate: string | null;
  /*
   * How the cycle on record compares with Stripe's real charges (13 Oct —
   * billing-align.ts). When it is "follow", `nextBillingDate` and
   * `firstBillingDate` are already on Stripe's days; `billingAnchorDate` stays
   * what is stored, so the record still shows what was typed.
   */
  billingAlignment: BillingAlignment;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  /* Campaign Information */
  campaigns: MasterCampaign[] | null;
  campaignAliases: string[];
  campaignLocation: string | null;
  assignedLeads: number | null;
  /* Performance / Target Information */
  weeklyTarget: number | null;
  monthlyTarget: number | null;
  /** Introductions in the client's portal(s) — the number the portal shows (portals/intro-counts.ts). */
  introductions: number | null;
  /** Introductions made that never reached the client's portal — shown beside `introductions`, not in it (made before 0078 while the conversation had no client). */
  introsNotInPortal?: number | null;
  /** Candidates the client added to their portal themselves — in the portal's "N candidates", not introductions. */
  introsClientOwn?: number | null;
  lastIntroAt: string | null;
  replies: number | null;
  bounces: number | null;
  sequencers: number | null;
  // (Leads in review / exported, and the Onboarding stage and step progress,
  // were carried here until 13 Oct — removed with the Onboarding status fields.)
  /* §12 lifecycle */
  /** The LAST pause: the later of one entered by hand (0032) and the status history's latest. */
  pauseDate: string | null;
  /** Every known pause, as YYYY-MM-DD, oldest first: the history's and an entered one (Performance's Paused). */
  pauseDates: string[];
  churnDate: string | null;
  reactivationDate: string | null;
  /** Who introductions are addressed to, and the brokerage named (os_clients). */
  contact: OsClient["contact"];
  /** The client has its own pasted introduction (os_clients.intro_override, 0026). */
  introCustom: boolean;
  /* Profile (0027, Eddy 1 Oct). signupDate is what was ENTERED; the screen falls back to Stripe's day. */
  signupDate: string | null;
  website: string | null;
  zillowUrl: string | null;
  pocName: string | null;
  pocEmail: string | null;
  /**
   * Total spend, MRR and Stripe's customer-created day. Never filled by the
   * server list — the Clients screen reads /api/workspace/clients/stripe-summary
   * after the list and adds it: undefined while loading, null when not on Stripe.
   */
  stripe?: StripeSummary | null;
  /**
   * Its Database saved views (saved-views-match.ts, 6 Oct). Like `stripe`, read
   * by the Clients screen after the list: undefined while loading, null when
   * the Database could not be read.
   */
  savedViews?: import("./saved-views-match").ClientView[] | null;
  /* What each tool adds for its own view (§8). */
  health: {
    present: boolean;
    /** The 28-day period: delivered / target. */
    period: { delivered: number; target: number } | null;
    /** The billing cycle: delivered / required, and carry owed. */
    cycle: { delivered: number; required: number; carryIn: number } | null;
    pace: "risk" | "ok" | "done" | "pending" | null;
    /** Billed per lead (12 Nov, per-lead.ts): period and pace are its leads against its lead cap, as Client Health shows. */
    perLead?: boolean;
  };
  /** `url` is the first open portal; `links` is every portal the client has (a client can run several markets). */
  portal: { count: number; url: string | null; enabled: boolean | null; links: { id: string; name: string; url: string; enabled: boolean; main: boolean }[] };
  analytics: { present: boolean; campaigns: number | null; sent: number | null };
  database: { present: boolean };
}

export interface MasterClientList {
  clients: MasterClient[];
  /** Sources that could not be read this time, by name. */
  unavailable: string[];
  loadedAt: string;
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter((x): x is string => !!x) : []);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Finds a tool row for a client: stored link first, then name and aliases. */
function matcher<T>(rows: T[], idOf: (r: T) => string | null, nameOf: (r: T) => string | null) {
  const byId = new Map<string, T>();
  const byName = new Map<string, T>();
  for (const r of rows) {
    const id = idOf(r);
    if (id) byId.set(id, r);
    const n = nameOf(r);
    if (n && !byName.has(keyOf(n))) byName.set(keyOf(n), r);
  }
  return (c: OsClient, linked: string | null): T | undefined => {
    if (linked && byId.has(linked)) return byId.get(linked);
    for (const n of [c.name, ...c.aliases]) {
      const hit = byName.get(keyOf(n));
      if (hit) return hit;
    }
    return undefined;
  };
}

/**
 * The first billing date: the first cycle date on or after the start date.
 * Derived, never stored — the schedule is the one Client Health bills on
 * (billing.ts), so this and "Next billing date" cannot disagree.
 */
export function firstBillingDate(c: {
  start_date: string | null; billing_anchor_date: string | null;
  /** Stripe's charge date, when the cycle follows Stripe (billing-align.ts). */
  stripe_anchor?: string | null;
  billing_interval: BillingInterval; billing_interval_days: number | null;
}): string | null {
  const s = scheduleFor({ ...c, monthly_target: 0, intro_dates: [] });
  const startISO = c.start_date ?? c.billing_anchor_date;
  if (!s || !startISO) return null;
  const startDay = dayNumber(startISO);
  if (!Number.isFinite(startDay)) return null;
  return iso(dayToDate(s.billingDay(s.cycleIndexOf(startDay) + 1)));
}

export interface StatusChange { from: string | null; to: string; at: string }

/**
 * §12's pause, churn and reactivation dates from the status history — the
 * LATEST of each. The seeded rows (0012: `from_status` null) record the status
 * we found, not a change on that day, so they are not counted as one.
 */
export function lifecycleDates(changes: StatusChange[]): {
  pauseDate: string | null; churnDate: string | null; reactivationDate: string | null; onboardingDate: string | null;
} {
  let pauseDate: string | null = null, churnDate: string | null = null;
  let reactivationDate: string | null = null, onboardingDate: string | null = null;
  const later = (a: string | null, b: string) => (!a || b > a ? b : a);
  const earlier = (a: string | null, b: string) => (!a || b < a ? b : a);
  for (const ch of changes) {
    if (ch.from === null) continue;
    if (ch.to === "paused") pauseDate = later(pauseDate, ch.at);
    if (ch.to === "churned") churnDate = later(churnDate, ch.at);
    if (ch.to === "active" && (ch.from === "paused" || ch.from === "churned")) reactivationDate = later(reactivationDate, ch.at);
    if (ch.to === "onboarding") onboardingDate = earlier(onboardingDate, ch.at);
  }
  return { pauseDate, churnDate, reactivationDate, onboardingDate };
}

/**
 * Every day a client is known to have been paused: each change to Paused in
 * the status history (seeded rows excluded, as above) plus a pause entered by
 * hand on the record (0032 — for one before the history began on 13 Sep).
 */
export function pauseDays(changes: StatusChange[], entered: string | null | undefined): string[] {
  const days = new Set<string>();
  for (const ch of changes) if (ch.from !== null && ch.to === "paused") days.add(ch.at.slice(0, 10));
  if (entered) days.add(entered.slice(0, 10));
  return [...days].sort();
}

/** The later of two dates by DAY; ties keep the history's timestamp, which has the time. */
export function laterDay(entered: string | null | undefined, recorded: string | null): string | null {
  if (!entered) return recorded;
  if (!recorded) return entered;
  return entered.slice(0, 10) > recorded.slice(0, 10) ? entered : recorded;
}

export async function readHistory(): Promise<Map<string, StatusChange[]>> {
  const out = new Map<string, StatusChange[]>();
  /*
   * Paged, oldest first, by (changed_at, id): the server answers at most 1,000 rows a request whatever `.limit` asks,
   * and oldest-first those it dropped were the NEWEST changes — statusSince and the pause, churn and reactivation
   * dates would have gone stale once the history passed 1,000 rows.
   */
  for (let from = 0; ; from += 1000) {
    const { data, error } = await osTable("os_client_status_history")
      .select("id, os_client_id, from_status, to_status, changed_at")
      .order("changed_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as { os_client_id: string; from_status: string | null; to_status: string; changed_at: string }[];
    for (const r of rows) {
      const list = out.get(r.os_client_id) ?? [];
      list.push({ from: r.from_status, to: r.to_status, at: r.changed_at });
      out.set(r.os_client_id, list);
    }
    if (rows.length < 1000) break;
  }
  return out;
}

/** Markets / MLS / Area for every client (0022). Throws before the migration, so the list says "unreadable". */
async function readMarkets(): Promise<Map<string, Coverage>> {
  const all = await listCoverage();
  if (!all) throw new Error("Markets, MLS and Area need migration 0022.");
  return all;
}

async function readPortals(): Promise<(MiPortalRow & { portal_token: string | null })[]> {
  const { data, error } = await getMasterInboxSupabase().from("clients").select("id, name, slug, portal_enabled, portal_token");
  if (error) throw new Error(error.message);
  return (data ?? []) as (MiPortalRow & { portal_token: string | null })[];
}

/** Client Health's campaign cache — names, statuses and sizes, without the 26 weeks of metrics. */
async function readHealthCampaigns(): Promise<Map<string, { name: string; status: string | null; size: number | null }>> {
  const sb = getHealthSupabase();
  const out = new Map<string, { name: string; status: string | null; size: number | null }>();
  for (const table of ["instantly_campaigns", "bison_campaigns"] as const) {
    for (let from = 0; ; from += 1000) {
      // Ordered by id: pages without a unique order can skip or repeat rows (client-health/read-all.ts).
      const { data, error } = await sb.from(table).select("id, name, status, campaign_size").order("id").range(from, from + 999);
      if (error) throw new Error(`${table}: ${error.message}`);
      for (const r of (data ?? []) as Row[]) {
        out.set(String(r.id), { name: str(r.name) ?? String(r.id), status: str(r.status), size: num(r.campaign_size) });
      }
      if (!data || data.length < 1000) break;
    }
  }
  return out;
}

async function readAnalytics(): Promise<Row[]> {
  const res = await analyticsRead("/api/clients");
  if (!res.ok) throw new Error(`returned ${res.status ?? "no response"}`);
  const body = res.json as unknown;
  const rows = Array.isArray(body) ? body : (body as { clients?: unknown })?.clients;
  if (!Array.isArray(rows)) throw new Error("unexpected shape");
  return rows as Row[];
}

/* Clients with their own introduction. Empty before migration 0026. */
async function readIntroCustom(): Promise<Set<string>> {
  const { data, error } = await osTable("os_clients").select("id").not("intro_override", "is", null).neq("intro_override", "");
  if (error) return new Set();
  return new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
}

async function load(): Promise<MasterClientList> {
  const names = [
    "Master record", "Status history", "Markets", "Client Health", "Client Health campaigns",
    "Master Inbox portals", "Team, agents and DNC", "Introductions", "Database", "Onboarding", "Analytics",
    "Onboarding and churn dates",
  ] as const;
  const settled = await Promise.allSettled([
    listOsClients(), readHistory(), readMarkets(), listClientRows(), readHealthCampaigns(),
    readPortals(), portalPeopleByMiId(), loadCombinedIntroSummaryByClient(), loadDatabaseClients(),
    getOnboardingPipeline(), readAnalytics(),
    listClientDates().then((m) => { if (!m) throw new Error("migration 0023"); return m; }),
    readIntroCustom(),
    listClientProfiles(),
    // Each client's Stripe subscriptions, so billing dates follow the real charge (13 Oct).
    stripeFactsByClient(),
    // The clients billed per lead, measured by their leads as Client Health measures them (12 Nov).
    perLeadByHealthId(),
  ]);
  const unavailable: string[] = [];
  const get = <T,>(i: number): T | null => {
    const r = settled[i];
    if (r.status === "fulfilled") return r.value as T;
    unavailable.push(names[i]);
    return null;
  };
  const os = get<OsClient[]>(0);
  if (!os) throw new Error("The master client record could not be read.");
  const history = get<Map<string, StatusChange[]>>(1);
  const markets = get<Map<string, Coverage>>(2);
  const dates = get<Map<string, ClientDates>>(11);
  const healthRows = get<Row[]>(3);
  const healthCampaigns = get<Map<string, { name: string; status: string | null; size: number | null }>>(4);
  const portals = get<(MiPortalRow & { portal_token: string | null })[]>(5);
  const people = get<Map<string, { team: number; agents: number; dnc: number }>>(6);
  const intros = get<Map<string, { count: number; lastAt: string | null; notInPortal?: number; candidates?: number }>>(7);
  const db = get<Awaited<ReturnType<typeof loadDatabaseClients>>>(8);
  const pipeline = get<Awaited<ReturnType<typeof getOnboardingPipeline>>>(9);
  const analytics = get<Row[]>(10);
  // Never reported as unavailable: before 0026 nobody has a custom intro.
  const introCustom = settled[12].status === "fulfilled" ? (settled[12].value as Set<string>) : new Set<string>();
  // Null before 0027 runs: the fields read as empty, never "unavailable".
  const profiles = settled[13].status === "fulfilled" ? (settled[13].value as Map<string, ClientProfile> | null) : null;
  // Never reported as unavailable: without Stripe every client keeps the dates on its record.
  const stripeFacts = settled[14].status === "fulfilled" ? (settled[14].value as Awaited<ReturnType<typeof stripeFactsByClient>>) : null;
  // Unreadable: those clients fall back to their introductions, and the record names what it couldn't read.
  const perLeadById = settled[15].status === "fulfilled" ? (settled[15].value as Map<string, PerLead>) : null;
  if (!perLeadById) unavailable.push("Pay per lead");

  const pickHealth = matcher(healthRows ?? [], (r) => str(r.id), (r) => str(r.name));
  const pickDb = matcher(db?.clients ?? [], (r) => r.id, (r) => r.name);
  const pickOnb = matcher((pipeline as unknown as { clients?: Row[] } | null)?.clients ?? [], (r) => str(r.id), (r) => str(r.name));
  const pickAn = matcher(analytics ?? [], (r) => str(r.id), (r) => str(r.name));
  const now = new Date();
  const today = easternDay(now);

  // Master Inbox rows each client is linked to: a row linked to one client is never another's portal button.
  const linked = linkedRows(os.map((c) => ({ id: c.id, miClientId: c.links.masterInbox })));
  const linkedElsewhere = (id: string): ReadonlySet<string> => new Set([...linked].filter(([, owner]) => owner !== id).map(([row]) => row));

  const clients: MasterClient[] = os.map((c) => {
    const h = pickHealth(c, c.links.clientHealth);
    const d = pickDb(c, c.links.onboarding);
    const o = pickOnb(c, c.links.onboarding);
    const a = pickAn(c, c.links.analytics);
    const changes = history?.get(c.id) ?? [];
    const life = lifecycleDates(changes);

    // Master Inbox: every portal the client has, summed (a client can run two markets) — its linked row first, then by
    // name, never another client's linked row (portal-links.ts ownPortalRows).
    const elsewhere = linkedElsewhere(c.id);
    const mine = portals ? ownPortalRows({ name: c.name, aliases: c.aliases, miClientId: c.links.masterInbox }, portals, elsewhere) : [];
    const sum = (k: "team" | "agents" | "dnc") =>
      people && portals ? mine.reduce((n, p) => n + (people.get(p.id)?.[k] ?? 0), 0) : null;
    const introList = mine.map((p) => intros?.get(p.id)).filter(Boolean) as { count: number; lastAt: string | null; notInPortal?: number; candidates?: number }[];
    // The Portal buttons: the NEW portal, for the client's own portals (portal-links.ts, 24 Nov). No token leaves the server.
    const own = clientPortalLinks({ id: c.id, name: c.name, aliases: c.aliases, miClientId: c.links.masterInbox }, (portals ?? []) as PortalSourceRow[], elsewhere);

    // Client Health
    const interval = (str(h?.billing_interval) ?? "biweekly") as BillingInterval;
    const onRecord = h ? {
      start_date: str(h.start_date), billing_anchor_date: str(h.billing_anchor_date),
      billing_interval: interval, billing_interval_days: num(h.billing_interval_days),
    } : null;
    /*
     * The cycle follows Stripe's charge date where the two are the same
     * cadence on different days (billing-align.ts). The same rule Client
     * Health's own loader applies, so its Delivery page and this record give
     * one date.
     */
    const billingAlignment: BillingAlignment = onRecord && stripeFacts
      ? alignWithStripe(onRecord, stripeFacts.get(c.id) ?? [], today)
      : { kind: "none" };
    const billingIn = onRecord ? {
      ...onRecord, stripe_anchor: stripeAnchor(billingAlignment),
      monthly_target: num(h!.monthly_target) ?? 0, intro_dates: strs(h!.intro_dates),
    } : null;
    // Billed per lead: its leads against its lead cap, and its Billing tab's schedule, as Client Health shows (per-lead.ts).
    const perLead = h ? perLeadById?.get(str(h.id) ?? "") ?? null : null;
    const snap = perLead
      ? leadSnapshot({ monthly_target: num(h!.monthly_target) ?? 0, per_lead: perLead }, now)
      : billingIn ? billingSnapshot(billingIn, now) : null;
    const anchor = billingIn ? billingIn.stripe_anchor ?? billingIn.billing_anchor_date ?? billingIn.start_date : null;
    const next = perLead ? snap?.cycle.end ?? null
      : billingIn && anchor ? nextBillingDate(anchor, interval, now, billingIn.billing_interval_days) : null;

    const campaignIds = h ? [...strs(h.instantly_campaign_ids).map((id) => ["Instantly", id] as const), ...strs(h.bison_campaign_ids).map((id) => ["EmailBison", id] as const)] : [];
    const campaigns: MasterCampaign[] | null = h
      ? campaignIds.map(([platform, id]) => {
          const cc = healthCampaigns?.get(id);
          return { id, platform, name: cc?.name ?? id, status: cc?.status ?? null, leads: cc?.size ?? null };
        })
      : d ? d.campaigns.map((x) => ({ id: String(x.id), platform: x.provider, name: x.name, status: x.status ?? null, leads: null }))
      : null;

    const onb = o as (Row & { progress?: { done: number; total: number; pct: number } }) | undefined;

    return {
      id: c.id,
      name: c.name,
      aliases: c.aliases,
      status: c.status,
      statusSince: changes.length ? changes[changes.length - 1].at : null,
      plan: str(h?.plan),
      startDate: str(h?.start_date),
      // Entered on the record (0023) wins; else the history; else Onboarding's call date.
      onboardingDate: dates?.get(c.id)?.onboardingDate ?? life.onboardingDate ?? str(onb?.onboardingDate),
      dateAdded: c.createdAt ?? null,
      markets: markets ? markets.get(c.id) ?? EMPTY_COVERAGE : null,
      timezone: str(h?.time_zone),
      team: sum("team"),
      agents: sum("agents"),
      dnc: sum("dnc"),
      sender: c.record.sender,
      salesperson: c.record.salesperson,
      accountManager: c.record.accountManager,

      firstBillingDate: billingIn ? firstBillingDate(billingIn) : null,
      billingAnchorDate: billingIn?.billing_anchor_date ?? null,
      billingAlignment,
      billingInterval: h ? interval : null,
      billingIntervalDays: billingIn?.billing_interval_days ?? null,
      nextBillingDate: next ? iso(next) : null,
      stripeCustomerId: c.record.stripeCustomerId,
      stripeSubscriptionId: c.record.stripeSubscriptionId,

      campaigns,
      campaignAliases: c.aliases,
      campaignLocation: d?.location ?? str(onb?.mls) ?? str(onb?.location),
      assignedLeads: d ? d.leads : null,

      weeklyTarget: num(h?.weekly_target),
      monthlyTarget: num(h?.monthly_target),
      introductions: introList.length ? introList.reduce((n, x) => n + x.count, 0) : intros && portals ? 0 : null,
      introsNotInPortal: introList.some((x) => x.notInPortal !== undefined) ? introList.reduce((n, x) => n + (x.notInPortal ?? 0), 0) : null,
      introsClientOwn: introList.some((x) => x.candidates !== undefined) ? introList.reduce((n, x) => n + Math.max(0, (x.candidates ?? 0) - x.count), 0) : null,
      lastIntroAt: introList.map((x) => x.lastAt).filter((x): x is string => !!x).sort().pop() ?? null,
      replies: d?.replied ?? null,
      bounces: d?.bounced ?? null,
      sequencers: d?.inSequencers ?? null,

      pauseDate: laterDay(dates?.get(c.id)?.pauseDate, life.pauseDate),
      pauseDates: pauseDays(changes, dates?.get(c.id)?.pauseDate),
      churnDate: dates?.get(c.id)?.churnDate ?? life.churnDate,
      reactivationDate: life.reactivationDate,

      contact: c.contact,
      introCustom: introCustom.has(c.id),
      signupDate: profiles?.get(c.id)?.signupDate ?? null,
      website: profiles?.get(c.id)?.website ?? null,
      zillowUrl: profiles?.get(c.id)?.zillowUrl ?? null,
      pocName: profiles?.get(c.id)?.pocName ?? null,
      pocEmail: profiles?.get(c.id)?.pocEmail ?? null,
      health: {
        present: !!h,
        period: snap && snap.period.target > 0 ? { delivered: snap.period.delivered, target: snap.period.target } : null,
        cycle: snap && snap.cycle.target > 0 ? { delivered: snap.cycle.delivered, required: snap.cycle.required, carryIn: snap.cycle.carryIn } : null,
        pace: snap && snap.period.target > 0 ? snap.status : null,
        ...(perLead ? { perLead: true } : {}),
      },
      portal: {
        count: mine.length,
        url: own.url,
        enabled: mine.length ? mine.some((p) => p.portal_enabled !== false) : null,
        links: own.links,
      },
      analytics: {
        present: !!a,
        campaigns: num(a?.campaignCount),
        sent: num(a?.sent),
      },
      database: { present: !!d },
    };
  });

  return { clients, unavailable, loadedAt: now.toISOString() };
}

/*
 * Cached for a minute and served stale for five while it refreshes: the read
 * spans six databases, and the numbers it shows move on a sync cadence, not by
 * the second. Edits invalidate it (see the clients edit route).
 */
export const getMasterClientList = ttlCache(load, {
  ttlMs: 60_000, staleMs: 300_000, key: () => "master-client-list", shared: "master-client-list",
  // A cold load is ~15 s (instrumentation.ts). Under the 12 s default the watchdog dropped every slow load's answer —
  // and the stale copy with it — so Clients, Commissions and the assistant waited for a full reload each time.
  inflightTimeoutMs: 60_000,
});
