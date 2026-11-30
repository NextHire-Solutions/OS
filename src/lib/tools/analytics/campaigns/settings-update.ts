import { createEmailBisonClient } from "@/lib/tools/analytics/emailbison/client.ts";
import { describeEmailBisonError } from "@/lib/tools/analytics/emailbison/errors.ts";
import { getAnalyticsSupabase } from "@/lib/tools/analytics/supabase";
import { COLUMN_OF, type SettingsBefore } from "./settings-rules.ts";

export { crossFieldError, planSettings, Settings, type SettingsBefore, type SettingsPatch } from "./settings-rules.ts";

/*
 * Campaign settings (spec §9.2 Settings tab) — the route's own logic, moved here unchanged (27 Nov) so the Claude
 * connector's sending-limits action runs exactly what the Settings tab runs (campaigns/[id]/settings/route.ts).
 *
 * Same discipline as the status actions: EmailBison decides, the cache is written only after a 2xx, and the attempt is
 * recorded with what the values were before. §9.5 — the screen never claims something happened that didn't.
 *
 * `before_state` matters more here than anywhere else in the app. EmailBison keeps no history of settings, so this log
 * is the only record of what the daily send limit was before someone changed it.
 */

/*
 * The campaign's settings AS EMAILBISON HAS THEM NOW, or null for a campaign the cache doesn't know.
 *
 * The cache is up to 30 minutes old. Diffing against it said "No values differed" for a value someone had just changed
 * in EmailBison, and — worse — the limit pair travels together (settings-rules.ts), so changing one limit re-sent the
 * CACHED other one and put back an older value set in EmailBison since (audit 23 Nov, M8; the connector's
 * campaign_limits does the same). So the cached row says the campaign is known, and EmailBison's own values win.
 * EmailBison unreadable → throws: nothing is diffed against a guess.
 */
const SETTING_KEYS = Object.keys(COLUMN_OF);

export async function readSettings(
  campaignId: number,
  teamId: number,
  live: (id: number) => Promise<Record<string, unknown>> = async (id) => (await createEmailBisonClient().getCampaign(id)) as unknown as Record<string, unknown>,
): Promise<SettingsBefore | null> {
  const { data, error } = await getAnalyticsSupabase()
    .from("campaigns")
    .select(
      "id, name, max_emails_per_day, max_new_leads_per_day, plain_text, open_tracking, can_unsubscribe, include_auto_replies_in_stats, sequence_prioritization",
    )
    .eq("id", campaignId)
    .eq("team_id", teamId)
    .maybeSingle();
  if (error) throw new Error(`campaigns: ${error.message}`);
  if (!data) return null;
  let now: Record<string, unknown>;
  try {
    now = await live(campaignId);
  } catch (e) {
    throw new Error(`EmailBison's current settings for this campaign could not be read, so nothing was changed. ${describeEmailBisonError(e)}`);
  }
  const fresh = Object.fromEntries(SETTING_KEYS.filter((k) => now?.[k] !== undefined).map((k) => [k, now[k]]));
  return { ...(data as SettingsBefore), ...fresh };
}

export type SettingsOutcome = { ok: true; changed: Record<string, unknown> } | { ok: false; error: string };

/** Sends the change to EmailBison; on a 2xx writes the cache; either way records the attempt with what it was before. */
export async function applySettings(campaignId: number, before: SettingsBefore, changed: Record<string, unknown>, actor: string, teamId: number): Promise<SettingsOutcome> {
  const sb = getAnalyticsSupabase();
  try {
    await createEmailBisonClient().updateCampaign(campaignId, changed);
  } catch (error) {
    const message = describeEmailBisonError(error);
    await sb.from("campaign_audit_log").insert({
      team_id: teamId,
      campaign_id: campaignId,
      campaign_name: before.name,
      action: "update",
      actor,
      status: "error",
      error: message,
      before_state: pick(before, Object.keys(changed)),
      after_state: null,
    });
    return { ok: false, error: message };
  }

  const localPatch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(changed)) {
    const column = COLUMN_OF[key];
    if (column) localPatch[column] = value;
  }

  await Promise.all([
    sb.from("campaigns").update(localPatch).eq("id", campaignId),
    sb.from("campaign_audit_log").insert({
      team_id: teamId,
      campaign_id: campaignId,
      campaign_name: before.name,
      action: "update",
      actor,
      status: "ok",
      before_state: pick(before, Object.keys(changed)),
      after_state: changed,
    }),
  ]);
  return { ok: true, changed };
}

function pick(source: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, source[k]]));
}
