import "server-only";

import { pauseCampaigns } from "./analytics-direct";
import { getAnalyticsSupabase } from "@/lib/tools/analytics/supabase";
import { optionalEnv } from "@/lib/env";
import { osTable } from "./os-db";
import { keyOf } from "./roster";

/*
 * Pausing a client's campaigns when they pause or churn.
 *
 * §21 steps 8 and 9 say "every relevant system reflects the paused state" and
 * never say whether campaigns are one of them. They are, by decision: a client
 * marked paused or churned has their campaigns PAUSED, and never deleted.
 *
 * Until now nothing happened at all -- a churned client's campaigns kept
 * running unless somebody stopped them by hand. Measured before this shipped:
 * 49 campaigns platform-wide could still send, and NONE of them belonged to a
 * paused or churned client, so the rule was being followed by hand. This makes
 * it hold on its own; it is not fixing a current leak.
 *
 * ---------------------------------------------------------------------------
 * PAUSE ONLY. THE WORD IS A LITERAL, NOT A VARIABLE.
 *
 * Analytics' action endpoint also accepts `resume` and `archive`. This module
 * sends the string "pause" and nothing else, written inline at the call site so
 * no future refactor can make the action configurable and have a caller pass
 * something destructive. There is no delete action in that endpoint at all,
 * which is one fewer thing to get wrong.
 *
 * Reactivation deliberately does NOT resume. Resuming does not restore a
 * previous state -- on EmailBison it QUEUES the campaign to send -- so a client
 * coming back would start emailing everyone still attached to their campaigns,
 * without anyone choosing to. Bringing campaigns back is a decision a person
 * makes, one campaign at a time, in Analytics.
 *
 * ---------------------------------------------------------------------------
 * ONLY WHAT CAN ACTUALLY SEND
 *
 * PAUSABLE mirrors `canApply("pause", ...)` in
 *   Corofy/Analytics Dashboard/src/lib/campaigns/status.ts
 * and must stay in step with it. Pausing a draft, a completed or an archived
 * campaign is a no-op that EmailBison may reject outright, so those are skipped
 * with a reason rather than sent and counted as failures. The test below is the
 * contract between the two copies.
 *
 * EVERY PORTAL'S CAMPAIGNS. The client's Analytics rows are resolved through
 * its stored link AND its name AND its aliases -- a client working two markets
 * has two Analytics rows, and pausing only the linked one would leave the other
 * market sending. By name alone, a client renamed in the OS paused nothing and
 * reported "no campaigns" (audit, 23 Nov); a row linked to ANOTHER client is
 * never paused for this one.
 */

/** Mirrors Analytics' canApply("pause", status). Keep in step. */
export const PAUSABLE_STATUSES = ["active", "queued", "launching"] as const;

export type CampaignPlatform = "emailbison" | "instantly";

export interface CampaignRow {
  platform: CampaignPlatform;
  id: string;
  name: string;
  /** Already lower-cased and, for Instantly, already turned into a word. */
  status: string;
}

export interface PausePlan {
  /** Campaigns that can still send, and will be paused. */
  pausable: CampaignRow[];
  /** Everything else, each with the reason it was left alone. */
  skipped: { campaign: CampaignRow; reason: string }[];
}

/*
 * Analytics' own integer mapping for Instantly campaign status.
 *
 * Guarded against coercion, which a plain `Number(code)` gets wrong in the most
 * misleading way possible: Number(null), Number("") and Number(false) are all
 * 0, so a NULL status would have been reported as "draft" -- a confident,
 * plausible answer about a campaign whose state we do not actually know.
 * Analytics' own copy takes a `number` and never sees null; this one reads
 * straight from the database, where the column can be null.
 *
 * Anything that is not an integer 0-3 is "error", which is not pausable.
 */
export function instantlyStatusWord(code: unknown): string {
  if (typeof code !== "number" && typeof code !== "string") return "error";
  if (typeof code === "string" && code.trim() === "") return "error";
  const n = Number(code);
  if (!Number.isInteger(n)) return "error";
  return { 0: "draft", 1: "active", 2: "paused", 3: "completed" }[n] ?? "error";
}

/**
 * Which of a client's campaigns to pause.
 *
 * Pure, so the rule is testable without touching a campaign platform.
 */
/**
 * Each planned campaign's outcome, found by platform AND id — the two
 * platforms' id spaces are separate. A campaign with no result is a failure,
 * never assumed paused.
 */
export function matchPauseResults<C extends { platform: string; id: string }>(
  pausable: C[],
  actions: { platform: string; campaignId: string; ok: boolean; error?: string }[],
): { campaign: C; ok: boolean; error?: string }[] {
  const byKey = new Map(actions.map((r) => [`${r.platform}:${r.campaignId}`, r]));
  return pausable.map((campaign) => {
    const r = byKey.get(`${campaign.platform}:${campaign.id}`);
    return { campaign, ok: r?.ok === true, error: r ? r.error : "no result returned for this campaign" };
  });
}

export function planCampaignPause(campaigns: CampaignRow[]): PausePlan {
  const pausable: CampaignRow[] = [];
  const skipped: PausePlan["skipped"] = [];
  for (const c of campaigns) {
    const status = (c.status ?? "").toLowerCase();
    if ((PAUSABLE_STATUSES as readonly string[]).includes(status)) {
      pausable.push(c);
      continue;
    }
    skipped.push({
      campaign: c,
      reason:
        status === "paused"
          ? "already paused"
          : status === "completed" || status === "archived"
            ? `${status} — it cannot send, and pausing it is a no-op the platform may reject`
            : status === "draft"
              ? "a draft has never sent"
              : `status "${status || "unknown"}" cannot be paused`,
    });
  }
  return { pausable, skipped };
}

export interface PauseResult {
  /** What the plan was, whether or not it was applied. */
  plan: PausePlan;
  /** False for a dry run — nothing was sent. */
  applied: boolean;
  /** Per campaign, because a fan-out genuinely can half-succeed. */
  results: { campaign: CampaignRow; ok: boolean; error?: string }[];
  /** Set when the campaigns could not even be listed. */
  error?: string;
}

/**
 * The client as the pause needs it. `id` and `anClientId` are the OS record's own id and its stored Analytics link
 * (os_clients.an_client_id): with them, the linked row is always the client's (a rename in the OS changes no
 * Analytics name), and a row another client is linked to is never this one's, whatever its name.
 */
export interface PauseClient {
  id?: string;
  name: string;
  aliases?: string[] | null;
  anClientId?: string | null;
}

/** Analytics rows another OS client is linked to (os_clients.an_client_id), for `analyticsRowIdsFor`. */
async function linkedToOtherClients(osClientId: string): Promise<Set<string>> {
  const { data, error } = await osTable("os_clients").select("id, an_client_id");
  if (error) throw new Error(`os_clients: ${error.message}`);
  return new Set(
    ((data ?? []) as unknown as { id: string; an_client_id: string | null }[])
      .filter((r) => r.an_client_id && r.id !== osClientId)
      .map((r) => String(r.an_client_id)),
  );
}

/**
 * Every Analytics client row this client is known by: its own link, plus rows carrying its name or an alias (a
 * second market's row) — never a row linked to another client (mi-status-mirror.ts analyticsSecondRows' rule).
 * Without `id` (callers that pass the link separately as extra ids): by name and alias, as before.
 */
async function analyticsRowIdsFor(client: PauseClient): Promise<string[]> {
  const db = getAnalyticsSupabase();
  const [{ data, error }, others] = await Promise.all([
    db.from("clients").select("id, name").limit(1000),
    client.id ? linkedToOtherClients(client.id) : Promise.resolve(new Set<string>()),
  ]);
  if (error) throw new Error(error.message);
  const keys = new Set(
    [client.name, ...(client.aliases ?? [])]
      .map((n) => keyOf((n ?? "").trim()))
      .filter(Boolean),
  );
  const ids: string[] = client.anClientId ? [String(client.anClientId)] : [];
  for (const row of (data ?? []) as { id: string; name: string }[]) {
    const k = keyOf((row.name ?? "").trim());
    if (k && keys.has(k) && !others.has(String(row.id)) && !ids.includes(row.id)) ids.push(row.id);
  }
  return ids;
}

async function campaignsFor(clientIds: string[], { strict = false }: { strict?: boolean } = {}): Promise<CampaignRow[]> {
  if (clientIds.length === 0) return [];
  const db = getAnalyticsSupabase();
  const out: CampaignRow[] = [];

  const [bisonMap, instantlyMap] = await Promise.all([
    db.from("campaign_clients").select("campaign_id, client_id, excluded, ambiguous").in("client_id", clientIds),
    db
      .from("instantly_campaign_clients")
      .select("campaign_id, client_id, excluded")
      .in("client_id", clientIds),
  ]);
  if (bisonMap.error) throw new Error(bisonMap.error.message);
  if (instantlyMap.error) throw new Error(instantlyMap.error.message);

  /*
   * strict (the My Agents / DNC clean-up, which REMOVES people): only a
   * mapping nobody detached (excluded) and nobody flagged ambiguous. The
   * pause keeps its own, wider reading.
   */
  const bisonIds = (bisonMap.data ?? [])
    .filter((r) => {
      if (!strict) return true;
      const m = r as { excluded?: boolean | null; ambiguous?: boolean | null };
      return m.excluded !== true && m.ambiguous !== true;
    })
    .map((r) => String(r.campaign_id));
  // An excluded mapping is a campaign somebody deliberately detached from this
  // client. Pausing it would act on a client's behalf over a link they removed.
  const instantlyIds = (instantlyMap.data ?? [])
    .filter((r) => !(r as { excluded?: boolean }).excluded)
    .map((r) => String(r.campaign_id));

  /*
   * Only campaigns that still exist on their platform — the same rows the
   * pause itself reads (Analytics' campaigns_unified: EmailBison deleted_at IS
   * NULL, Instantly archived_at IS NULL). A campaign deleted in EmailBison
   * keeps its last status here ("active"), so without this it was planned for
   * a pause the pause step then refused as unknown — a false "could not be
   * paused" on Oz Group's status change (19 Oct), and a client that could
   * never be deleted. A deleted or archived campaign cannot send.
   */
  if (bisonIds.length) {
    const { data, error } = await db
      .from("campaigns")
      .select("id, name, status")
      .in("id", bisonIds)
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
    for (const c of (data ?? []) as { id: unknown; name: string; status: unknown }[]) {
      out.push({
        platform: "emailbison",
        id: String(c.id),
        name: c.name ?? "",
        status: String(c.status ?? "").toLowerCase(),
      });
    }
  }
  if (instantlyIds.length) {
    const { data, error } = await db
      .from("instantly_campaigns")
      .select("id, name, status")
      .in("id", instantlyIds)
      .is("archived_at", null);
    if (error) throw new Error(error.message);
    for (const c of (data ?? []) as { id: unknown; name: string; status: unknown }[]) {
      out.push({
        platform: "instantly",
        id: String(c.id),
        name: c.name ?? "",
        status: instantlyStatusWord(c.status),
      });
    }
  }
  return out;
}

/**
 * Every campaign this client has that still exists — the pause's list, less
 * any EmailBison mapping that was excluded or left ambiguous. Used by the My
 * Agents / DNC clean-up (campaign-lists/), which removes people from them.
 */
export async function campaignsOfClient(
  client: { name: string; aliases?: string[] | null },
  extraAnalyticsIds: readonly string[] = [],
  opts: { osClientId?: string } = {},
): Promise<CampaignRow[]> {
  // Name and aliases only (an OwnerClient also carries an `id`): these callers' reading is unchanged by the pause's rule.
  // `osClientId` given (the client portal's Campaigns page, which a CLIENT edits live): never a row another OS client is
  // linked to, whatever its name — a shared name or alias must not put another client's campaigns on this client's page.
  const byName = await analyticsRowIdsFor({ id: opts.osClientId, name: client.name, aliases: client.aliases });
  return campaignsFor([...new Set([...byName, ...extraAnalyticsIds])], { strict: true });
}

/**
 * Every campaign the client has on either platform under ANY mapping — excluded or ambiguous ones too — by its
 * name, aliases or its own Analytics link. For "has this client no campaign at all?" (a new client's first campaign
 * is made only then — prospect-sync), where a campaign missed would mean a second, unwanted one.
 */
export async function allCampaignsOfClient(client: { name: string; aliases?: string[] | null }, extraAnalyticsIds: readonly string[] = []): Promise<CampaignRow[]> {
  const byName = await analyticsRowIdsFor({ name: client.name, aliases: client.aliases });
  return campaignsFor([...new Set([...byName, ...extraAnalyticsIds])], { strict: false });
}

/**
 * Pauses everything this client has that can still send.
 *
 * `apply: false` plans without sending anything, which is how this was verified
 * against production before it was ever allowed to act.
 */
export async function pauseCampaignsForClient(
  client: PauseClient,
  { apply }: { apply: boolean },
): Promise<PauseResult> {
  const none: PauseResult = {
    plan: { pausable: [], skipped: [] },
    applied: false,
    results: [],
  };

  let plan: PausePlan;
  try {
    const ids = await analyticsRowIdsFor(client);
    plan = planCampaignPause(await campaignsFor(ids));
  } catch (e) {
    return { ...none, error: e instanceof Error ? e.message : "could not list campaigns" };
  }

  if (!apply || plan.pausable.length === 0) return { ...none, plan };

  try {
    /*
     * In-process (analytics-direct.ts): the same applyCampaignAction the
     * standalone app's /api/campaigns/actions ran, with "pause" as a literal.
     * Results matched by campaign id, not position; a campaign with no result
     * is reported as failed rather than assumed paused.
     */
    const actions = await pauseCampaigns(
      plan.pausable.map((c) => ({ platform: c.platform, id: c.id })),
      optionalEnv("ANALYTICS_SERVICE_EMAIL") ?? "command-center@brokerstaffer.com",
    );
    return { plan, applied: true, results: matchPauseResults(plan.pausable, actions) };
  } catch (e) {
    return { ...none, plan, error: e instanceof Error ? e.message : "pause request failed" };
  }
}
