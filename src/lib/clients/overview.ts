import "server-only";

import { analyticsRead } from "@/lib/tools/analytics/in-process";
import { httpProbe } from "@/lib/http/probe";
import { baseUrlEnv, optionalEnv } from "@/lib/env";
import { lifecycleOf, listClientRows } from "@/lib/tools/client-health/publish";
import { ROSTER, matchRoster, type CanonicalClient } from "./roster";
import { indexById, indexByName, pickFor, keysForClient } from "./tool-index";
import { keyOf } from "./roster";
import { getMasterInboxSupabase } from "@/lib/tools/master-inbox/supabase";
import { newPortalPath } from "@/lib/tools/master-inbox/portals/public-url";
import { listOsClients, type OsClient } from "./os-clients";
import { osTable } from "./os-db";
import { latestStatusMoments, type StatusMoment } from "./status-history";
import { type ClientStatus } from "./client-status";
import { nextBillingDate } from "@/lib/tools/client-health/derive";
import type { BillingInterval } from "@/lib/tools/client-health/types";
import { listCoverage } from "./coverage-db";
import { alignWithStripe, stripeAnchor } from "./billing-align.ts";
import { stripeFactsByClient } from "./billing-align-load";
import { easternDay } from "@/lib/commissions/schedule";

/*
 * One row per client, gathered from every tool.
 *
 * The roster is the spine: the workspace lists the 36 clients the business
 * has, and shows what each tool knows about them. A tool missing a client is a
 * gap in that tool, not a disagreement about who the clients are — which is
 * the whole point of having a canonical list.
 *
 * Every read is over a tool's own API, and every one may fail alone: a tool
 * being down costs its column, never the page.
 */

const TIMEOUT = 15_000;

export interface ClientRow {
  client: CanonicalClient;
  /*
   * The stored client: its id, the status the business set, and whether it
   * exists in the Onboarding tool. Null only when `os_clients` could not be
   * read — the page then falls back to the code roster rather than going
   * blank, which is the same rule every other column follows.
   */
  os: {
    id: string | null;
    status: ClientStatus;
    /*
     * When this status was set (spec §12). Null when the history has no row —
     * `recorded: true` means it is 0012's seeded row, i.e. the status we
     * found rather than a change that happened on that date.
     */
    statusSince: StatusMoment | null;
    /** The §6 master-record fields the OS owns outright (migration 0015). */
    record: {
      accountManager: string | null;
      salesperson: string | null;
      sender: string | null;
      market: string | null;
      mls: string | null;
      area: string | null;
      /*
       * Stripe (migration 0016). §23 asks that opening ONE system tells you a
       * client's billing information; the interval and next date came from
       * Client Health, and this is the half that says the money is actually
       * attached to this client rather than guessed by name.
       */
      stripeCustomerId: string | null;
      stripeSubscriptionId: string | null;
    };
    /*
     * The markets this client covers (migration 0017), summarised.
     *
     * `record.market/mls/area` above are the single-value columns from 0015,
     * which could hold one market per client and are no longer written. Anything
     * counting market coverage must read THIS, or it reports 0 forever while the
     * Markets panel fills up.
     *
     * Null when os_client_markets could not be read — distinct from a summary of
     * zeros, because "we could not look" and "none are recorded" must not render
     * the same way on a coverage counter.
     */
    markets: { count: number; withMls: number; withArea: number } | null;
    /** Onboarding is read from the stored link, not by name-matching again. */
    inOnboarding: boolean;
    /*
     * The introduction details, so Edit opens prefilled and the roster can
     * show at a glance which clients an agent can be introduced to. All null
     * for a client nobody has filled them in for.
     */
    contact: {
      name: string | null; role: string | null; email: string | null; brokerage: string | null;
      extra: Array<{ name: string | null; role: string | null; email: string | null }>;
    };
  };
  /** Client Health — the billed roster. */
  /** The client's live portal, or null when it has none. */
  portalUrl: string | null;
  health: {
    present: boolean;
    plan: string | null;
    status: string | null;
    weeklyTarget: number | null;
    monthlyTarget: number | null;
    /** Client Health spells the column `time_zone`. */
    timezone: string | null;
    /*
     * §23 says we should open ONE system and know a client's billing
     * information. Client Health owns these columns, so they are read here and
     * shown rather than copied -- §5 is explicit that centralised does not mean
     * duplicated.
     */
    startDate: string | null;
    billingAnchorDate: string | null;
    billingInterval: string | null;
    /** Derived from the anchor and interval, not stored. Null when no anchor. */
    nextBillingDate: string | null;
  };
  /** Master Inbox — introductions all time. */
  inbox: { present: boolean; intros: number | null; lastIntro: string | null };
  /** Campaign Analytics — attribution. */
  analytics: { present: boolean; campaigns: number | null; sent: number | null };
}

export interface ToolState {
  label: string;
  /** Rows the tool has that are not on the roster and are not known exemptions. */
  unknown: string[];
  /** Rows deliberately not clients, e.g. the demo portal. */
  exempt: { name: string; reason: string }[];
  unavailable: string | null;
}

export interface ClientsOverview {
  rows: ClientRow[];
  tools: Record<"health" | "inbox" | "analytics", ToolState>;
  /*
   * Whether the canonical list came from the database or from the code roster.
   * Shown on screen: a page silently serving the fallback would hide the fact
   * that status edits are not being saved.
   */
  source: "os_clients" | "roster";
  sourceNote: string | null;
}

const rec = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

type MarketSummary = { count: number; withMls: number; withArea: number };

/**
 * Every client's market coverage, in one query.
 *
 * One read for the whole roster rather than one per row: the table holds a
 * handful of rows per client, so this is small, and fifty round trips to render
 * a counter would be the slowest thing on the page.
 */
async function marketSummaries(): Promise<Map<string, MarketSummary>> {
  // Markets / MLS / Area as the client data sheet has them (0022).
  const all = await listCoverage();
  if (!all) throw new Error("Markets, MLS and Area need migration 0022.");
  const out = new Map<string, MarketSummary>();
  for (const [id, c] of all) out.set(id, { count: c.markets ?? 0, withMls: c.mls.length, withArea: c.areas.length });
  return out;
}

export async function getClientsOverview(): Promise<ClientsOverview> {
  const [health, inbox, analytics, stored, portals, momentsResult, marketsResult, stripeResult] = await Promise.allSettled([
    readClientHealth(),
    readMasterInbox(),
    readAnalytics(),
    listOsClients(),
    readPortalTokens(),
    latestStatusMoments(),
    marketSummaries(),
    // Each client's Stripe subscriptions — billing dates follow the real charge (13 Oct).
    stripeFactsByClient(),
  ]);
  // Without Stripe every client keeps the dates on its record.
  const stripeFacts = stripeResult.status === "fulfilled" ? stripeResult.value : null;
  const today = easternDay(new Date());
  const portalByKey: Map<string, string> =
    portals.status === "fulfilled" ? portals.value : new Map();
  // Null, not an empty map, when unreadable — see ClientRow.os.markets.
  const marketsByClient: Map<string, MarketSummary> | null =
    marketsResult.status === "fulfilled" ? marketsResult.value : null;
  // A missing date costs a line of subtext, never the page.
  const moments: Map<string, StatusMoment> =
    momentsResult.status === "fulfilled" ? momentsResult.value : new Map();

  const h = settled(health, "Client Health");
  const i = settled(inbox, "Master Inbox");
  const a = settled(analytics, "Campaign Analytics");

  /*
   * The spine: the stored list when it has rows, the code roster otherwise.
   *
   * The fallback matters. Before `os_clients` is seeded — and if the database
   * is ever unreachable — the page must still list the business's clients
   * rather than show nothing, so the roster remains a working default. What it
   * cannot do is pretend: `source` says which one is in use, because status
   * edits only persist against the stored list.
   */
  const osRows: OsClient[] = stored.status === "fulfilled" ? stored.value : [];
  const useStored = osRows.length > 0;
  const sourceNote = stored.status === "rejected"
    ? (stored.reason instanceof Error ? stored.reason.message : "os_clients unavailable")
    : !useStored
      ? "os_clients is empty — showing the code roster until it is seeded"
      : null;

  const osByName = new Map(osRows.map((r) => [r.name, r]));
  const spine: CanonicalClient[] = useStored
    ? osRows.map((r) => ({ name: r.name, aliases: r.aliases }))
    : [...ROSTER];

  const rows: ClientRow[] = spine.map((client) => {
    /*
     * Try the client's own name, then each alias it declares. Aliases are how
     * "BHGRE Base Camp" finds a tool row spelled "BHGRE Basecamp", and for an
     * os_clients spine they come from the database rather than the source file.
     */
    const portalId = keysForClient(client)
      .map((k) => portalByKey.get(k))
      .find(Boolean);

    const os = osByName.get(client.name);

    /*
     * ID first, name second (see tool-index.ts). Additive: every client that
     * resolved by name still does, and one whose name has drifted in a tool
     * is now found through the link os_clients already recorded.
     */
    const hr = pickFor(client, h.byClient, h.byId, os?.links.clientHealth);
    const ir = pickFor(client, i.byClient, i.byId, os?.links.masterInbox);
    const ar = pickFor(client, a.byClient, a.byId, os?.links.analytics);

    return {
      client,
      os: {
        id: os?.id ?? null,
        status: os?.status ?? "active",
        statusSince: (os?.id && moments.get(os.id)) || null,
        // §6 master-record fields. Empty for a client with no stored row —
        // the roster fallback has no such data.
        record: os?.record ?? {
          accountManager: null, salesperson: null, sender: null,
          market: null, mls: null, area: null,
          stripeCustomerId: null, stripeSubscriptionId: null,
        },
        // A client with no rows yet is a real zero, not an unknown — so it gets
        // a zero summary. Only a failed READ yields null.
        markets: marketsByClient === null
          ? null
          : (os?.id && marketsByClient.get(os.id)) || { count: 0, withMls: 0, withArea: 0 },
        inOnboarding: Boolean(os?.links.onboarding),
        contact:
          os?.contact ?? {
            name: null, role: null, email: null, brokerage: null,
            extra: [
              { name: null, role: null, email: null },
              { name: null, role: null, email: null },
            ],
          },
      },
      // The NEW portal by id (24 Nov): never the old login-free token address.
      portalUrl: portalId ? newPortalPath(portalId) : null,
      health: {
        present: !!hr,
        plan: str(hr?.plan),
        // Client Health's own status column (migration 0019), which can say
        // "onboarding"; the booleans only as a fallback. Deriving from the
        // booleans showed "CH active" under every Onboarding client.
        status: hr ? lifecycleOf(hr) : null,
        weeklyTarget: num(hr?.weekly_target),
        monthlyTarget: num(hr?.monthly_target),
        timezone: str(hr?.time_zone),
        startDate: str(hr?.start_date),
        billingAnchorDate: str(hr?.billing_anchor_date),
        billingInterval: str(hr?.billing_interval),
        /*
         * Computed with Client Health's OWN helper rather than re-derived here.
         * Billing dates that disagree between two screens are exactly what §13
         * lists as a thing not to want, and the anchor-plus-interval maths has
         * four branches (14-day, 28-day, monthly, custom-N).
         */
        nextBillingDate: (() => {
          /*
           * Stripe's charge date where the cycle follows Stripe (13 Oct —
           * billing-align.ts), so this page, the client's record and Client
           * Health's Delivery give one date.
           */
          const onRecord = {
            billing_anchor_date: str(hr?.billing_anchor_date), start_date: str(hr?.start_date),
            billing_interval: (str(hr?.billing_interval) ?? "biweekly") as BillingInterval,
            billing_interval_days: num(hr?.billing_interval_days),
          };
          const followed = hr && os?.id && stripeFacts
            ? stripeAnchor(alignWithStripe(onRecord, stripeFacts.get(os.id) ?? [], today))
            : null;
          const anchor = followed ?? str(hr?.billing_anchor_date);
          if (!anchor) return null;
          const next = nextBillingDate(
            anchor,
            (str(hr?.billing_interval) ?? "biweekly") as BillingInterval,
            new Date(),
            num(hr?.billing_interval_days),
          );
          return next ? next.toISOString().slice(0, 10) : null;
        })(),
      },
      inbox: {
        present: !!ir,
        intros: num(ir?.count),
        lastIntro: str(ir?.last_assigned_at),
      },
      analytics: {
        present: !!ar,
        campaigns: num(ar?.campaignCount),
        sent: num(ar?.sent),
      },
    };
  });

  return {
    rows,
    tools: {
      health: { label: "Client Health", unknown: h.unknown, exempt: h.exempt, unavailable: h.unavailable },
      inbox: { label: "Master Inbox", unknown: i.unknown, exempt: i.exempt, unavailable: i.unavailable },
      analytics: { label: "Campaign Analytics", unknown: a.unknown, exempt: a.exempt, unavailable: a.unavailable },
    },
    source: useStored ? "os_clients" : "roster",
    sourceNote,
  };
}

interface ToolRead {
  byClient: Map<string, Record<string, unknown>>;
  /** The same rows keyed by the tool's own id — empty when rows carry none. */
  byId: Map<string, Record<string, unknown>>;
  unknown: string[];
  exempt: { name: string; reason: string }[];
  unavailable: string | null;
}

function settled(outcome: PromiseSettledResult<ToolRead>, label: string): ToolRead {
  if (outcome.status === "fulfilled") return outcome.value;
  return {
    byClient: new Map(),
    byId: new Map(),
    unknown: [],
    exempt: [],
    unavailable:
      outcome.reason instanceof Error ? outcome.reason.message : `${label} unavailable`,
  };
}

/*
 * Indexes a tool's rows by NORMALISED NAME, not by canonical roster identity.
 *
 * ---------------------------------------------------------------------------
 * WHY NOT resolve() HERE
 *
 * This used to call `resolve(name)` and key the map by the canonical client it
 * returned, which quietly meant: a tool row whose name is not in the ROSTER
 * array compiled into the build gets DROPPED.
 *
 * The page lists clients from `os_clients`, which is live, so the two lists can
 * disagree — and they disagree for precisely the clients that matter most. A
 * client onboarded through the OS is created correctly in all three tools, and
 * then shows "missing" in all three columns, because the roster in the source
 * file has never heard of it. The first client onboarded this way (OpsLabs) had
 * a valid Analytics id, a valid Client Health row with a plan and a weekly
 * target, and a valid Master Inbox row with a live portal — and the screen
 * reported it as set up nowhere.
 *
 * Keying by name means the lookup works for whatever spine is in use, and the
 * roster goes back to being what it is good at: telling the Consistency screen
 * which names nobody recognises.
 */
function index(rows: Record<string, unknown>[], nameField: string): ToolRead {
  const byClient = indexByName(rows, nameField);
  const match = matchRoster(rows.flatMap((r) => (str(r[nameField]) ? [str(r[nameField])!] : [])));
  // Indexed by id as well, so a client whose NAME has drifted in a tool is
  // still found through the link os_clients recorded. Empty for a tool whose
  // rows carry no id, which simply means the name stays the only route.
  return { byClient, byId: indexById(rows), unknown: match.unknown, exempt: match.exempt, unavailable: null };
}

/*
 * Client Health is read from its database, not over HTTP. `listClientRows`
 * returns exactly what the tool's GET /api/clients returned — every column of
 * every client — so `index` sees the same rows it always did. The tool is
 * being switched off; a read that went through it would go with it.
 */
async function readClientHealth(): Promise<ToolRead> {
  return index(await listClientRows(), "name");
}

/*
 * The live portal per client (its Master Inbox row id), read straight from the Master Inbox table. The token stays on
 * the server: the link is the new portal's address (24 Nov), not the old login-free one.
 *
 * The roster already reads Master Inbox through /api/clients/intro-stats, but
 * that endpoint returns reply counts and no token, and the token is the only
 * thing a portal link needs. Read directly rather than adding a second HTTP
 * hop — this workspace already reads and writes that table for the delete and
 * for the portal feature flags.
 *
 * Failure is not fatal: a roster without portal links is still a roster, so
 * this resolves to an empty map rather than taking the page down.
 */
async function readPortalTokens(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    const db = getMasterInboxSupabase();
    const { data } = await db
      .from("clients")
      .select("id, name, portal_token, portal_enabled")
      .not("portal_token", "is", null);
    for (const row of data ?? []) {
      const r = row as { id?: string; name?: string; portal_token?: string; portal_enabled?: boolean };
      if (!r.id || !r.name || !r.portal_token || r.portal_enabled === false) continue;
      const k = keyOf(r.name);
      if (!out.has(k)) out.set(k, r.id);
    }
  } catch {
    // Reported by its absence — the column simply shows a dash.
  }
  return out;
}

async function readMasterInbox(): Promise<ToolRead> {
  const token = optionalEnv("MASTER_INBOX_ADMIN_TOKEN");
  if (!token) throw new Error("MASTER_INBOX_ADMIN_TOKEN not set");
  const res = await httpProbe(`${baseUrlEnv("MASTER_INBOX_URL")}/api/clients/intro-stats`, {
    timeoutMs: TIMEOUT,
    headers: { "x-admin-token": token },
  });
  if (res.status === 307 || res.status === 302) throw new Error("token rejected");
  if (!res.ok) throw new Error(`returned ${res.status ?? "no response"}`);
  const stats = rec(res.json)?.stats;
  if (!Array.isArray(stats)) throw new Error("unexpected shape");
  return index(stats as Record<string, unknown>[], "client_name");
}

async function readAnalytics(): Promise<ToolRead> {
  // In-process — the standalone Analytics app is being switched off.
  const res = await analyticsRead("/api/clients");
  if (!res.ok) throw new Error(`returned ${res.status ?? "no response"}`);
  const body = res.json;
  const rows = Array.isArray(body) ? body : rec(body)?.clients ?? rec(body)?.rows;
  if (!Array.isArray(rows)) throw new Error("unexpected shape");
  return index(rows as Record<string, unknown>[], "name");
}
