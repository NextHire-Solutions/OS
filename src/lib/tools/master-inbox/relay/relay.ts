import "server-only";

import { osTable, type OsTable } from "@/lib/clients/os-db";
import { capsHoldLive } from "@/lib/clients/usage-billing/caps-model";
import type { OverCap, RelayCapHook } from "@/lib/clients/usage-billing/caps";
import { perLeadIdsFrom, PER_LEAD_TABLE } from "@/lib/clients/usage-billing/per-lead-ids";

import { introClientFromRow, INTRO_ROW_COLUMNS, INTRO_SUBJECT_COLUMN, routeIntro } from "../inbox/intro-macro.ts";
import { introSenderEmail, introSenderFor, introSignOffName, type IntroSender } from "../inbox/intro-sender.ts";
import { createIntroTransport, type IntroTransport } from "./intro-transport.ts";
import {
  deliveryOf,
  INTRO_LIVE_SEND_ENV,
  introLeadFields,
  introLiveSendAllowed,
  introRecipientsColumn,
  planIntroduction,
  storedDelivery,
  type Delivery,
  type IntroEmail,
} from "./introduction.ts";
import { enterPipeline } from "./portal-entry.ts";
import { introduceDecision, type IntroduceFn } from "./handoff-introduction.ts";
import { escapeLike, sameName } from "../portals/stop-person-plan.ts";
import { getMasterInboxSupabase, workspaceId } from "../supabase";

import { fromAddress, LIVE_ONLY_ENV, liveOnlyDomains, liveSendAllowed, messageStream, postmarkToken, sweepSwitchedOff, withinLiveFence, type Env } from "./gate.ts";
import { addressHeader, agentDisplayName, buildRelayEmail, cleanDisplayName, messageIdFromPayload, NO_NAME, providerSaysAutomatic, replyText, type RelayEmail } from "./message.ts";
import { bounceKind, createPostmarkTransport, fetchBounces, sendTest, type PostmarkBounce, type Transport } from "./postmark.ts";
import { asTest, parseTestRecipients, sampleEmail, takeTestSend, TEST_DAILY_CAP, TEST_RECIPIENTS, testAddressRefusal, type TestAddressContext } from "./test-send.ts";
import { campaignKey, portalsOfClient, resolveBrokerage, type OsClientRef, type ResolvedBy, type World } from "./resolve.ts";
import {
  agentEmailOf,
  CAP_STATUSES,
  dncHit,
  hasIntroductionLabel,
  HOLD_MAX_AGE_MS,
  isActiveStatus,
  isExcludedBrokerage,
  isFromAgent,
  isStaleReply,
  isTriggerLabel,
  looksAutomatic,
  looksLikeOptOut,
  normEmail,
  pickAgentReply,
  planRecipients,
  replyToOf,
  stopLabel,
  type DncEntry,
  type LeadFacts,
  type MessageFacts,
  type Recipient,
} from "./rules.ts";
import {
  brokerageFromJson,
  brokerageLive,
  brokerageToJson,
  deliveryMode,
  effectiveCap,
  effectiveMode,
  globalFromRow,
  globalToRow,
  parseBrokeragePatch,
  parseGlobalPatch,
  pipelineEntryFrom,
  RelaySettingsError,
  type BrokerageRelaySettings,
  type GlobalRelaySettings,
  type PipelineEntry,
} from "./settings.ts";
import { recordView, type RelayRecordView, type RelayStatus } from "./wording.ts";

/*
 * Interested replies → the brokerage (plan "Interested replies, straight to
 * the brokerage", approved Oct 2026). The rules are in rules.ts / resolve.ts /
 * message.ts; this file loads, decides in order, records, and — only when
 * every lock is open — hands the message to Postmark.
 *
 * ---------------------------------------------------------------------------
 * WHY A SWEEP, LIKE THE SLACK ALERT
 *
 * Interested is applied in three places across two codebases: by the AI in
 * the standalone inbox (where the EmailBison webhooks land), and by a person
 * in either app. label_assignments is the one table all of them write, so the
 * OS reads it once a minute (instrumentation.ts) and needs no change in either
 * app — exactly as interested-alerts.ts does. "Meetings Booked" counts too.
 *
 * ---------------------------------------------------------------------------
 * WHAT IT WRITES — AND WHAT IT NEVER WRITES
 *
 * Only the OS's own new tables, through osTable(): os_brokerage_relays (every
 * hand-off considered, with the message), os_brokerage_relay_agents (the
 * once-per-agent claims), os_relay_campaigns (the team's answers) and
 * os_notifications (a bounce). Master Inbox's tables — threads, labels,
 * client_pipeline_entries, the portals — are only READ: no label is applied,
 * but for a reply held over a client's lead cap, which moves to Keep Warm
 * (usage-billing/caps.ts), and back to Interested when a person sends it.
 * One exception, on the new model only (os_clients.pipeline_entry =
 * 'interested', 4 Nov, Eddy): once a hand-off has really gone, its agent gets
 * a portal entry and, if the client connected it, a Follow Up Boss push
 * (portal-entry.ts). For everyone else, as ever: nothing. Whether a hand-off
 * should count as an introduction is RECORDED on it for the team to review.
 *
 * ---------------------------------------------------------------------------
 * ONCE, ENFORCED BY THE DATABASE
 *
 *   per conversation   os_brokerage_relays.dedupe_key 'handoff:<thread>' is
 *                      UNIQUE: one sweep claims it, every other finds it taken.
 *   per agent+brokerage os_brokerage_relay_agents' primary key: the first
 *                      delivery (or, in practice, would-be delivery) claims
 *                      it; any later conversation of the same agent with the
 *                      same brokerage is skipped "already_delivered".
 */

type Row = Record<string, unknown>;
type Mi = ReturnType<typeof getMasterInboxSupabase>;
type Os = (table: OsTable) => ReturnType<typeof osTable>;

/** Rows per page when a list is read in full. */
const PAGE = 1000;
/** New hand-offs decided per sweep; the rest wait (unclaimed) for the next minute. ~60 a MONTH is normal. */
const MAX_NEW_PER_SWEEP = 100;
/** How far back each sweep looks: enough to cover a restart or a deploy. */
export const SWEEP_WINDOW_MS = 30 * 60 * 1000;
/** Later replies are relayed for this long after the hand-off (when that is switched on). */
const FOLLOW_UP_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
/** Held reasons the sweep re-checks by itself. The others wait for the team. */
const RECHECK_REASONS = ["hourly_cap", "hourly_cap_click", "no_recipients", "read_error", "no_portal", "evaluating"];
/** Held reasons a team answer for the campaign can clear. */
const CAMPAIGN_REASONS = ["unknown_campaign", "ambiguous_campaign", "no_roster_record", "campaign_conflict"];
/** A held hand-off is checked again at most this often (and an interrupted "evaluating" one after this long). */
const RECHECK_EVERY_MS = 5 * 60 * 1000;
/** How long after the label an introduction from Nicole may still go by itself (a hand-off: HOLD_MAX_AGE_MS). */
export const INTRO_MAX_AGE_MS = 48 * 60 * 60 * 1000;
/** Held hand-offs re-checked per sweep, least recently checked first, so none is starved. */
const RECHECK_PER_SWEEP = 25;
const BOUNCE_POLL_MS = 10 * 60 * 1000;
/** A brokerage's DNC list longer than this is not trusted to have been read in full: held. */
const DNC_MAX_ROWS = 50_000;
/** Held conversations an admin's campaign answer re-checks in the request itself; the rest go to the sweep. */
const ASSIGN_INLINE = 50;

/** Split a list for `in (…)` filters, which travel in the URL. */
function chunks<T>(list: T[], size = 50): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

type PageResult = { data: unknown; error: { message: string } | null; count?: number | null };

/*
 * Every row of a query, page by page — a capped first page is never taken for
 * the whole list. The first page asks for the exact total, so a server whose
 * page limit is smaller than ours is still read to the end; more than `max`
 * rows is an error, never a silent cut. `make(from, to, first)` builds the
 * query for one page (ordered by something stable).
 */
async function readAll(make: (from: number, to: number, first: boolean) => PromiseLike<PageResult>, label: string, max: number): Promise<Row[]> {
  const out: Row[] = [];
  let total: number | null = null;
  for (let from = 0; ; ) {
    const { data, error, count } = await make(from, from + PAGE - 1, from === 0);
    if (error) throw new Error(`${label}: ${error.message}`);
    const rows = (data ?? []) as Row[];
    if (from === 0 && typeof count === "number") total = count;
    out.push(...rows);
    from += rows.length;
    if (total !== null ? out.length >= total : rows.length < PAGE) return out;
    if (!rows.length) throw new Error(`${label}: ${out.length} of ${total} rows read — the rest did not come`);
    if (out.length >= max) throw new Error(`${label}: more than ${max} rows — not read in full`);
  }
}

export interface RelayDeps {
  mi?: Mi;
  os?: Os;
  ws?: string;
  transport?: Transport;
  env?: Env;
  bounces?: (since: Date) => Promise<{ ok: true; bounces: PostmarkBounce[] } | { ok: false; error: string }>;
  /** For tests of the test send (sendRelayTest): Postmark's fetch. */
  testFetch?: typeof fetch;
  /** Follow Up Boss, for a new portal entry. It does nothing for a client that hasn't connected it. */
  pushFub?: (portalId: string, entryId: string) => Promise<unknown>;
  /** The conversation labelled Introduction, with all that label does (tests pass a fake; handoff-introduction.ts). */
  introduce?: IntroduceFn;
  /** Whether the Interested Slack alert has had its turn on this conversation (tests pass a fake). */
  alertSettled?: (threadId: string) => Promise<boolean>;
  /** Tests: holding replies past the lead caps. Otherwise caps.ts, and only when OS_LEAD_CAPS_HOLD=1. */
  caps?: RelayCapHook | null;
  /** The introduction from Nicole, sent through the composer's send path (intro-transport.ts); tests pass a fake. */
  introTransport?: IntroTransport;
  /** Nicole's mailbox on a platform (intro-sender.ts); tests pass a fake. */
  introSender?: (platform: string | null) => Promise<IntroSender>;
}

interface ClientRecord extends OsClientRef {
  status: string | null;
  row: Row;
  relay: BrokerageRelaySettings;
  pipelineEntry: PipelineEntry;
  blocked: boolean;
}

interface Ctx {
  mi: Mi;
  os: Os;
  ws: string;
  transport: Transport;
  introTransport: IntroTransport;
  introSender: (platform: string | null) => Promise<IntroSender>;
  env: Env;
  global: GlobalRelaySettings;
  world: World;
  records: Map<string, ClientRecord>;
  now: Date;
  pushFub: (portalId: string, entryId: string) => Promise<unknown>;
  introduce: IntroduceFn;
  alertSettled: (threadId: string) => Promise<boolean>;
  /** Null unless holding replies past the cap is switched on (OS_LEAD_CAPS_HOLD=1): then nothing here reads or holds anything for it. */
  caps: RelayCapHook | null;
  /**
   * The clients on pay per lead: they get the hand-off; every other client gets the introduction from Nicole (1 Dec).
   * `error` when they couldn't be read: then which of the two can't be known, so the reply is held and checked again.
   */
  perLead: { ids: Set<string>; error: string | null };
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const missingTable = (msg: string, table: string) => new RegExp(`${table}|schema cache|does not exist|PGRST205`, "i").test(msg);

/* ------------------------------------------------------------------------ */
/* Loading                                                                   */

/** Every client on pay per lead (usage-billing/per-lead-ids.ts). Throws when it can't be read: the caller fails closed. */
export async function loadPerLeadIds(os: Os): Promise<Set<string>> {
  return perLeadIdsFrom(await os(PER_LEAD_TABLE).select("os_client_id"));
}

/** The same, never throwing: a failed read is nobody on pay per lead, with the reason. */
async function perLeadOrError(os: Os): Promise<{ ids: Set<string>; error: string | null }> {
  try {
    return { ids: await loadPerLeadIds(os), error: null };
  } catch (e) {
    return { ids: new Set(), error: e instanceof Error ? e.message : String(e) };
  }
}

export async function loadGlobalSettings(os: Os, ws: string): Promise<{ settings: GlobalRelaySettings; missing: boolean }> {
  const { data, error } = await os("os_relay_settings").select("*").eq("workspace_id", ws).maybeSingle();
  if (error) {
    if (missingTable(error.message, "os_relay_settings")) return { settings: globalFromRow(null), missing: true };
    throw new Error(`os_relay_settings: ${error.message}`);
  }
  return { settings: globalFromRow(data as Row | null), missing: false };
}

/*
 * os_clients with every column the relay reads (every page). Strict, like the
 * tables below (21 Oct review): every migration they need has been run
 * (0022–0036), so a failed read is a failure — never "this list is empty",
 * which would drop territories (every contact receives), billing blocks, or
 * "not a brokerage campaign" answers. A failure stops the sweep before
 * anything is decided; the next sweep tries again.
 */
async function loadClientRows(os: Os): Promise<Row[]> {
  // The client's own introduction subject too (migration 0048, run 5 Nov): an introduction from Nicole uses it (1 Dec).
  const cols = `id, aliases, status, mi_client_id, ${INTRO_ROW_COLUMNS}, ${INTRO_SUBJECT_COLUMN}, relay_settings, pipeline_entry`;
  return readAll(
    (from, to, first) => os("os_clients").select(cols, first ? { count: "exact" } : undefined).order("id", { ascending: true }).range(from, to),
    "os_clients",
    20_000,
  );
}

/*
 * Every page: os_campaign_portals grows with every campaign, and a route
 * missing from a capped page would change which brokerage a conversation
 * resolves to.
 */
async function allRows(os: Os, table: OsTable, columns: string, orderBy: string[]): Promise<Row[]> {
  return readAll(
    (from, to, first) => {
      let q = os(table).select(columns, first ? { count: "exact" } : undefined);
      for (const c of orderBy) q = q.order(c, { ascending: true });
      return q.range(from, to);
    },
    table,
    50_000,
  );
}

async function loadWorld(mi: Mi, os: Os): Promise<{ world: World; records: Map<string, ClientRecord> }> {
  const [portalRows, clientRows, routes, team, blocks] = await Promise.all([
    readAll(
      (from, to, first) => mi.from("clients").select("id, name, slug, aliases", first ? { count: "exact" } : undefined).order("id", { ascending: true }).range(from, to),
      "clients",
      20_000,
    ),
    loadClientRows(os),
    allRows(os, "os_campaign_portals", "platform, campaign_id, os_client_id, mi_client_id", ["platform", "campaign_id"]),
    allRows(os, "os_relay_campaigns", "platform, campaign_id, os_client_id, ignored", ["platform", "campaign_id"]),
    allRows(os, "os_portal_blocks", "id, os_client_id, mode, lifted_at", ["id"]),
  ]);
  const blocked = new Set(blocks.filter((b) => b.mode === "blocked" && !b.lifted_at).map((b) => String(b.os_client_id)));
  const records = new Map<string, ClientRecord>();
  for (const r of clientRows) {
    const id = String(r.id);
    records.set(id, {
      id,
      name: String(r.name ?? ""),
      aliases: Array.isArray(r.aliases) ? (r.aliases as unknown[]).map(String) : [],
      miClientId: str(r.mi_client_id),
      status: str(r.status),
      row: r,
      relay: brokerageFromJson(r.relay_settings),
      pipelineEntry: pipelineEntryFrom(r.pipeline_entry),
      blocked: blocked.has(id),
    });
  }
  const world: World = {
    portals: portalRows.map((p) => ({
      id: String(p.id),
      name: String(p.name ?? ""),
      slug: str(p.slug),
      aliases: Array.isArray(p.aliases) ? (p.aliases as unknown[]).map(String) : [],
    })),
    clients: [...records.values()].map(({ id, name, aliases, miClientId }) => ({ id, name, aliases, miClientId })),
    campaignPortals: routes.map((r) => ({
      platform: String(r.platform),
      campaignId: String(r.campaign_id),
      osClientId: String(r.os_client_id),
      miClientId: String(r.mi_client_id),
    })),
    teamCampaigns: team.map((t) => ({
      platform: String(t.platform),
      campaignId: String(t.campaign_id),
      osClientId: str(t.os_client_id),
      ignored: t.ignored === true,
    })),
  };
  return { world, records };
}

interface ThreadFacts {
  id: string;
  portalId: string | null;
  platform: string | null;
  campaignId: string | null;
  campaignName: string | null;
  subject: string | null;
  lead: LeadFacts;
  /** Phone, company and title as the Introduce button reads them (introduction.ts introLeadFields). */
  leadFields: { phone: string | null; company: string | null; title: string | null };
  messages: MessageFacts[];
  labels: string[];
}

async function loadThread(mi: Mi, ws: string, threadId: string): Promise<ThreadFacts | null> {
  const { data: t, error } = await mi
    .from("threads")
    .select("id, workspace_id, client_id, lead_id, campaign_id, campaign_name, source_provider, subject")
    .eq("id", threadId)
    .eq("workspace_id", ws)
    .maybeSingle();
  if (error) throw new Error(`threads: ${error.message}`);
  if (!t) return null;
  const thread = t as Row;

  let lead: LeadFacts = { id: null, fullName: null, email: null };
  let leadFields: ThreadFacts["leadFields"] = { phone: null, company: null, title: null };
  if (str(thread.lead_id)) {
    const { data, error: lErr } = await mi.from("leads").select("id, full_name, email, company, title, custom_fields").eq("id", String(thread.lead_id)).maybeSingle();
    if (lErr) throw new Error(`leads: ${lErr.message}`);
    const l = data as Row | null;
    lead = { id: str(l?.id), fullName: str(l?.full_name), email: str(l?.email) };
    leadFields = introLeadFields(l);
  }

  // The newest 200 (a conversation that long still hands over its latest reply), oldest first below.
  const { data: msgs, error: mErr } = await mi
    .from("messages")
    .select("id, direction, sender, sender_name, subject, body_text, body_html, sent_at")
    .eq("thread_id", threadId)
    .order("sent_at", { ascending: false })
    .limit(200);
  if (mErr) throw new Error(`messages: ${mErr.message}`);
  const ordered = ((msgs ?? []) as Row[]).reverse();

  const { data: assigns, error: aErr } = await mi
    .from("label_assignments")
    .select("label_id")
    .eq("target_type", "thread")
    .eq("target_id", threadId);
  if (aErr) throw new Error(`label_assignments: ${aErr.message}`);
  const ids = [...new Set(((assigns ?? []) as Row[]).map((a) => String(a.label_id)))];
  let labels: string[] = [];
  if (ids.length) {
    const { data: named, error: nErr } = await mi.from("labels").select("id, name").in("id", ids);
    if (nErr) throw new Error(`labels: ${nErr.message}`);
    labels = ((named ?? []) as Row[]).map((l) => String(l.name ?? "")).filter(Boolean);
  }

  return {
    id: String(thread.id),
    portalId: str(thread.client_id),
    platform: str(thread.source_provider),
    campaignId: thread.campaign_id == null ? null : str(String(thread.campaign_id)),
    campaignName: str(thread.campaign_name),
    subject: str(thread.subject),
    lead,
    leadFields,
    labels,
    messages: ordered.map((m) => ({
      id: String(m.id),
      direction: m.direction === "inbound" ? "inbound" : "outbound",
      sender: str(m.sender),
      senderName: str(m.sender_name),
      subject: str(m.subject),
      bodyText: typeof m.body_text === "string" ? m.body_text : null,
      bodyHtml: typeof m.body_html === "string" ? m.body_html : null,
      sentAt: str(m.sent_at),
    })),
  };
}

/*
 * The brokerage's WHOLE Do Not Contact list, every page. It used to be
 * pre-filtered in the database — by the raw last word of the agent's name
 * (so "Robert Smith Jr." looked for "Jr." and "José Núñez" never found "Jose
 * Nunez") with a 200-row cap, and by an exact domain string (so "www.kw.com"
 * or "@kw.com" never matched "kw.com"). Matching now happens in dncHit with
 * the DNC tool's own rules. The largest list is a few thousand short rows; a
 * list that cannot be read in full throws, and the hand-off is HELD.
 */
async function loadDnc(mi: Mi, portals: string[]): Promise<DncEntry[]> {
  if (!portals.length) return [];
  const rows = await readAll(
    (from, to, first) =>
      mi
        .from("client_dnc_entries")
        .select("id, kind, name, email, domain", first ? { count: "exact" } : undefined)
        .in("client_id", portals)
        .order("id", { ascending: true })
        .range(from, to),
    "client_dnc_entries",
    DNC_MAX_ROWS,
  );
  const out: DncEntry[] = rows.map((r) => ({ kind: str(r.kind), name: str(r.name), email: str(r.email), domain: str(r.domain) }));
  /*
   * An agent the client moved to the DNC List from the new portal's Market (28 Oct) is on it by name; its address is
   * kept apart (os_market_dnc_emails, migration 0044 — never shown to the client). Each is matched here as an address
   * on that entry, every page of them. Before the migration the table is not there (PostgREST's own "no such table"
   * codes only): the list is as before. Any other failure throws, and the hand-off is held, as for the list itself.
   */
  let hidden: Array<Record<string, unknown>> = [];
  try {
    hidden = await readAll(
      (from, to, first) =>
        mi
          .from("os_market_dnc_emails")
          .select("entry_id, email", first ? { count: "exact" } : undefined)
          .in("client_id", portals)
          .order("entry_id", { ascending: true })
          .order("email", { ascending: true })
          .range(from, to),
      "os_market_dnc_emails",
      DNC_MAX_ROWS,
    );
  } catch (err) {
    if (!(await hiddenTableMissing(mi))) throw err;
  }
  const nameOf = new Map(rows.map((r) => [String(r.id), str(r.name)]));
  for (const h of hidden as Array<{ entry_id: string; email: string }>) {
    if (nameOf.has(String(h.entry_id))) out.push({ kind: "agent", name: nameOf.get(String(h.entry_id)) ?? null, email: str(h.email), domain: null });
  }
  return out;
}

/* Whether os_market_dnc_emails is simply not there yet (migration 0044 not run) — PostgREST's own codes, nothing broader. */
async function hiddenTableMissing(mi: Mi): Promise<boolean> {
  const { error } = await mi.from("os_market_dnc_emails").select("entry_id").limit(1);
  return !!error && (error.code === "PGRST205" || error.code === "42P01");
}

/** On the brokerage's My Agents roster under the same first and last name (sameName). Candidates are read by last name. */
async function onRosterByName(ctx: Ctx, portals: string[], names: string[]): Promise<boolean> {
  for (const name of names) {
    const last = name.trim().split(/\s+/).filter((w) => /^\p{L}[\p{L}'’-]+$/u.test(w)).at(-1);
    if (!last) continue;
    // Every page: a capped page could leave out the one that matches.
    const rows = await readAll(
      (from, to, first) => ctx.mi.from("client_agents").select("id, name", first ? { count: "exact" } : undefined).in("client_id", portals).ilike("name", `%${escapeLike(last)}%`).order("id", { ascending: true }).range(from, to),
      "client_agents",
      20_000,
    );
    if (rows.some((r) => sameName(str(r.name), name))) return true;
  }
  return false;
}

async function anyRow(q: PromiseLike<{ data: unknown; error: { message: string } | null }>, label: string): Promise<boolean> {
  const { data, error } = await q;
  if (error) throw new Error(`${label}: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

/* ------------------------------------------------------------------------ */
/* Deciding one hand-off                                                     */

interface RelayRow {
  id: string;
  kind: "handoff" | "follow_up";
  threadId: string;
  messageId: string | null;
  parentId: string | null;
  trigger: string;
  triggeredAt: string | null;
  createdAt: string | null;
  status: RelayStatus;
  reason: string | null;
  decidedBy: string | null;
  attempts: number;
  /** Whether it was prepared (or last decided) in practice — what a person was shown. */
  practice: boolean;
  /** What it was prepared as (introduction.ts storedDelivery) — also what a person was shown. Null: nothing prepared. */
  delivery: Delivery | null;
}

function relayRowFrom(r: Row): RelayRow {
  return {
    id: String(r.id),
    kind: r.kind === "follow_up" ? "follow_up" : "handoff",
    threadId: String(r.thread_id),
    messageId: str(r.message_id),
    parentId: str(r.parent_id),
    trigger: String(r.trigger ?? "Interested"),
    triggeredAt: str(r.triggered_at),
    createdAt: str(r.created_at),
    status: (str(r.status) ?? "held") as RelayStatus,
    reason: str(r.reason),
    decidedBy: str(r.decided_by),
    attempts: Number.isFinite(Number(r.attempts)) ? Number(r.attempts) : 0,
    practice: r.practice !== false,
    delivery: storedDelivery(r.from_address),
  };
}

/*
 * Who is deciding, and with what intent:
 *   sweep   the minute sweep
 *   check   a person pressed "Check again" on a held one — re-run the checks,
 *           exactly as the sweep would; in one-click mode it is PREPARED,
 *           never sent (the button did not say "Send")
 *   assign  an admin answered a held campaign — the same as a check
 *   click   a person pressed "Send to brokerage" / "Try again" — the only
 *           intent that sends in one-click mode
 */
type Via = { by: "sweep" } | { by: "check"; who: string } | { by: "click"; who: string; release?: boolean } | { by: "assign"; who: string };

/** Why Nicole's channel can't be sent from exactly as chosen, or null. Throws when it can't be read. */
async function introMailboxProblem(ctx: Ctx, channelId: string, platform: string | null): Promise<string | null> {
  const { data, error } = await ctx.mi
    .from("channels")
    .select("id, provider, status, emailbison_sender_email_id, emailbison_team_id, instantly_account_id")
    .eq("id", channelId)
    .eq("workspace_id", ctx.ws)
    .maybeSingle();
  if (error) throw new Error(`channels: ${error.message}`);
  const ch = data as Row | null;
  if (!ch) return "Nicole's mailbox is no longer in the workspace";
  if (ch.status === "disconnected") return "Nicole's mailbox is disconnected";
  if ((platform ?? "emailbison") === "instantly") return str(ch.instantly_account_id) ? null : "Nicole's Instantly mailbox has no account on file";
  if (!str(String(ch.emailbison_sender_email_id ?? "")) || ch.emailbison_team_id == null) {
    return "Nicole's EmailBison mailbox has no sender or team on file, so the send could fall back to the campaign mailbox";
  }
  return null;
}

/**
 * Whether we wrote to the agent after their reply — a person's answer, an introduction not yet labelled, anything: an
 * automatic introduction is then left to the team. Compared as instants, never as strings in different formats.
 */
function answeredAfter(messages: MessageFacts[], reply: MessageFacts): boolean {
  const at = Date.parse(reply.sentAt ?? "");
  if (!Number.isFinite(at)) return messages.some((m) => m.direction === "outbound" && messages.indexOf(m) > messages.indexOf(reply));
  return messages.some((m) => m.direction === "outbound" && m.id !== reply.id && Number.isFinite(Date.parse(m.sentAt ?? "")) && Date.parse(m.sentAt!) > at);
}

/** The record as it is NOW — what every decision starts from. */
async function currentRow(ctx: Ctx, id: string): Promise<RelayRow | null> {
  const { data, error } = await ctx.os("os_brokerage_relays").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`os_brokerage_relays: ${error.message}`);
  return data ? relayRowFrom(data as Row) : null;
}

/*
 * A decision is written only if the record is still EXACTLY what the decision
 * read — the same status and the same attempts (21 Oct review). A sweep works
 * through its re-checks one by one from a list it read first; meanwhile a
 * person could press Check again, then Send, and the sweep's stale copy then
 * wrote "ready" (or "held") over "sent" — and the next press, or the next
 * sweep, sent it a second time. Stamped with the decision's own clock
 * (ctx.now), which the re-check schedule compares against.
 */
async function decide(ctx: Ctx, rec: RelayRow, patch: Row): Promise<boolean> {
  const update = ctx
    .os("os_brokerage_relays")
    .update({ ...patch, updated_at: ctx.now.toISOString() })
    .eq("id", rec.id)
    .eq("status", rec.status)
    .eq("attempts", rec.attempts);
  // Status and attempts don't move when a reply is held over the cap, so its reason is compared too. Only a person's release starts from it.
  const { data, error } = await (rec.reason === "over_cap" ? update.eq("reason", "over_cap") : update.or(NOT_OVER_CAP)).select("id");
  if (error) throw new Error(`os_brokerage_relays: ${error.message}`);
  return ((data ?? []) as Row[]).length > 0;
}

/** Anything but a reply held over the client's cap. NULL needs saying: `reason <> 'over_cap'` isn't true of it. */
const NOT_OVER_CAP = "reason.is.null,reason.neq.over_cap";

/** The only states a decision may start from: waiting (held), prepared (ready), or refused outright by Postmark (failed / send_failed). */
function decidable(r: RelayRow): boolean {
  return r.status === "held" || r.status === "ready" || (r.status === "failed" && r.reason === "send_failed");
}

/**
 * Decides one hand-off and records the decision. Returns the status it ended in.
 * Every early return writes WHY, so the conversation and the log can say so.
 */
async function evaluate(ctx: Ctx, given: RelayRow, via: Via): Promise<RelayStatus> {
  const decidedBy = via.by === "sweep" ? "sweep" : via.who;
  // From the record as it is now. Changed since the caller read it, or no longer decidable (sending, sent,
  // practised, skipped, bounced, an unknown outcome): left exactly as it is.
  const rec = await currentRow(ctx, given.id);
  if (!rec) return given.status;
  if (rec.status !== given.status || rec.attempts !== given.attempts || !decidable(rec)) return rec.status;
  /** Writes this decision; when the record moved on meanwhile, nothing is written and its state now is returned. */
  const settle = async (status: RelayStatus, patch: Row): Promise<RelayStatus> =>
    (await decide(ctx, rec, { ...patch, status })) ? status : (await currentRow(ctx, rec.id))?.status ?? status;
  // What is known so far goes on the record too; the status and the reason always win.
  const stop = (status: "held" | "skipped", reason: string, extra: Row = {}): Promise<RelayStatus> =>
    settle(status, { ...extra, reason, decided_by: decidedBy, decided_at: ctx.now.toISOString() });

  // The kill switch, as this sweep or request read it (and read again right before any send, below).
  if (!ctx.global.enabled) return rec.status;
  // Held over a client's cap: it moved to Keep Warm, so re-running the checks would throw it away. Only a person's release moves it.
  if (rec.reason === "over_cap") return rec.status;
  // Later replies switched off: one already waiting is not sent either (21 Oct review).
  if (rec.kind === "follow_up" && !ctx.global.forwardLaterReplies) return stop("skipped", "later_replies_off");

  if (rec.createdAt && ctx.now.getTime() - Date.parse(rec.createdAt) > HOLD_MAX_AGE_MS) return stop("skipped", "too_old");

  let facts: ThreadFacts | null;
  try {
    facts = await loadThread(ctx.mi, ctx.ws, rec.threadId);
  } catch (e) {
    return stop("held", "read_error", { detail: e instanceof Error ? e.message.slice(0, 300) : String(e) });
  }
  if (!facts) return stop("skipped", "no_agent_reply", { detail: "the conversation is gone" });

  const key = campaignKey(facts);
  const base: Row = {
    platform: key?.platform ?? facts.platform,
    campaign_id: key?.campaignId ?? facts.campaignId,
    campaign_name: facts.campaignName,
    agent_email: agentEmailOf(facts.lead, null),
    agent_name: facts.lead.fullName,
  };

  // The label that started it must still be on (a hand-off; a later reply has no label of its own).
  if (rec.kind === "handoff" && !facts.labels.some(isTriggerLabel)) return stop("skipped", "no_longer_interested", base);
  const stopped = stopLabel(facts.labels);
  if (stopped) return stop("skipped", "stop_label", { ...base, detail: stopped });

  // Which brokerage: from the campaign (a later reply: the hand-off's brokerage).
  let osClientId: string;
  let portalId: string | null;
  let resolvedBy: ResolvedBy | "hand-off";
  let parent: Row | null = null;
  if (rec.kind === "follow_up") {
    if (!rec.parentId) return stop("skipped", "no_agent_reply", { ...base, detail: "the hand-off it follows is gone" });
    const { data, error: pErr } = await ctx.os("os_brokerage_relays").select("*").eq("id", rec.parentId).maybeSingle();
    // A read that failed is not "gone": held, and checked again.
    if (pErr) return stop("held", "read_error", { ...base, detail: `the hand-off it follows: ${pErr.message.slice(0, 200)}` });
    parent = (data as Row | null) ?? null;
    if (!parent || !str(parent.os_client_id)) return stop("skipped", "no_agent_reply", { ...base, detail: "the hand-off it follows is gone" });
    osClientId = String(parent.os_client_id);
    portalId = str(parent.mi_client_id);
    resolvedBy = "hand-off";
  } else {
    const r = resolveBrokerage(
      { platform: facts.platform, campaignId: facts.campaignId, campaignName: facts.campaignName, threadPortalId: facts.portalId },
      ctx.world,
    );
    if (!r.ok) return stop(r.outcome === "hold" ? "held" : "skipped", r.reason, { ...base, detail: r.detail ?? null });
    osClientId = r.osClientId;
    portalId = r.portalId;
    resolvedBy = r.source;
  }

  const client = ctx.records.get(osClientId);
  const portalName = ctx.world.portals.find((p) => p.id === portalId)?.name ?? null;
  const who = { ...base, os_client_id: osClientId, mi_client_id: portalId, brokerage_name: client?.name ?? portalName, resolved_by: resolvedBy };
  if (!client) return stop("held", "no_roster_record", who);
  if (isExcludedBrokerage(client.name, portalName)) return stop("skipped", "excluded", who);

  /*
   * Past the client's lead or spend cap (usage-billing/caps.ts). Before every check that follows, because billing counts
   * an Interested reply whatever becomes of its hand-off: one stopped further down (an onboarding client, a practice
   * send, an opt-out) would still be charged past the cap. Held, none of those can matter yet, and all of them run again
   * if a person sends it. Unknown is never "under the cap": a read that fails holds it, and it is checked again.
   *
   * The record first, and only the process that wins it goes on to hold: the send lock refuses a record held over the
   * cap, so a reply can't be both on its way to the client and in Keep Warm. A hold that doesn't finish here is
   * finished by the run. It goes by place among the leads billing would charge, whatever the label says now: one
   * never marked Interested (Meetings Booked straight off) isn't among them, so it goes, unbilled, as it does today.
   */
  if (rec.kind === "handoff" && ctx.caps) {
    let over: OverCap | null;
    try {
      over = await ctx.caps.overCap({ osClientId, threadId: rec.threadId, at: rec.triggeredAt ?? ctx.now.toISOString(), now: ctx.now, pressed: via.by === "click" && via.release === true });
    } catch (e) {
      return stop("held", "read_error", { ...who, detail: `cap: ${e instanceof Error ? e.message.slice(0, 280) : String(e)}` });
    }
    if (over) {
      const won = await decide(ctx, rec, { ...who, status: "held", reason: "over_cap", detail: `cap of ${over.cap} this window`, decided_by: decidedBy, decided_at: ctx.now.toISOString() });
      if (!won) return (await currentRow(ctx, rec.id))?.status ?? rec.status;
      try {
        await ctx.caps.hold({ osClientId, clientName: client.name, relayId: rec.id, threadId: rec.threadId, agentName: facts.lead.fullName, agentEmail: agentEmailOf(facts.lead, null), over, workspaceId: ctx.ws });
      } catch (e) {
        console.error(`[brokerage-relay] ${rec.id} held over the cap, the run will finish it: ${e instanceof Error ? e.message : String(e)}`);
      }
      return "held";
    }
  }

  if (!isActiveStatus(client.status)) return stop("skipped", "brokerage_not_active", { ...who, detail: client.status ?? "no status" });
  if (client.blocked) return stop("skipped", "billing_block", who);

  /*
   * What reaches the client (1 Dec, the client: "We need automatic introductions for all non-Pay Per Lead clients to
   * always be sent from Nicole. Homebase should remain as it is."): on pay per lead, the hand-off (the agent's reply,
   * through Postmark); every other client, the introduction from Nicole (introduction.ts). Not knowable while pay per
   * lead can't be read: held and checked again, never one guessed for the other.
   */
  if (ctx.perLead.error) return stop("held", "read_error", { ...who, detail: `pay per lead: ${ctx.perLead.error.slice(0, 280)}` });
  const delivery: Delivery = deliveryOf(ctx.perLead.ids.has(osClientId));
  // Later replies follow a hand-off only: a client introduced by Nicole is on the conversation itself.
  if (rec.kind === "follow_up" && delivery === "introduction") return stop("skipped", "later_reply_intro", who);
  // An introduction goes while the agent is waiting: one held longer (a contact added days later, say) is for a person.
  if (delivery === "introduction" && rec.triggeredAt && ctx.now.getTime() - Date.parse(rec.triggeredAt) > INTRO_MAX_AGE_MS) {
    return stop("skipped", "intro_too_old", who);
  }

  // The agent's reply, and who the agent is.
  const reply =
    rec.kind === "follow_up"
      ? facts.messages.find((m) => m.id === rec.messageId && isFromAgent(m, facts!.lead)) ?? null
      : pickAgentReply(facts.messages, facts.lead, rec.triggeredAt);
  if (!reply) return stop("skipped", "no_agent_reply", who);
  const agentEmail = agentEmailOf(facts.lead, reply);
  const replyTo = replyToOf(facts.lead, reply);
  if (!agentEmail || !replyTo) return stop("skipped", "no_agent_email", who);
  const agentEmails = [...new Set([agentEmail, normEmail(replyTo)])];
  const agentName = agentDisplayName(facts.lead, reply);
  const agent = { ...who, agent_email: agentEmail, agent_name: agentName, message_id: reply.id };

  // An old conversation labelled again (an AI re-label of the workspace, a tidy-up) is not an agent waiting now.
  if (rec.kind === "handoff" && isStaleReply(reply.sentAt, rec.triggeredAt ?? rec.createdAt ?? ctx.now)) {
    return stop("skipped", "stale_reply", { ...agent, detail: reply.sentAt ? `replied ${reply.sentAt.slice(0, 10)}` : "the reply has no date" });
  }

  // What the provider stored with the reply: EmailBison's own "automatic reply" verdict, and the Message-ID for threading.
  /*
   * A read that FAILS holds the hand-off (22 Oct audit): carrying on sent it
   * without threading, and without the provider's own "automatic reply"
   * check. Only a read that works and finds no Message-ID goes on without it.
   */
  let payload: unknown = null;
  try {
    const { data, error } = await ctx.mi.from("messages").select("raw_payload").eq("id", reply.id).maybeSingle();
    if (error) return stop("held", "read_error", { ...agent, detail: `the reply's stored payload: ${error.message.slice(0, 200)}` });
    payload = (data as Row | null)?.raw_payload ?? null;
  } catch (e) {
    return stop("held", "read_error", { ...agent, detail: `the reply's stored payload: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}` });
  }

  const own = replyText(reply);
  if (!own) return stop("skipped", "empty_reply", agent);
  // Someone already answered the agent (a question, an introduction not yet labelled): an introduction is theirs to send.
  if (delivery === "introduction" && answeredAfter(facts.messages, reply)) return stop("skipped", "team_replied", agent);
  if (providerSaysAutomatic(payload) || looksAutomatic(reply.subject, own, reply.sender)) return stop("skipped", "auto_reply", agent);
  if (looksLikeOptOut(own)) return stop("skipped", "unsubscribe", agent);

  const portals = [...new Set([...portalsOfClient(osClientId, ctx.world), ...(portalId ? [portalId] : [])])];
  /*
   * No portal found for the brokerage: its DNC, My Agents, team and pipeline
   * could not be checked at all, so it is held, never sent (22 Oct audit —
   * every check below used to be skipped, i.e. passed).
   */
  if (!portals.length) return stop("held", "no_portal", agent);
  try {
    if (rec.kind === "handoff") {
      if (hasIntroductionLabel(facts.labels)) return stop("skipped", "already_introduced", { ...agent, detail: "Introduction label" });
      for (const e of agentEmails) {
        if (portals.length && (await anyRow(ctx.mi.from("client_pipeline_entries").select("id").in("client_id", portals).ilike("lead_email", escapeLike(e)).limit(1), "client_pipeline_entries"))) {
          return stop("skipped", "already_introduced", { ...agent, detail: "in their pipeline" });
        }
      }
      if (facts.lead.id && portals.length && (await anyRow(ctx.mi.from("client_pipeline_entries").select("id").in("client_id", portals).eq("lead_id", facts.lead.id).limit(1), "client_pipeline_entries"))) {
        return stop("skipped", "already_introduced", { ...agent, detail: "in their pipeline" });
      }
    }
    const dnc = await loadDnc(ctx.mi, portals);
    // Both names: the lead record's and the one the reply was signed with, should they differ.
    const names = [...new Set([facts.lead.fullName, reply.senderName].filter((n): n is string => !!n))];
    const hit = names.length
      ? names.map((name) => dncHit(dnc, { emails: agentEmails, name })).find(Boolean) ?? null
      : dncHit(dnc, { emails: agentEmails, name: null });
    if (hit) return stop("skipped", "dnc", { ...agent, detail: `by ${hit.by}` });
    for (const e of agentEmails) {
      if (portals.length && (await anyRow(ctx.mi.from("client_agents").select("id").in("client_id", portals).ilike("email", escapeLike(e)).limit(1), "client_agents"))) {
        return stop("skipped", "their_agent", agent);
      }
      if (portals.length && (await anyRow(ctx.mi.from("client_team_members").select("id").in("client_id", portals).ilike("email", escapeLike(e)).limit(1), "client_team_members"))) {
        return stop("skipped", "their_staff", agent);
      }
    }
    // My Agents by name too, the same strict way as the DNC list (21 Oct review): an agent on the roster under another address.
    if (portals.length && (await onRosterByName(ctx, portals, names))) return stop("skipped", "their_agent", { ...agent, detail: "by name" });
  } catch (e) {
    // An unreadable list is treated as a list with the agent on it: held, never sent.
    return stop("held", "read_error", { ...agent, detail: e instanceof Error ? e.message.slice(0, 300) : String(e) });
  }

  /*
   * The introduction from Nicole (1 Dec): the Introduce button's email for this lead, From her mailbox on this
   * conversation's platform. No usable mailbox: held — an introduction never goes from anyone else (the client, 30 Nov).
   * A gap a person would have fixed before pressing Send: held for a person, never sent with the hole.
   */
  let intro: { email: IntroEmail; channelId: string } | null = null;
  if (delivery === "introduction") {
    let sender: IntroSender;
    try {
      sender = await ctx.introSender(facts.platform);
    } catch (e) {
      return stop("held", "read_error", { ...agent, detail: `Nicole's mailbox: ${e instanceof Error ? e.message.slice(0, 280) : String(e)}` });
    }
    if (!sender.channelId) return stop("held", "no_intro_sender", { ...agent, detail: sender.problem });
    /*
     * Her mailbox as the send will use it: send-reply.ts falls back to the CAMPAIGN mailbox's sender, or the
     * conversation's team, when the chosen channel has none on file — so one without them is never sent from.
     */
    let mailboxProblem: string | null;
    try {
      mailboxProblem = await introMailboxProblem(ctx, sender.channelId, facts.platform);
    } catch (e) {
      return stop("held", "read_error", { ...agent, detail: `Nicole's mailbox: ${e instanceof Error ? e.message.slice(0, 280) : String(e)}` });
    }
    if (mailboxProblem) return stop("held", "no_intro_sender", { ...agent, detail: mailboxProblem });
    const plan = planIntroduction({
      client: routeIntro(introClientFromRow(client.row, client.name), facts.campaignName).client,
      lead: { name: facts.lead.fullName ?? reply.senderName, email: replyTo, ...facts.leadFields },
      to: { name: agentName === NO_NAME ? null : agentName, email: replyTo },
      threadSubject: reply.subject ?? facts.subject,
      sender: { email: sender.email, name: introSignOffName(sender, null) },
      exclude: agentEmails,
    });
    if (!plan.ok) return stop("held", plan.reason, { ...agent, detail: plan.detail });
    intro = { email: plan.email, channelId: sender.channelId };
  }

  // Who receives it.
  let recipients: Recipient[];
  if (intro) {
    recipients = intro.email.people;
  } else if (rec.kind === "follow_up") {
    recipients = recordView(parent!).recipients;
  } else {
    recipients = planRecipients(client.relay, introClientFromRow(client.row, client.name), facts.campaignName, agentEmails).recipients;
  }
  if (!recipients.length) return stop("held", "no_recipients", agent);
  // Every address it goes to: the fence below checks them all (an introduction goes to the agent and is copied to us).
  const addressed = intro ? [intro.email.to.email, ...intro.email.cc.map((c) => c.email)] : recipients.map((r) => r.email);

  // Live only when every lock is open; a later reply never goes live after a practised hand-off.
  const parentPractised = rec.kind === "follow_up" && parent?.practice !== false;
  const listSet = liveOnlyDomains(ctx.env) !== null;
  // Each has its own server switch: OS_BROKERAGE_RELAY_LIVE_SEND for the hand-off, OS_AUTO_INTRO_LIVE_SEND for an introduction.
  const serverAllows = (env: Env) => (delivery === "introduction" ? introLiveSendAllowed(env) : liveSendAllowed(env));
  const unfenced = parentPractised ? "practice" : deliveryMode(ctx.global, client.relay, serverAllows(ctx.env), listSet, true);
  // The pilot fence (gate.ts): live only when every recipient is on an allowed domain — anything else is practised, and says why.
  const fenced = unfenced === "live" && !withinLiveFence(addressed, ctx.env);
  const mode = fenced ? "practice" : unfenced;
  // Set to Practice on the page (18 Nov) while every other lock is open: practised, and says so.
  const setToPractice = !parentPractised && !brokerageLive(client.relay, listSet)
    && deliveryMode(ctx.global, { ...client.relay, live: true }, serverAllows(ctx.env), listSet, true) === "live";
  // Live on the page, but the server's switch for introductions is still off: practised, and says so.
  const serverOff = !parentPractised && delivery === "introduction" && !introLiveSendAllowed(ctx.env)
    && deliveryMode(ctx.global, client.relay, true, listSet, true) === "live";
  const practice = mode === "practice";

  const agentMessageId = messageIdFromPayload(payload);

  const email: RelayEmail | null = intro
    ? null
    : buildRelayEmail({
        relayId: rec.id,
        threadId: facts.id,
        fromAddress: fromAddress(ctx.env),
        agentName,
        replyTo,
        recipients,
        threadSubject: facts.subject,
        reply,
        messages: facts.messages,
        agentMessageId,
      });

  const computed: Row = {
    ...agent,
    status: "held",
    reason: null,
    detail: null,
    error: null,
    ...(fenced
      ? { detail: `practised: a recipient is outside ${LIVE_ONLY_ENV}` }
      : serverOff
        ? { detail: `practised: introductions from Nicole aren't switched on on the server yet (${INTRO_LIVE_SEND_ENV})` }
        : setToPractice
          ? { detail: "practised: this brokerage is set to Practice" }
          : {}),
    ...(intro
      ? {
          recipients: introRecipientsColumn(intro.email),
          from_name: intro.email.fromName,
          from_address: intro.email.fromAddress,
          reply_to: null,
          subject: intro.email.subject,
          text_body: intro.email.textBody,
          html_body: intro.email.htmlBody,
          headers: [],
          // An introduction is always labelled Introduction once it has gone, as a press of Introduce is.
          pipeline_action: "label_introduction",
        }
      : {
          recipients,
          from_name: email!.fromName,
          from_address: email!.fromAddress,
          reply_to: email!.replyTo,
          subject: email!.subject,
          text_body: email!.textBody,
          html_body: email!.htmlBody,
          headers: email!.headers,
          pipeline_action: client.pipelineEntry === "interested" ? "enter_at_interested" : "label_introduction",
        }),
    counts_as_introduction: ctx.global.countsAsIntroduction,
    practice,
  };

  // The agent's slot with this brokerage, in this mode — whose is it, if anyone's?
  const claimOwner = async (): Promise<string | null | undefined> => {
    const { data, error } = await ctx
      .os("os_brokerage_relay_agents")
      .select("relay_id")
      .eq("workspace_id", ctx.ws)
      .eq("os_client_id", osClientId)
      .eq("agent_email", agentEmail)
      .eq("mode", mode)
      .maybeSingle();
    if (error) throw new Error(`os_brokerage_relay_agents: ${error.message}`);
    return data ? str((data as Row).relay_id) : undefined; // undefined = nobody's
  };

  // One click (the default): prepared and shown; a person presses "Send to brokerage".
  if (effectiveMode(ctx.global, client.relay) === "one_click" && via.by !== "click") {
    // Already handed to this brokerage: say so now rather than offer a button that would refuse.
    if (rec.kind === "handoff") {
      try {
        const owner = await claimOwner();
        if (owner !== undefined && owner !== rec.id) return stop("skipped", "already_delivered", computed);
      } catch (e) {
        return stop("held", "read_error", { ...computed, detail: e instanceof Error ? e.message.slice(0, 300) : String(e) });
      }
    }
    return settle("ready", { ...computed, decided_by: decidedBy });
  }

  /*
   * A press sends only what the person was shown. The button read "Send to
   * brokerage (practice)" if it was prepared in practice; if the locks have
   * opened since (or closed), the press would do something other than what it
   * said — so it is prepared again in the new mode and waits for a new press.
   * The same holds for a press that waited out the hourly cap.
   */
  // The same when what it would send has changed since (the client's billing changed: a hand-off became an introduction).
  if (via.by === "click" && (rec.practice !== practice || (rec.delivery !== null && rec.delivery !== delivery))) {
    return settle("ready", { ...computed, decided_by: decidedBy });
  }

  /*
   * An introduction, about to really go: the conversation once more, as it is now. A person may have pressed Introduce,
   * taken the label off, or answered the agent in the seconds since it was read — any of those, and it is theirs.
   */
  if (intro && !practice) {
    let now: ThreadFacts | null;
    try {
      now = await loadThread(ctx.mi, ctx.ws, rec.threadId);
    } catch (e) {
      return stop("held", "read_error", { ...computed, detail: e instanceof Error ? e.message.slice(0, 300) : String(e) });
    }
    if (!now) return stop("skipped", "no_agent_reply", { ...computed, detail: "the conversation is gone" });
    if (hasIntroductionLabel(now.labels)) return stop("skipped", "already_introduced", { ...computed, detail: "Introduction label" });
    if (!now.labels.some(isTriggerLabel)) return stop("skipped", "no_longer_interested", computed);
    const stoppedNow = stopLabel(now.labels);
    if (stoppedNow) return stop("skipped", "stop_label", { ...computed, detail: stoppedNow });
    if (answeredAfter(now.messages, reply)) return stop("skipped", "team_replied", computed);
  }

  // The hourly cap, counted within the same mode (practice counts practice).
  const since = new Date(ctx.now.getTime() - 60 * 60 * 1000).toISOString();
  const { count, error: cErr } = await ctx
    .os("os_brokerage_relays")
    .select("id", { count: "exact", head: true })
    .eq("os_client_id", osClientId)
    .eq("practice", practice)
    // Not this hand-off itself: its own earlier decision is not another delivery (21 Oct review).
    .neq("id", rec.id)
    .in("status", [...CAP_STATUSES])
    .gte("decided_at", since);
  if (cErr) return stop("held", "read_error", { ...computed, detail: `cap: ${cErr.message}` });
  const cap = effectiveCap(ctx.global, client.relay);
  // Held by the cap after a person pressed SEND is marked so (21 Oct review): only that is sent when the hour allows.
  // A "Check again" or an admin's campaign answer held by the cap was never a Send, and stays a re-check.
  if ((count ?? 0) >= cap) return stop("held", via.by === "click" ? "hourly_cap_click" : "hourly_cap", { ...computed, detail: `${cap} an hour` });

  // Never twice: one delivery per agent per brokerage (a later reply continues its hand-off).
  if (rec.kind === "handoff") {
    const { data: claim, error: clErr } = await ctx
      .os("os_brokerage_relay_agents")
      .upsert(
        { workspace_id: ctx.ws, os_client_id: osClientId, agent_email: agentEmail, mode, relay_id: rec.id, claimed_at: ctx.now.toISOString() },
        { onConflict: "workspace_id,os_client_id,agent_email,mode", ignoreDuplicates: true },
      )
      .select("agent_email");
    if (clErr) return stop("held", "read_error", { ...computed, detail: `claim: ${clErr.message}` });
    if (!((claim ?? []) as Row[]).length) {
      // Taken — by another hand-off (skip), or by THIS one in an attempt that stopped before it
      // got as far as "sending" (nothing went; carry on). A record that reached "sending" is
      // never re-evaluated, so this cannot send twice.
      let owner: string | null | undefined;
      try {
        owner = await claimOwner();
      } catch (e) {
        return stop("held", "read_error", { ...computed, detail: e instanceof Error ? e.message.slice(0, 300) : String(e) });
      }
      if (owner !== rec.id) return stop("skipped", "already_delivered", computed);
    }
  }

  if (practice) {
    return settle("practice", { ...computed, decided_by: decidedBy, decided_at: ctx.now.toISOString() });
  }

  /*
   * The switches as they are NOW (21 Oct review). A sweep reads them once and
   * then works through up to 125 hand-offs, and an admin's campaign answer
   * works through 50: switching the hand-off off, practice back on, a
   * brokerage off, or automatic back to one click meanwhile must stop what has
   * not gone yet. If anything changed it is prepared again — waiting for a
   * press — never sent.
   */
  {
    const { settings: nowGlobal, missing } = await loadGlobalSettings(ctx.os, ctx.ws);
    const { data: clientRow, error: swErr } = await ctx.os("os_clients").select("relay_settings").eq("id", osClientId).maybeSingle();
    if (swErr) return stop("held", "read_error", { ...computed, detail: `switches: ${swErr.message}` });
    const nowBrokerage = brokerageFromJson((clientRow as Row | null)?.relay_settings);
    // Pay per lead as it is NOW too, read afresh: what was prepared as one is never sent as the other (a hand-off for a
    // client no longer on pay per lead, or an introduction for one now on it).
    let deliveryNow: Delivery;
    try {
      deliveryNow = deliveryOf((await loadPerLeadIds(ctx.os)).has(osClientId));
    } catch (e) {
      return stop("held", "read_error", { ...computed, detail: `pay per lead: ${e instanceof Error ? e.message.slice(0, 280) : String(e)}` });
    }
    const serverNow = deliveryNow === "introduction" ? introLiveSendAllowed(ctx.env) : liveSendAllowed(ctx.env);
    const stillLive = deliveryNow === delivery && !missing && nowGlobal.enabled && deliveryMode(nowGlobal, nowBrokerage, serverNow, liveOnlyDomains(ctx.env) !== null, true) === "live" && withinLiveFence(addressed, ctx.env);
    const stillMayGo = via.by === "click" || effectiveMode(nowGlobal, nowBrokerage) === "automatic";
    if (!stillLive || !stillMayGo) {
      const changed = deliveryNow !== delivery ? { detail: "prepared again: the client's pay per lead changed since — nothing was sent" } : {};
      return settle("ready", { ...computed, practice: !stillLive, ...changed, decided_by: decidedBy });
    }
  }

  /*
   * LIVE. Exactly one process gets past here for this hand-off: the move to
   * "sending" only happens if the record is still in the state and attempt
   * this evaluation read. A double press, two tabs, two people, or a press
   * racing the sweep's re-check all evaluate the same record and all pass the
   * agent-slot claim (it is this record's own) — without this, each would
   * send. The loser stops here, having sent nothing.
   */
  const { data: locked, error: lockErr } = await ctx
    .os("os_brokerage_relays")
    .update({ ...computed, status: "sending", decided_by: decidedBy, decided_at: ctx.now.toISOString(), attempts: rec.attempts + 1, updated_at: ctx.now.toISOString() })
    .eq("id", rec.id)
    .eq("status", rec.status)
    .eq("attempts", rec.attempts)
    .or(NOT_OVER_CAP)
    .select("id");
  if (lockErr) throw new Error(`os_brokerage_relays: ${lockErr.message}`);
  if (!((locked ?? []) as Row[]).length) return "sending";

  // Each transport checks its env switch again before it builds a request.
  const res = intro
    ? await ctx.introTransport.send({
        workspaceId: ctx.ws,
        threadId: rec.threadId,
        senderChannelId: intro.channelId,
        to: intro.email.to,
        cc: intro.email.cc,
        subject: intro.email.subject,
        html: intro.email.htmlBody,
      })
    : await ctx.transport.send(email!);
  if (res.ok) {
    /*
     * On the new model the agent goes into the client's Pipeline too. Everyone else's conversation is labelled
     * Introduction (20 Nov, the user: "these automatic hand off agents should be automatically labeled as introduction
     * and added to the client portal pipeline and all the actions after"). Marked with the send, so a run that dies
     * after this line is finished by the next sweep.
     */
    // An introduction from Nicole is always labelled Introduction, as a press of Introduce is.
    const entering = !intro && rec.kind === "handoff" && client.pipelineEntry === "interested";
    const introducing = rec.kind === "handoff" && (intro !== null || client.pipelineEntry !== "interested");
    const sentAt = new Date().toISOString();
    if (intro) {
      console.log(`[auto-intro] SENT ${rec.id} thread=${rec.threadId} client=${client.name} from=${intro.email.fromAddress} to=${intro.email.to.email} cc=${intro.email.cc.map((c) => c.email).join(",")} (EmailBison ${res.messageId ?? "no id"})`);
    }
    try {
      await afterSend(ctx, rec.id, { status: "sent", sent_at: sentAt, provider_message_id: res.messageId, ...(entering ? { detail: PIPELINE_PENDING } : introducing ? { detail: INTRO_PENDING } : {}) });
    } catch (e) {
      // It WENT. The record stays "sending", which is never retried; this line is how to repair it.
      console.error(`[brokerage-relay] SENT ${intro ? "introduction" : "hand-off"} ${rec.id} (${intro ? "EmailBison" : "Postmark MessageID"} ${res.messageId}) but could not record it: ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    }
    if (entering) await settlePipelineEntry(ctx, { id: rec.id, mi_client_id: portalId, thread_id: rec.threadId, os_client_id: osClientId, brokerage_name: client.name, agent_name: agentName, agent_email: agentEmail });
    if (introducing) await settleIntroduction(ctx, { id: rec.id, thread_id: rec.threadId, os_client_id: osClientId, brokerage_name: client.name, agent_name: agentName, sent_at: sentAt });
    return "sent";
  }
  if (res.definite && rec.kind === "handoff") {
    // Definitely not sent: free the agent's slot so "Try again" can claim it.
    await ctx.os("os_brokerage_relay_agents").delete().eq("workspace_id", ctx.ws).eq("os_client_id", osClientId).eq("agent_email", agentEmail).eq("mode", mode);
  }
  const partial = "partial" in res && res.partial === true;
  if (intro) console.error(`[auto-intro] NOT SENT ${rec.id} thread=${rec.threadId} client=${client.name} (${res.definite ? "refused" : "unknown"}): ${res.error.slice(0, 300)}`);
  await afterSend(ctx, rec.id, { status: "failed", reason: res.definite ? "send_failed" : partial ? "send_partial" : "send_unknown", error: res.error.slice(0, 500) });
  return "failed";
}

/** On a sent hand-off until its agent is in the client's Pipeline: what the sweep finishes. Cleared after, so an entry the client later removes is never put back. */
export const PIPELINE_PENDING = "Sent. Not in the client's Pipeline yet: tried again at the next sweep.";

/**
 * The email has gone: the agent into the client's Pipeline, and to Follow Up Boss if connected. Never throws: nothing here can
 * undo or repeat the send. A failure stays marked for the next sweep, and our team's bell rings once.
 */
async function settlePipelineEntry(ctx: Ctx, rec: { id: string; mi_client_id: string | null; thread_id: string | null; os_client_id: string | null; brokerage_name: string | null; agent_name: string | null; agent_email: string | null }): Promise<boolean> {
  try {
    if (!rec.mi_client_id || !rec.thread_id) throw new Error("the hand-off names no portal or conversation");
    const entryId = await enterPipeline(ctx.mi, { portalId: rec.mi_client_id, threadId: rec.thread_id, agentName: rec.agent_name, agentEmail: rec.agent_email, at: ctx.now.toISOString() });
    // The add route's own rule: pushed when the entry is made. Before the mark is cleared: a new entry is the only chance. Its failure is written on the entry, and the portal has a Push button.
    if (entryId) await ctx.pushFub(rec.mi_client_id, entryId).catch((e) => console.error(`[brokerage-relay] Follow Up Boss push for ${entryId}: ${e instanceof Error ? e.message : String(e)}`));
    const { error } = await ctx.os("os_brokerage_relays").update({ detail: null, updated_at: ctx.now.toISOString() }).eq("id", rec.id).eq("detail", PIPELINE_PENDING);
    if (error) throw new Error(`os_brokerage_relays: ${error.message}`);
    return true;
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.error(`[brokerage-relay] hand-off ${rec.id} sent, but not in the Pipeline: ${why}`);
    await ctx.os("os_notifications").upsert(
      {
        kind: "relay_pipeline",
        severity: "critical",
        title: `A hand-off to ${rec.brokerage_name ?? "a brokerage"} isn't in their Pipeline yet`,
        body: `${rec.agent_name ?? "An agent"}'s reply was emailed to the brokerage, but couldn't be added to their Pipeline (${why.slice(0, 300)}). It's tried again every minute.`,
        os_client_id: rec.os_client_id,
        ref: `relay_pipeline:${rec.id}`,
      },
      { onConflict: "ref", ignoreDuplicates: true },
    ).then(undefined, () => undefined);
    return false;
  }
}

/** On a sent hand-off until its conversation carries the Introduction label: what the sweep finishes. */
export const INTRO_PENDING = "Sent. Not labelled Introduction yet: done at the next sweep.";

/**
 * The email has gone: the conversation labelled Introduction, so the agent joins the client's Pipeline, counts as an
 * introduction and the usual alerts go (Slack, Follow Up Boss, the text alert), exactly as when a person introduces.
 * Through applyLabelToThread, which never announces twice. Never throws: nothing here can undo or repeat the send.
 *
 * Waits for the Interested Slack alert to have had its turn first (it posts only while the conversation still says
 * Interested, and this label replaces that one), at most INTRO_ALERT_WAIT_MS after the send. Leaves alone a
 * conversation a person has relabelled since (Not Interested, Do Not Contact...): their call stands. A failure stays
 * marked for the next sweep, and our team's bell rings once.
 */
async function settleIntroduction(ctx: Ctx, rec: { id: string; thread_id: string | null; os_client_id: string | null; brokerage_name: string | null; agent_name: string | null; sent_at: string | null }): Promise<boolean> {
  const clear = async (detail: string | null) => {
    const { error } = await ctx.os("os_brokerage_relays").update({ detail, updated_at: ctx.now.toISOString() }).eq("id", rec.id).eq("detail", INTRO_PENDING);
    if (error) throw new Error(`os_brokerage_relays: ${error.message}`);
  };
  try {
    if (!rec.thread_id) throw new Error("the hand-off names no conversation");
    const labels = await threadLabelNames(ctx, rec.thread_id);
    const waited = rec.sent_at ? ctx.now.getTime() - Date.parse(rec.sent_at) : Infinity;
    const settled = await ctx.alertSettled(rec.thread_id).catch(() => false);
    const d = introduceDecision({ labels, alertSettled: settled, waitedMs: waited });
    if (d === "wait") return false;
    if (d === "already") { await clear(null); return true; }
    if (d === "relabelled") { await clear(`Sent. Not labelled Introduction: ${labels.length ? `relabelled ${labels.join(", ")}` : "its label was taken off"} since.`); return true; }
    const r = await ctx.introduce(rec.thread_id);
    if (!r.ok) throw new Error(r.error);
    await clear(null);
    return true;
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.error(`[brokerage-relay] hand-off ${rec.id} sent, but not labelled Introduction: ${why}`);
    await ctx.os("os_notifications").upsert(
      {
        kind: "relay_pipeline",
        severity: "critical",
        title: `A hand-off to ${rec.brokerage_name ?? "a brokerage"} isn't labelled Introduction yet`,
        body: `${rec.agent_name ?? "An agent"}'s reply was emailed to the brokerage, but the conversation couldn't be labelled Introduction (${why.slice(0, 300)}), so the agent isn't in their Pipeline yet. It's tried again every minute.`,
        os_client_id: rec.os_client_id,
        ref: `relay_introduction:${rec.id}`,
      },
      { onConflict: "ref", ignoreDuplicates: true },
    ).then(undefined, () => undefined);
    return false;
  }
}

/** The conversation's labels, by name. */
async function threadLabelNames(ctx: Ctx, threadId: string): Promise<string[]> {
  const { data, error } = await ctx.mi.from("label_assignments").select("label_id").eq("target_type", "thread").eq("target_id", threadId);
  if (error) throw new Error(`label_assignments: ${error.message}`);
  const ids = ((data ?? []) as Row[]).map((r) => String(r.label_id));
  if (!ids.length) return [];
  const { data: named, error: nErr } = await ctx.mi.from("labels").select("name").in("id", ids);
  if (nErr) throw new Error(`labels: ${nErr.message}`);
  return ((named ?? []) as Row[]).map((l) => String(l.name ?? "")).filter(Boolean);
}

/** Finishes any hand-off still marked: a run that died after the send, or a write that failed. A bounce doesn't stop it; after a week it's left to the bell, not tried every minute for ever. */
async function sweepPipelineEntries(ctx: Ctx): Promise<void> {
  const since = new Date(ctx.now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await ctx.os("os_brokerage_relays").select("id, mi_client_id, thread_id, os_client_id, brokerage_name, agent_name, agent_email, detail, sent_at").eq("workspace_id", ctx.ws).in("status", ["sent", "bounced"]).in("detail", [PIPELINE_PENDING, INTRO_PENDING]).gte("sent_at", since).order("sent_at", { ascending: true }).limit(50);
  if (error) throw new Error(`os_brokerage_relays: ${error.message}`);
  for (const r of (data ?? []) as Row[]) {
    if (r.detail === INTRO_PENDING) {
      await settleIntroduction(ctx, { id: String(r.id), thread_id: str(r.thread_id), os_client_id: str(r.os_client_id), brokerage_name: str(r.brokerage_name), agent_name: str(r.agent_name), sent_at: str(r.sent_at) });
      continue;
    }
    await settlePipelineEntry(ctx, { id: String(r.id), mi_client_id: str(r.mi_client_id), thread_id: str(r.thread_id), os_client_id: str(r.os_client_id), brokerage_name: str(r.brokerage_name), agent_name: str(r.agent_name), agent_email: str(r.agent_email) });
  }
}

/** The outcome of a send — only onto the record this process moved to "sending" (no other process can be holding it). */
async function afterSend(ctx: Ctx, id: string, patch: Row): Promise<void> {
  const { error } = await ctx.os("os_brokerage_relays").update({ ...patch, updated_at: ctx.now.toISOString() }).eq("id", id).eq("status", "sending");
  if (error) throw new Error(`os_brokerage_relays: ${error.message}`);
}

/* ------------------------------------------------------------------------ */
/* Context                                                                   */

async function makeCtx(now: Date, deps: RelayDeps): Promise<{ ctx: Ctx | null; off: string | null }> {
  const env = deps.env ?? process.env;
  const mi = deps.mi ?? getMasterInboxSupabase();
  const os: Os = deps.os ?? osTable;
  const ws = deps.ws ?? (await workspaceId());
  const { settings, missing } = await loadGlobalSettings(os, ws);
  if (missing) return { ctx: null, off: "migration 0035 has not been run" };
  if (!settings.enabled) return { ctx: null, off: "switched off in Settings" };
  const { world, records } = await loadWorld(mi, os);
  const perLead = await perLeadOrError(os);
  if (perLead.error) console.error(`[brokerage-relay] pay per lead couldn't be read, so every reply is held until it can: ${perLead.error}`);
  return {
    ctx: {
      mi, os, ws, env, now, global: settings, world, records, perLead, transport: deps.transport ?? createPostmarkTransport({ env }),
      introTransport: deps.introTransport ?? createIntroTransport({ env, admin: () => mi }),
      // Nicole's mailbox, as the Introduce button finds it (intro-sender.ts), on the conversation's platform.
      introSender: deps.introSender ?? ((platform) => introSenderFor(mi, ws, platform ?? "emailbison", { strict: true })),
      // Loaded only when there's an entry to push: nothing about the hand-off depends on it.
      caps: deps.caps !== undefined ? deps.caps : capsHoldLive(env) ? (await import("@/lib/clients/usage-billing/caps")).relayCapHook() : null,
      pushFub: deps.pushFub ?? (async (portalId, entryId) => (await import("@/lib/tools/master-inbox/integrations/push-pipeline-entry")).pushPipelineEntryToFub(portalId, entryId)),
      introduce: deps.introduce ?? (async (threadId) => (await import("./handoff-introduction-io")).labelIntroduction(ws, threadId)),
      alertSettled: deps.alertSettled ?? (async (threadId) => (await import("../interested-alerts")).interestedAlertSettled(threadId, { ws })),
    },
    off: null,
  };
}

/* ------------------------------------------------------------------------ */
/* The sweep                                                                 */

export interface RelaySweepResult {
  seen: number;
  claimed: number;
  outcomes: Partial<Record<RelayStatus, number>>;
  rechecked: number;
  followUps: number;
  bounced: number;
  off: string | null;
  errors: string[];
}

/** The earliest label a sweep looks at: the window, but never before the switch went on. */
export function sweepSince(now: Date, enabledSince: string | null): string | null {
  if (!enabledSince || !Number.isFinite(Date.parse(enabledSince))) return null;
  const windowStart = now.getTime() - SWEEP_WINDOW_MS;
  return new Date(Math.max(windowStart, Date.parse(enabledSince))).toISOString();
}

let lastBouncePoll = 0;

/** One sweep. Never throws. */
export async function sweepBrokerageRelay(now: Date = new Date(), deps: RelayDeps = {}): Promise<RelaySweepResult> {
  const result: RelaySweepResult = { seen: 0, claimed: 0, outcomes: {}, rechecked: 0, followUps: 0, bounced: 0, off: null, errors: [] };
  const tally = (s: RelayStatus) => (result.outcomes[s] = (result.outcomes[s] ?? 0) + 1);
  if (sweepSwitchedOff(deps.env ?? process.env)) return { ...result, off: "OS_BROKERAGE_RELAY=0" };
  try {
    const { ctx, off } = await makeCtx(now, deps);
    if (!ctx) return { ...result, off };
    const since = sweepSince(now, ctx.global.enabledSince);
    if (!since) return { ...result, off: "no go-live time recorded" };

    // Each step on its own (21 Oct review): one that fails cannot stop the rest — bounce alerts included.
    const failed = (step: string) => (e: unknown) => result.errors.push(`${step}: ${e instanceof Error ? e.message : String(e)}`);

    try {
      // 1. New Interested / Meetings Booked labels.
      const { data: labels, error: labErr } = await ctx.mi.from("labels").select("id, name").eq("workspace_id", ctx.ws);
      if (labErr) throw new Error(`labels: ${labErr.message}`);
      const triggerName = new Map(((labels ?? []) as Row[]).filter((l) => isTriggerLabel(str(l.name))).map((l) => [String(l.id), String(l.name)]));
      if (triggerName.size) {
        // Every label in the window, not a first page: a burst must not hide the labels after it.
        const rows = await readAll(
          (from, to, first) =>
            ctx.mi
              .from("label_assignments")
              .select("target_id, label_id, assigned_at", first ? { count: "exact" } : undefined)
              .eq("workspace_id", ctx.ws)
              .eq("target_type", "thread")
              .in("label_id", [...triggerName.keys()])
              .gte("assigned_at", since)
              .order("assigned_at", { ascending: true })
              .order("target_id", { ascending: true })
              .range(from, to),
          "label_assignments",
          20_000,
        );
        const first = new Map<string, Row>();
        for (const r of rows) if (!first.has(String(r.target_id))) first.set(String(r.target_id), r);
        result.seen = first.size;

        // Conversations already recorded are left alone without a write (one read per 50, not an upsert each minute).
        const recorded = new Set<string>();
        for (const ids of chunks([...first.keys()])) {
          const { data: done, error: dErr } = await ctx.os("os_brokerage_relays").select("thread_id").eq("workspace_id", ctx.ws).in("dedupe_key", ids.map((t) => `handoff:${t}`));
          if (dErr) throw new Error(`os_brokerage_relays: ${dErr.message}`);
          for (const d of (done ?? []) as Row[]) recorded.add(String(d.thread_id));
        }
        const fresh = [...first].filter(([threadId]) => !recorded.has(threadId));
        // A burst (an AI re-label, say) is worked through a slice a minute; the rest stay unclaimed until then.
        if (fresh.length > MAX_NEW_PER_SWEEP) result.errors.push(`${fresh.length - MAX_NEW_PER_SWEEP} new label(s) left for the next sweep`);

        for (const [threadId, a] of fresh.slice(0, MAX_NEW_PER_SWEEP)) {
          const { data: claimed, error: cErr } = await ctx
            .os("os_brokerage_relays")
            .upsert(
              {
                workspace_id: ctx.ws,
                dedupe_key: `handoff:${threadId}`,
                kind: "handoff",
                thread_id: threadId,
                trigger: triggerName.get(String(a.label_id)) ?? "Interested",
                triggered_at: str(a.assigned_at),
                status: "held",
                reason: "evaluating",
                practice: true,
                // Explicit, not left to the column default: the send lock compares it.
                attempts: 0,
                decided_by: "sweep",
                created_at: now.toISOString(),
                updated_at: now.toISOString(),
              },
              { onConflict: "dedupe_key", ignoreDuplicates: true },
            )
            .select("*");
          if (cErr) throw new Error(`os_brokerage_relays: ${cErr.message}`);
          const row = ((claimed ?? []) as Row[])[0];
          if (!row) continue; // handed off already, by this or another sweep
          result.claimed++;
          try {
            tally(await evaluate(ctx, relayRowFrom(row), { by: "sweep" }));
          } catch (e) {
            result.errors.push(`${threadId}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }
    } catch (e) {
      failed("new labels")(e);
    }

    try {
      /*
       * 2. Held ones the sweep can clear by itself (the hour passed, a contact
       * was added, a read failed, an attempt was interrupted). Each is looked at
       * at most every five minutes, least recently looked at first — every
       * check stamps updated_at — so a pile that stays held (a brokerage with
       * nobody to send to) cannot starve the ones behind it.
       */
      const { data: held, error: hErr } = await ctx
        .os("os_brokerage_relays")
        .select("*")
        .eq("workspace_id", ctx.ws)
        .eq("status", "held")
        .in("reason", RECHECK_REASONS)
        .gte("created_at", new Date(now.getTime() - HOLD_MAX_AGE_MS).toISOString())
        .lt("updated_at", new Date(now.getTime() - RECHECK_EVERY_MS).toISOString())
        .order("updated_at", { ascending: true })
        .limit(RECHECK_PER_SWEEP);
      if (hErr) throw new Error(`os_brokerage_relays: ${hErr.message}`);
      for (const r of (held ?? []) as Row[]) {
        result.rechecked++;
        const row = relayRowFrom(r);
        // Held by the cap after a person pressed Send: it goes when the hour allows, without a second press.
        const clicked = row.reason === "hourly_cap_click" && row.decidedBy && row.decidedBy !== "sweep" ? row.decidedBy : null;
        try {
          tally(await evaluate(ctx, row, clicked ? { by: "click", who: clicked } : { by: "sweep" }));
        } catch (e) {
          result.errors.push(`${String(r.thread_id)}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    } catch (e) {
      failed("held re-checks")(e);
    }

    try {
      // 3. Later replies (off unless switched on — plan §7, open).
      if (ctx.global.forwardLaterReplies) result.followUps = await sweepFollowUps(ctx, tally, result.errors);
    } catch (e) {
      failed("later replies")(e);
    }

    try {
      // 4. Bounces of what was really sent.
      result.bounced = await pollBounces(ctx, deps, result.errors);
    } catch (e) {
      failed("bounces")(e);
    }

    try {
      // 5. Agents still to go into a client's Pipeline, after a send that couldn't finish it.
      await sweepPipelineEntries(ctx);
    } catch (e) {
      failed("pipeline entries")(e);
    }
  } catch (e) {
    result.errors.push(e instanceof Error ? e.message : String(e));
  }
  return result;
}

/*
 * Later replies (when switched on). Every hand-off of the last 14 days is
 * read (every page); then ONE query per 50 conversations finds inbound
 * messages newer than what was handed over and not yet relayed, and only
 * those conversations are loaded in full. It used to reload up to 100
 * conversations every minute, and ignore any hand-off past the 100th.
 */
async function sweepFollowUps(ctx: Ctx, tally: (s: RelayStatus) => void, errors: string[]): Promise<number> {
  const windowStart = new Date(ctx.now.getTime() - FOLLOW_UP_WINDOW_MS).toISOString();
  const parents = await readAll(
    (from, to, first) =>
      ctx
        .os("os_brokerage_relays")
        .select("id, thread_id, message_id", first ? { count: "exact" } : undefined)
        .eq("workspace_id", ctx.ws)
        .eq("kind", "handoff")
        .in("status", ["sent", "practice"])
        .gte("decided_at", windowStart)
        .order("id", { ascending: true })
        .range(from, to),
    "os_brokerage_relays",
    20_000,
  );
  if (!parents.length) return 0;

  // Inbound messages of those conversations since the window began, minus the one handed over and anything already relayed.
  const since = new Date(ctx.now.getTime() - FOLLOW_UP_WINDOW_MS - 24 * 60 * 60 * 1000).toISOString();
  const handedIds = new Set(parents.map((p) => str(p.message_id)).filter(Boolean));
  const inbound: Row[] = [];
  for (const ids of chunks([...new Set(parents.map((p) => String(p.thread_id)))])) {
    inbound.push(
      ...(await readAll(
        (from, to, first) =>
          ctx.mi
            .from("messages")
            .select("id, thread_id, sent_at", first ? { count: "exact" } : undefined)
            .in("thread_id", ids)
            .eq("direction", "inbound")
            .gte("sent_at", since)
            .order("id", { ascending: true })
            .range(from, to),
        "messages",
        20_000,
      )),
    );
  }
  const handedAt = new Map(inbound.filter((m) => handedIds.has(String(m.id))).map((m) => [String(m.id), String(m.sent_at)]));
  const candidates = inbound.filter((m) => !handedIds.has(String(m.id)));
  const relayed = new Set<string>();
  for (const ids of chunks(candidates.map((m) => `follow_up:${String(m.id)}`))) {
    const { data, error: fErr } = await ctx.os("os_brokerage_relays").select("message_id").eq("workspace_id", ctx.ws).in("dedupe_key", ids);
    if (fErr) throw new Error(`os_brokerage_relays: ${fErr.message}`);
    for (const r of (data ?? []) as Row[]) relayed.add(String(r.message_id));
  }
  const busy = new Set<string>();
  for (const p of parents) {
    const at = handedAt.get(String(p.message_id));
    const newer = candidates.some((m) => String(m.thread_id) === String(p.thread_id) && !relayed.has(String(m.id)) && (!at || String(m.sent_at) > at));
    if (newer) busy.add(String(p.id));
  }

  let n = 0;
  for (const p of parents.filter((x) => busy.has(String(x.id)))) {
    const facts = await loadThread(ctx.mi, ctx.ws, String(p.thread_id));
    if (!facts) continue;
    const handed = facts.messages.find((m) => m.id === str(p.message_id));
    if (!handed?.sentAt) continue;
    const later = facts.messages.filter((m) => isFromAgent(m, facts.lead) && m.sentAt && m.sentAt > handed.sentAt!);
    for (const m of later) {
      const { data: claimed, error: cErr } = await ctx
        .os("os_brokerage_relays")
        .upsert(
          {
            workspace_id: ctx.ws,
            dedupe_key: `follow_up:${m.id}`,
            kind: "follow_up",
            thread_id: facts.id,
            message_id: m.id,
            parent_id: String(p.id),
            trigger: "later reply",
            triggered_at: m.sentAt,
            status: "held",
            reason: "evaluating",
            practice: true,
            attempts: 0,
            decided_by: "sweep",
            created_at: ctx.now.toISOString(),
            updated_at: ctx.now.toISOString(),
          },
          { onConflict: "dedupe_key", ignoreDuplicates: true },
        )
        .select("*");
      if (cErr) throw new Error(`os_brokerage_relays: ${cErr.message}`);
      const row = ((claimed ?? []) as Row[])[0];
      if (!row) continue;
      n++;
      try {
        tally(await evaluate(ctx, relayRowFrom(row), { by: "sweep" }));
      } catch (e) {
        errors.push(`${facts.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  return n;
}

/*
 * Bounces (plan §4, "an alert if any email bounces"): every ten minutes, only
 * when something was really sent in the last week, read Postmark's bounces
 * and mark the hand-off; the OS bell (os_notifications) carries the alert.
 */
async function pollBounces(ctx: Ctx, deps: RelayDeps, errors: string[]): Promise<number> {
  if (ctx.now.getTime() - lastBouncePoll < BOUNCE_POLL_MS && !deps.bounces) return 0;
  lastBouncePoll = ctx.now.getTime();
  const weekAgo = new Date(ctx.now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const { count, error } = await ctx
    .os("os_brokerage_relays")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", ctx.ws)
    .in("status", ["sent", "bounced"])
    .eq("practice", false)
    .gte("sent_at", weekAgo.toISOString());
  if (error) {
    errors.push(`bounces: ${error.message}`);
    return 0;
  }
  if (!count) return 0;
  const res = await (deps.bounces ?? ((since: Date) => fetchBounces(since, { env: ctx.env })))(weekAgo);
  if (!res.ok) {
    errors.push(`bounces: ${res.error}`);
    return 0;
  }
  // Only real failures and spam reports; an out-of-office or a delay means it arrived.
  const failures = res.bounces.filter((b) => b.MessageID && bounceKind(b.Type) !== "ignore");
  const records = new Map<string, Row>();
  for (const ids of chunks([...new Set(failures.map((b) => b.MessageID))])) {
    const { data, error: rErr } = await ctx.os("os_brokerage_relays").select("*").eq("workspace_id", ctx.ws).in("provider_message_id", ids);
    if (rErr) {
      errors.push(`bounces: ${rErr.message}`);
      return 0;
    }
    for (const r of (data ?? []) as Row[]) records.set(String(r.provider_message_id), r);
  }
  let n = 0;
  for (const b of failures) {
    const rec = records.get(b.MessageID);
    if (!rec) continue;
    // A hand-off can go to several people: each address that failed is recorded (and rung) once.
    const seen = String(rec.error ?? "").toLowerCase();
    if (rec.status === "bounced" && (!b.Email || seen.includes(b.Email.toLowerCase()))) continue;
    const spam = bounceKind(b.Type) === "spam";
    const what = `${b.Type}${b.Email ? ` — ${b.Email}` : ""}${b.Description ? `: ${b.Description}` : ""}`.slice(0, 500);
    const error = rec.status === "bounced" && rec.error ? `${String(rec.error)}; ${what}`.slice(0, 1000) : what;
    {
      // Only a record that is sent becomes bounced.
      const { error: bErr } = await ctx.os("os_brokerage_relays")
        .update({ status: "bounced", bounced_at: str(rec.bounced_at) ?? b.BouncedAt ?? ctx.now.toISOString(), error, updated_at: ctx.now.toISOString() })
        .eq("id", String(rec.id))
        .in("status", ["sent", "bounced"]);
      if (bErr) throw new Error(`os_brokerage_relays: ${bErr.message}`);
    }
    rec.status = "bounced";
    rec.error = error;
    rec.bounced_at = str(rec.bounced_at) ?? b.BouncedAt ?? ctx.now.toISOString();
    const brokerage = str(rec.brokerage_name) ?? "a brokerage";
    await ctx.os("os_notifications").upsert(
      {
        kind: "relay_bounce",
        severity: "warning",
        title: spam ? `A hand-off to ${brokerage} was reported as spam` : `A hand-off to ${brokerage} bounced`,
        body: spam
          ? `${b.Email || "Someone at the brokerage"} reported ${str(rec.agent_name) ?? "an agent"}'s hand-off as spam (${b.Type}). Postmark will not send to that address again. Open the conversation: /inbox/all-email/${String(rec.thread_id)}`
          : `${str(rec.agent_name) ?? "An agent"}'s reply did not reach ${b.Email || "the brokerage"} (${b.Type}). Open the conversation: /inbox/all-email/${String(rec.thread_id)}`,
        os_client_id: str(rec.os_client_id),
        ref: `relay_bounce:${b.ID}`,
      },
      { onConflict: "ref", ignoreDuplicates: true },
    );
    n++;
  }
  return n;
}

/* ------------------------------------------------------------------------ */
/* A person's actions                                                        */

export class RelayActionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * The one button on a conversation. What it does follows what it SAID, which
 * follows the record's state (brokerage-relay-strip.tsx):
 *
 *   ready              "Send to brokerage"  → send (every check re-run first)
 *   failed/send_failed "Try again"          → send again (Postmark refused it outright)
 *   held               "Check again"        → re-run the checks as the sweep
 *                                              would: in one-click mode that
 *                                              PREPARES it; it never sends
 *
 * A press never sends in a mode the person was not shown: a hand-off
 * prepared in practice that would now go live is prepared again, and `notice`
 * says so (relay.ts evaluate).
 */
export async function sendToBrokerage(
  relayId: string,
  threadId: string,
  who: string,
  deps: RelayDeps = {},
  now = new Date(),
): Promise<RelayRecordView & { notice: string | null }> {
  const { ctx, off } = await makeCtx(now, deps);
  if (!ctx) throw new RelayActionError(`The brokerage hand-off is off (${off}).`, 409);
  const { data, error } = await ctx.os("os_brokerage_relays").select("*").eq("workspace_id", ctx.ws).eq("id", relayId).eq("thread_id", threadId).maybeSingle();
  if (error) throw new RelayActionError(error.message, 502);
  if (!data) throw new RelayActionError("No such hand-off on this conversation.", 404);
  const rec = relayRowFrom(data as Row);
  if (rec.status === "held" && rec.reason === "over_cap") return releaseOverCap(ctx, rec, data as Row, who, deps);
  const send = rec.status === "ready" || (rec.status === "failed" && rec.reason === "send_failed");
  if (!send && rec.status !== "held") {
    throw new RelayActionError(
      rec.status === "failed"
        ? rec.delivery === "introduction"
          ? "EmailBison may have sent this one — check Nicole's sent mail in EmailBison before introducing again."
          : "Postmark may have sent this one — check Postmark's activity before sending it again."
        : `This ${rec.delivery === "introduction" ? "introduction" : "hand-off"} is already ${rec.status}.`,
      409,
    );
  }
  await evaluate(ctx, rec, send ? { by: "click", who } : { by: "check", who });
  const { data: after } = await ctx.os("os_brokerage_relays").select("*").eq("id", relayId).maybeSingle();
  const view = recordView((after ?? data) as Row);
  let notice: string | null = null;
  if (send && view.status === "ready") {
    const button = view.delivery === "introduction" ? "Send introduction" : "Send to brokerage";
    notice = rec.delivery !== null && view.delivery !== rec.delivery
      ? `This client's billing changed since this was prepared, so it has been prepared again as ${view.delivery === "introduction" ? "an introduction from Nicole" : "a hand-off"} — nothing was sent. Read it, then press ${button} again.`
      : view.practice
        ? "Sending is back in practice since this was prepared — it has been prepared again. Press again to record it as practice."
        : `This was prepared in practice, and sending is now live — nothing was sent. Press ${button} again to send it for real.`;
  } else if (view.status === "sending" && rec.status !== "sending") {
    notice = view.delivery === "introduction" ? "Someone else is sending this introduction right now." : "Someone else is sending this hand-off right now.";
  }
  return { ...view, notice };
}

/** A held reply's label while it waits. Any other is someone's decision about the agent, and is never written over. */
const RELEASABLE_LABELS = new Set(["keep warm", "interested", "meetings booked"]);

/*
 * A reply held over a client's cap, a person choosing to send it: refused while the cap is still reached, and refused
 * if anything has changed that means it shouldn't go. It goes back to Interested, every other check runs again, and it
 * becomes a lead from the moment it really goes.
 *
 * It starts a new record of its own age (created_at), since a reply can wait in Keep Warm for weeks and the seven-day
 * limit is about hand-offs nobody decided on. The label's own time is kept, so it is still judged by when it was marked.
 */
async function releaseOverCap(ctx: Ctx, rec: RelayRow, row: Row, who: string, deps: RelayDeps): Promise<RelayRecordView & { notice: string | null }> {
  const osClientId = str(row.os_client_id);
  if (!osClientId) throw new RelayActionError("This hand-off has no client on it.", 409);
  const caps = ctx.caps ?? (deps.caps !== undefined ? deps.caps : (await import("@/lib/clients/usage-billing/caps")).relayCapHook());
  if (!caps) throw new RelayActionError("Lead caps are off, so this can't be released.", 409);
  let facts: ThreadFacts | null;
  try {
    facts = await loadThread(ctx.mi, ctx.ws, rec.threadId);
  } catch (e) {
    throw new RelayActionError(`The conversation couldn't be read, so nothing was sent: ${e instanceof Error ? e.message : String(e)}`, 502);
  }
  if (!facts) throw new RelayActionError("This conversation is gone, so nothing was sent.", 409);
  // Not "put it back": swapping the label would delete the client's Pipeline entry, and the next press would email them again.
  if (hasIntroductionLabel(facts.labels)) throw new RelayActionError("This agent has already been introduced, so this wasn't sent.", 409);
  const relabelled = facts.labels.find((l) => !RELEASABLE_LABELS.has(l.trim().toLowerCase()));
  if (relabelled) throw new RelayActionError(`This conversation is now labelled ${relabelled}, so it wasn't sent. Put it back in Keep Warm first if it should go.`, 409);
  const lead = facts.lead;
  const heldSince = Date.parse(rec.triggeredAt ?? rec.createdAt ?? "");
  if (facts.messages.some((m) => isFromAgent(m, lead) && m.sentAt && Date.parse(m.sentAt) > heldSince && looksLikeOptOut(replyText(m)))) {
    throw new RelayActionError("The agent has asked to be removed since this was held, so it wasn't sent.", 409);
  }
  const client = ctx.records.get(osClientId);
  if (!client || !isActiveStatus(client.status) || client.blocked) {
    throw new RelayActionError(`${client?.name ?? "This client"} isn't receiving hand-offs right now, so this wasn't sent.`, 409);
  }
  // A held reply is a pay-per-lead one (the caps are per lead): unknown, or no longer on it, is never "yes".
  if (ctx.perLead.error) throw new RelayActionError(`Pay per lead couldn't be checked, so nothing was sent: ${ctx.perLead.error}`, 502);
  if (!ctx.perLead.ids.has(osClientId)) {
    throw new RelayActionError(`${client.name} isn't on pay per lead any more, so its introductions go from Nicole. Nothing was sent — introduce this agent with Introduce.`, 409);
  }
  const agentEmail = agentEmailOf(lead, null);
  const recipients = planRecipients(client.relay, introClientFromRow(client.row, client.name), facts.campaignName, agentEmail ? [agentEmail] : []).recipients;
  if (deliveryMode(ctx.global, client.relay, liveSendAllowed(ctx.env), liveOnlyDomains(ctx.env) !== null, true) !== "live" || !withinLiveFence(recipients.map((r) => r.email), ctx.env)) {
    throw new RelayActionError("Hand-offs to this client are in practice right now, so this can't be sent yet.", 409);
  }
  let refused: string | null;
  try {
    refused = await caps.roomFor({ osClientId, now: ctx.now });
  } catch (e) {
    throw new RelayActionError(`The cap couldn't be read, so nothing was sent: ${e instanceof Error ? e.message : String(e)}`, 502);
  }
  if (refused) throw new RelayActionError(refused, 409);
  try {
    // A meeting stays a meeting: it goes, and billing goes by its first being marked Interested, not by the label now.
    if (!facts.labels.some((l) => l.trim().toLowerCase() === "meetings booked")) await caps.backToInterested({ threadId: rec.threadId, workspaceId: ctx.ws });
  } catch (e) {
    throw new RelayActionError(`It couldn't be moved back to Interested, so nothing was sent: ${e instanceof Error ? e.message : String(e)}`, 502);
  }
  try {
    await caps.markReleased({ threadId: rec.threadId, who, now: ctx.now });
  } catch (e) {
    throw new RelayActionError(`The release couldn't be recorded, so nothing was sent: ${e instanceof Error ? e.message : String(e)}`, 502);
  }
  const stamped = { reason: "evaluating", practice: false, created_at: ctx.now.toISOString(), decided_by: who, decided_at: ctx.now.toISOString() };
  if (!(await decide(ctx, rec, { ...stamped, status: "held" }))) throw new RelayActionError("Someone else changed this hand-off just now. Look again before sending.", 409);
  await evaluate(ctx, { ...rec, reason: "evaluating", createdAt: stamped.created_at }, { by: "click", who, release: true });
  const { data: after } = await ctx.os("os_brokerage_relays").select("*").eq("id", rec.id).maybeSingle();
  const view = recordView((after ?? row) as Row);
  return { ...view, notice: view.status === "ready" ? "Sending changed while this was being sent, so nothing went. It has been prepared again: press Send to brokerage." : null };
}

/**
 * The team's answer for a held campaign: which brokerage it belongs to, or
 * "not a brokerage campaign". Saved for the campaign (so its next replies
 * place themselves), then the conversations held on it are checked again.
 */
export async function assignCampaign(
  input: { platform: string; campaignId: string; campaignName: string | null; osClientId: string | null; ignore: boolean },
  who: string,
  deps: RelayDeps = {},
  now = new Date(),
): Promise<{ rechecked: number; outcomes: Partial<Record<RelayStatus, number>>; queued?: number }> {
  if (!input.platform || !input.campaignId) throw new RelayActionError("platform and campaignId are required.");
  if (!input.ignore && !input.osClientId) throw new RelayActionError("Choose a brokerage, or mark the campaign as not a brokerage campaign.");
  const os: Os = deps.os ?? osTable;
  if (!input.ignore) {
    const { data } = await os("os_clients").select("id").eq("id", input.osClientId!).maybeSingle();
    if (!data) throw new RelayActionError("No such client.", 404);
  }
  const { error } = await os("os_relay_campaigns").upsert(
    {
      platform: input.platform,
      campaign_id: input.campaignId,
      campaign_name: input.campaignName,
      os_client_id: input.ignore ? null : input.osClientId,
      ignored: input.ignore,
      decided_by: who,
      decided_at: now.toISOString(),
    },
    { onConflict: "platform,campaign_id" },
  );
  if (error) throw new RelayActionError(error.message, 502);

  const { ctx } = await makeCtx(now, { ...deps, os });
  const outcomes: Partial<Record<RelayStatus, number>> = {};
  if (!ctx) return { rechecked: 0, outcomes };
  let held: Row[];
  try {
    held = await readAll(
      (from, to, first) =>
        ctx
          .os("os_brokerage_relays")
          .select("*", first ? { count: "exact" } : undefined)
          .eq("workspace_id", ctx.ws)
          .eq("status", "held")
          .eq("platform", input.platform)
          .eq("campaign_id", input.campaignId)
          .in("reason", CAMPAIGN_REASONS)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      "os_brokerage_relays",
      20_000,
    );
  } catch (e) {
    throw new RelayActionError(`Saved, but the conversations held on it could not be read: ${e instanceof Error ? e.message : String(e)}`, 502);
  }
  // Checked now, up to a request's worth; the rest are handed to the sweep (it re-checks "evaluating").
  const now50 = held.slice(0, ASSIGN_INLINE);
  for (const ids of chunks(held.slice(ASSIGN_INLINE).map((r) => String(r.id)))) {
    const { error: qErr } = await ctx.os("os_brokerage_relays").update({ reason: "evaluating", updated_at: new Date(0).toISOString() }).in("id", ids).eq("status", "held");
    if (qErr) throw new RelayActionError(`Saved, but could not queue the rest: ${qErr.message}`, 502);
  }
  let rechecked = 0;
  for (const r of now50) {
    rechecked++;
    const s = await evaluate(ctx, relayRowFrom(r), { by: "assign", who });
    outcomes[s] = (outcomes[s] ?? 0) + 1;
  }
  return { rechecked, outcomes, queued: Math.max(0, held.length - ASSIGN_INLINE) };
}

/**
 * A TEST send to our own address (test-send.ts; user, 20 Oct: "test this
 * properly with our own email address like admin@outreachify.io. no testing
 * with clients"). No relayId: a sample with made-up words. A relayId: a copy
 * of that prepared hand-off's email, as a test.
 *
 * Reads only: the hand-off is not changed, no agent's slot is taken, no cap
 * is counted. Needs the Postmark token, never OS_BROKERAGE_RELAY_LIVE_SEND.
 */
/*
 * The hand-off's test address(es) (test-send.ts; migration 0040). Read apart
 * from the switches, so a settings row or column that is not there yet only
 * means "the fixed address", never a failed page.
 */
export async function loadTestRecipients(os: Os, ws: string): Promise<{ list: string[]; ready: boolean }> {
  const { data, error } = await os("os_relay_settings").select("test_recipients").eq("workspace_id", ws).maybeSingle();
  if (error) return { list: [...TEST_RECIPIENTS], ready: false };
  const saved = Array.isArray((data as Row | null)?.test_recipients) ? ((data as Row).test_recipients as unknown[]).filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  return { list: saved.length ? saved.map((x) => x.trim().toLowerCase()) : [...TEST_RECIPIENTS], ready: !!data };
}

/** Who a test may go to, as of now: active Team access people; and every brokerage contact address, which it may never go to. */
async function testContext(os: Os): Promise<TestAddressContext> {
  const { data, error } = await os("os_users").select("email, is_active");
  if (error) throw new RelayActionError(`Team access could not be read: ${error.message}`, 502);
  const team = new Set(((data ?? []) as Row[]).filter((u) => u.is_active !== false).map((u) => String(u.email ?? "").trim().toLowerCase()).filter(Boolean));
  const brokerage = new Set<string>();
  for (const r of await loadClientRows(os)) {
    const intro = introClientFromRow(r, String(r.name ?? ""));
    for (const e of [intro.contactEmail, ...(intro.extraContacts ?? []).map((c) => c.email), brokerageFromJson(r.relay_settings).address]) {
      const k = String(e ?? "").trim().toLowerCase();
      if (k) brokerage.add(k);
    }
  }
  return { team, brokerage };
}

/** Saves the hand-off's test address(es) (admins). Writes only os_relay_settings.test_recipients — never the switches or their version. */
export async function saveTestRecipients(raw: unknown, who: string, deps: RelayDeps = {}): Promise<string[]> {
  const os: Os = deps.os ?? osTable;
  const ws = deps.ws ?? (await workspaceId());
  const parsed = parseTestRecipients(raw, await testContext(os));
  if ("error" in parsed) throw new RelayActionError(parsed.error, 400);
  const { data, error } = await os("os_relay_settings").update({ test_recipients: parsed.list }).eq("workspace_id", ws).select("workspace_id");
  if (error) throw new RelayActionError(/test_recipients/.test(error.message) ? "Run migration 0040 first — the place to keep the test address is not there yet." : error.message, /test_recipients/.test(error.message) ? 409 : 502);
  if (!((data ?? []) as Row[]).length) throw new RelayActionError("Switch the hand-off on once first — its settings are not there yet.", 409);
  console.log(`[brokerage-relay] ${who} set the test address(es) to ${parsed.list.join(", ")}`);
  return parsed.list;
}

export async function sendRelayTest(relayId: string | null, who: string, deps: RelayDeps = {}): Promise<{ to: string; messageId: string; kind: "sample" | "copy"; notSent?: string }> {
  const env = deps.env ?? process.env;
  if (!postmarkToken(env)) throw new RelayActionError("The Postmark token is not set on this server, so a test cannot be sent.", 409);
  const os: Os = deps.os ?? osTable;
  const ws = deps.ws ?? (await workspaceId());
  // The saved test address(es), checked again now — someone may have left Team access, or become a brokerage contact, since.
  const saved = await loadTestRecipients(os, ws);
  const ctx = saved.list.some((a) => !TEST_RECIPIENTS.includes(a)) ? await testContext(os) : null;
  const toList = ctx ? saved.list.filter((a) => testAddressRefusal(a, ctx) === null) : saved.list;
  if (!toList.length) throw new RelayActionError(`None of the test addresses can be used now (${saved.list.join(", ")}) — set another on this page.`, 409);
  let base: Pick<RelayEmail, "fromName" | "fromAddress" | "from" | "subject" | "textBody" | "htmlBody"> | null = null;
  let note: Parameters<typeof asTest>[2] | null = null;
  if (relayId) {
    const { data, error } = await os("os_brokerage_relays").select("*").eq("workspace_id", ws).eq("id", relayId).maybeSingle();
    if (error) throw new RelayActionError(error.message, 502);
    if (!data) throw new RelayActionError("No such hand-off.", 404);
    const r = data as Row;
    const subject = str(r.subject), text = str(r.text_body), html = str(r.html_body);
    if (!subject || !text || !html) throw new RelayActionError("This hand-off has no prepared email — only one that was prepared or practised can be sent as a test.", 409);
    // Through Postmark, a copy of Nicole's introduction would come from somewhere she never sends from: View email shows it exactly.
    if (storedDelivery(r.from_address) === "introduction") throw new RelayActionError("This is an introduction from Nicole, which goes through EmailBison, not Postmark — View email shows it exactly as it would go.", 409);
    const fromName = cleanDisplayName(str(r.from_name)) || "An agent via BrokerStaffer";
    const fromAddr = str(r.from_address) ?? fromAddress(env);
    base = { fromName, fromAddress: fromAddr, from: `"${fromName}" <${fromAddr}>`, subject, textBody: text, htmlBody: html };
    note = { intended: recordView(r).recipients, agentReplyTo: str(r.reply_to), source: "A copy of a prepared hand-off." };
  }
  // One email per test address, each to that address alone (the transport refuses anything else).
  const sent: string[] = [];
  let messageId = "";
  let failure: string | null = null;
  for (const to of toList) {
    if (!takeTestSend()) { failure = `Today's ${TEST_DAILY_CAP} test sends have been used. It resets tomorrow.`; break; }
    const email = base && note ? asTest(base, to, note) : sampleEmail(fromAddress(env), to);
    const res = await sendTest(email, { env, fetch: deps.testFetch, allowed: toList });
    if (!res.ok) { failure = res.error; if (!sent.length) throw new RelayActionError(res.error, res.definite ? 409 : 502); break; }
    sent.push(to);
    messageId ||= res.messageId;
    console.log(`[brokerage-relay] TEST ${relayId ? `copy of ${relayId}` : "sample"} sent to ${to} by ${who} (Postmark ${res.messageId})`);
  }
  if (!sent.length) throw new RelayActionError(failure ?? "Nothing was sent.", 429);
  return { to: sent.join(", "), messageId, kind: relayId ? "copy" : "sample", ...(failure ? { notSent: `${toList.filter((a) => !sent.includes(a)).join(", ")}: ${failure}` } : {}) };
}

/**
 * One hand-off's email, exactly as it was prepared — what would go (or went)
 * to the brokerage (23 Oct, the user: "we need full transparency so that we can
 * check each and everything in practice mode"). Read from the record the
 * sweep stored, never rebuilt, so it is the very email the send would use:
 * the From, To and Reply-To headers Postmark would be given (postmark.ts
 * postmarkPayload builds them the same way), the subject, both bodies and the
 * extra headers. Reads only.
 */
export interface RelayEmailView {
  record: RelayRecordView & { threadId: string | null; agentName: string | null; agentEmail: string | null };
  /** False when nothing was prepared (held or skipped before an email was built). */
  prepared: boolean;
  email: {
    from: string;
    to: Array<{ name: string | null; email: string; header: string }>;
    /** An introduction's Cc: Nicole's standing copy and the client's people. Empty for a hand-off. */
    cc: Array<{ name: string | null; email: string; header: string }>;
    replyTo: string | null;
    subject: string;
    textBody: string;
    htmlBody: string;
    headers: Array<{ Name: string; Value: string }>;
  } | null;
  /** A hand-off (Postmark) or an introduction from Nicole (EmailBison). */
  delivery: "handoff" | "introduction";
  /** How Postmark would be asked to send it (a hand-off only). */
  postmark: { stream: string; trackOpens: false; trackLinks: "None"; tag: string };
  /** Whether THIS server could send for real at all (each env switch) — never the token. */
  server: { liveSendAllowed: boolean; introLiveSendAllowed: boolean };
  providerMessageId: string | null;
}

export async function relayEmailView(relayId: string, deps: RelayDeps = {}): Promise<RelayEmailView> {
  const env = deps.env ?? process.env;
  const os: Os = deps.os ?? osTable;
  const ws = deps.ws ?? (await workspaceId());
  const { data, error } = await os("os_brokerage_relays").select("*").eq("workspace_id", ws).eq("id", relayId).maybeSingle();
  if (error) throw new RelayActionError(error.message, 502);
  if (!data) throw new RelayActionError("No such hand-off.", 404);
  const r = data as Row;
  const view = recordView(r);
  const subject = str(r.subject), text = str(r.text_body), html = str(r.html_body);
  const prepared = !!(subject && text && html && view.recipients.length);
  const intro = view.delivery === "introduction";
  const fromName = cleanDisplayName(str(r.from_name)) || (intro ? "" : "An agent via BrokerStaffer");
  const fromAddr = str(r.from_address) ?? fromAddress(env);
  const withHeader = (x: { name: string | null; email: string }) => ({ ...x, header: addressHeader(x.name, x.email) });
  const headers = Array.isArray(r.headers)
    ? (r.headers as unknown[]).filter((h): h is { Name: string; Value: string } => !!h && typeof (h as Row).Name === "string" && typeof (h as Row).Value === "string")
    : [];
  return {
    record: { ...view, threadId: str(r.thread_id), agentName: str(r.agent_name), agentEmail: str(r.agent_email) },
    prepared,
    email: prepared
      ? {
          from: addressHeader(fromName, fromAddr),
          to: intro ? (view.to ? [withHeader(view.to)] : []) : view.recipients.map(withHeader),
          cc: intro ? view.copied.map(withHeader) : [],
          replyTo: str(r.reply_to),
          subject: subject!,
          textBody: text!,
          htmlBody: html!,
          headers,
        }
      : null,
    delivery: view.delivery,
    postmark: { stream: messageStream(env), trackOpens: false, trackLinks: "None", tag: "brokerage-relay" },
    server: { liveSendAllowed: liveSendAllowed(env), introLiveSendAllowed: introLiveSendAllowed(env) },
    providerMessageId: str(r.provider_message_id),
  };
}

/** The global switches (admins). Switching on records when, so nothing labelled earlier is relayed. */
export async function saveGlobalSettings(body: unknown, who: string, deps: RelayDeps = {}, now = new Date()): Promise<GlobalRelaySettings> {
  const os: Os = deps.os ?? osTable;
  const ws = deps.ws ?? (await workspaceId());
  const { settings, missing } = await loadGlobalSettings(os, ws);
  if (missing) throw new RelayActionError("Run migration 0035 first — the relay's tables are not there yet.", 409);
  let patch;
  try {
    patch = parseGlobalPatch(body);
  } catch (e) {
    throw new RelayActionError(e instanceof RelaySettingsError ? e.message : "Invalid settings.");
  }
  const row = globalToRow(ws, settings, patch, who, now);
  /*
   * A tab opened earlier must not undo a newer change — the kill switch,
   * practice back on (21 Oct review). The page says which version it saw
   * (ifUpdatedAt) and sends only what it changed; the write is conditional
   * on that version, so two saves at once cannot both win.
   */
  const b = body as Record<string, unknown>;
  if ("ifUpdatedAt" in b) {
    if ((b.ifUpdatedAt ?? null) !== settings.updatedAt) throw new RelayActionError(STALE_SETTINGS, 409);
    if (settings.present) {
      const q = os("os_relay_settings").update(row).eq("workspace_id", ws);
      const { data, error } = await (settings.updatedAt ? q.eq("updated_at", settings.updatedAt) : q.is("updated_at", null)).select("workspace_id");
      if (error) throw new RelayActionError(error.message, 502);
      if (!((data ?? []) as Row[]).length) throw new RelayActionError(STALE_SETTINGS, 409);
      return globalFromRow(row);
    }
  }
  const { error } = await os("os_relay_settings").upsert(row, { onConflict: "workspace_id" });
  if (error) throw new RelayActionError(error.message, 502);
  return globalFromRow(row);
}

const STALE_SETTINGS = "These settings were changed by someone else since this page was opened — nothing was saved. The page now shows the newest; make your change again.";

/** The brokerage settings a page loaded (ifRelay) are still the stored ones. */
function sameRelay(stored: BrokerageRelaySettings, seen: unknown): boolean {
  if (!seen || typeof seen !== "object") return false;
  const o = seen as Record<string, unknown>;
  return stored.enabled === o.enabled && (stored.mode ?? null) === (o.mode ?? null) && stored.recipients === o.recipients && (stored.address ?? null) === (o.address ?? null) && (stored.hourlyCap ?? null) === (o.hourlyCap ?? null) && (stored.live ?? null) === (o.live ?? null);
}

/** One brokerage's switch, recipients, cap, mode and pipeline entry (admins). Writes os_clients only. */
export async function saveBrokerageSettings(osClientId: string, body: unknown, deps: RelayDeps = {}): Promise<{ relay: BrokerageRelaySettings; pipelineEntry: PipelineEntry }> {
  const os: Os = deps.os ?? osTable;
  const read = await os("os_clients").select("id, name, relay_settings").eq("id", osClientId).maybeSingle();
  if (read.error) {
    if (read.error.message.includes("relay_settings")) throw new RelayActionError("Run migration 0035 first.", 409);
    throw new RelayActionError(read.error.message, 502);
  }
  if (!read.data) throw new RelayActionError("No such client.", 404);
  const stored = brokerageFromJson((read.data as Row).relay_settings);
  // As for the switches: a page that loaded other settings than these saves nothing (21 Oct review).
  if (body && typeof body === "object" && "ifRelay" in body && !sameRelay(stored, (body as Row).ifRelay)) throw new RelayActionError(STALE_SETTINGS, 409);
  let parsed;
  try {
    parsed = parseBrokeragePatch(body, stored);
  } catch (e) {
    throw new RelayActionError(e instanceof RelaySettingsError ? e.message : "Invalid settings.");
  }
  /*
   * Any client can be switched on (1 Dec): what it gets follows its billing, not this switch — pay per lead the hand-off,
   * everyone else the introduction from Nicole (introduction.ts). (30 Nov to 1 Dec only pay per lead could.)
   */
  const patch: Row = { relay_settings: brokerageToJson(parsed.settings) };
  if (parsed.pipelineEntry) patch.pipeline_entry = parsed.pipelineEntry;
  const { error } = await os("os_clients").update(patch).eq("id", osClientId);
  if (error) {
    if (error.message.includes("pipeline_entry")) throw new RelayActionError("Run migration 0036 first — the pipeline-entry setting is not there yet.", 409);
    throw new RelayActionError(error.message, 502);
  }
  let pipelineEntry: PipelineEntry = parsed.pipelineEntry ?? "introduction";
  if (!parsed.pipelineEntry) {
    const { data } = await os("os_clients").select("pipeline_entry").eq("id", osClientId).maybeSingle();
    pipelineEntry = pipelineEntryFrom((data as Row | null)?.pipeline_entry);
  }
  return { relay: parsed.settings, pipelineEntry };
}

/* ------------------------------------------------------------------------ */
/* What the screens read                                                     */

/** Every hand-off on one conversation, newest first. Reads only. */
export async function threadRelays(threadId: string, deps: RelayDeps = {}): Promise<{ available: boolean; records: RelayRecordView[] }> {
  const os: Os = deps.os ?? osTable;
  const ws = deps.ws ?? (await workspaceId());
  const { data, error } = await os("os_brokerage_relays").select("*").eq("workspace_id", ws).eq("thread_id", threadId).order("created_at", { ascending: false }).limit(20);
  if (error) {
    if (missingTable(error.message, "os_brokerage_relays")) return { available: false, records: [] };
    throw new Error(error.message);
  }
  return { available: true, records: ((data ?? []) as Row[]).map(recordView) };
}

export interface BrokerageRow {
  id: string;
  name: string;
  status: string | null;
  /** On pay per lead: it gets the hand-off; otherwise the introduction from Nicole (1 Dec). Null: it couldn't be read. */
  perLead: boolean | null;
  relay: BrokerageRelaySettings;
  pipelineEntry: PipelineEntry;
  contacts: number;
  contactsWithEmail: number;
}

export interface HeldCampaign {
  platform: string;
  campaignId: string;
  campaignName: string | null;
  reason: string;
  detail: string | null;
  conversations: number;
  oldest: string | null;
  threadIds: string[];
}

export interface RelayOverview {
  available: boolean;
  settings: GlobalRelaySettings;
  /**
   * liveOnly: the pilot fence's domains while OS_BROKERAGE_RELAY_LIVE_ONLY is set (gate.ts), else null. introLiveSendAllowed:
   * OS_AUTO_INTRO_LIVE_SEND, the server's switch for introductions from Nicole; introFrom: the address they go from.
   */
  server: { liveSendAllowed: boolean; tokenSet: boolean; fromAddress: string; liveOnly: string[] | null; introLiveSendAllowed: boolean; introFrom: string };
  brokerages: BrokerageRow[];
  held: HeldCampaign[];
  recent: Array<RelayRecordView & { threadId: string; agentName: string | null }>;
  /** Where tests go (test-send.ts); ready = the place to keep them exists (migration 0040) and the settings row is there. */
  tests: { recipients: string[]; ready: boolean };
  /** The server's time when this was read — the screen dates its lines against it, never against the browser's clock. */
  now: string;
}

/** Everything the Settings tab shows. Reads only; never prints the token, only whether one is set. */
export async function relayOverview(deps: RelayDeps = {}, at = new Date()): Promise<RelayOverview> {
  const env = deps.env ?? process.env;
  const os: Os = deps.os ?? osTable;
  const ws = deps.ws ?? (await workspaceId());
  const now = at.toISOString();
  const server = {
    liveSendAllowed: liveSendAllowed(env), tokenSet: postmarkToken(env) !== null, fromAddress: fromAddress(env), liveOnly: liveOnlyDomains(env),
    introLiveSendAllowed: introLiveSendAllowed(env), introFrom: introSenderEmail(),
  };
  const { settings, missing } = await loadGlobalSettings(os, ws);
  const tests = await loadTestRecipients(os, ws).then((t) => ({ recipients: t.list, ready: t.ready }));
  if (missing) return { available: false, settings, server, brokerages: [], held: [], recent: [], tests, now };

  const rows = await loadClientRows(os);
  const perLead = await perLeadOrError(os);
  const brokerages: BrokerageRow[] = rows
    .map((r) => {
      const intro = introClientFromRow(r, String(r.name ?? ""));
      const people = [
        { name: intro.contactName, role: intro.contactRole, email: intro.contactEmail },
        ...(intro.extraContacts ?? []),
      ].filter((c) => (c.name ?? "").trim() && (c.role ?? "").trim());
      return {
        id: String(r.id),
        name: String(r.name ?? ""),
        status: str(r.status),
        perLead: perLead.error ? null : perLead.ids.has(String(r.id)),
        relay: brokerageFromJson(r.relay_settings),
        pipelineEntry: pipelineEntryFrom(r.pipeline_entry),
        contacts: people.length,
        contactsWithEmail: people.filter((c) => (c.email ?? "").includes("@")).length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  // Every held conversation, so the counts per campaign are the real ones.
  const heldRows = await readAll(
    (from, to, first) =>
      os("os_brokerage_relays")
        .select("id, platform, campaign_id, campaign_name, reason, detail, created_at, thread_id", first ? { count: "exact" } : undefined)
        .eq("workspace_id", ws)
        .eq("status", "held")
        .in("reason", CAMPAIGN_REASONS)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    "os_brokerage_relays",
    20_000,
  );
  const byCampaign = new Map<string, HeldCampaign>();
  for (const r of heldRows) {
    const k = `${str(r.platform) ?? "unknown"}|${str(r.campaign_id) ?? ""}`;
    const g = byCampaign.get(k) ?? {
      platform: str(r.platform) ?? "unknown",
      campaignId: str(r.campaign_id) ?? "",
      campaignName: str(r.campaign_name),
      reason: String(r.reason),
      detail: str(r.detail),
      conversations: 0,
      oldest: str(r.created_at),
      threadIds: [],
    };
    g.conversations++;
    g.threadIds.push(String(r.thread_id));
    byCampaign.set(k, g);
  }

  // The newest 100 — a log, labelled "Recent" on the screen, not a count of anything.
  const { data: recentRows, error: recentErr } = await os("os_brokerage_relays").select("*").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(100);
  if (recentErr) throw new Error(`os_brokerage_relays: ${recentErr.message}`);
  return {
    available: true,
    settings,
    server,
    brokerages,
    held: [...byCampaign.values()],
    recent: ((recentRows ?? []) as Row[]).map((r) => ({ ...recordView(r), threadId: String(r.thread_id), agentName: str(r.agent_name) })),
    tests,
    now,
  };
}
