import { getAnalyticsSupabase as getSupabase } from "@/lib/tools/analytics/supabase";

/*
 * Emails sent per sequence step of one campaign, from the synced step stats.
 *
 * This is what stops a delete EmailBison would refuse ("emails have already been
 * sent out for it") from being attempted half way through a save. The table holds
 * one row per step per day, so a long campaign with versions passes PostgREST's
 * silent 1,000-row cap: read a page at a time, in a fixed order. A failed read
 * THROWS — "no step has sent" must never be what a read error looks like.
 */
export async function sentByStep(campaignId: number): Promise<Map<number, number>> {
  const sb = getSupabase();
  const out = new Map<number, number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from("campaign_step_stats_daily")
      .select("sequence_step_id, stat_date, sent")
      .eq("campaign_id", campaignId)
      .gt("sent", 0)
      .order("sequence_step_id")
      .order("stat_date")
      .range(from, from + 999);
    if (error) throw new Error(`campaign_step_stats_daily: ${error.message}`);
    for (const r of (data ?? []) as Array<{ sequence_step_id: number; sent: number | null }>) {
      out.set(Number(r.sequence_step_id), (out.get(Number(r.sequence_step_id)) ?? 0) + (Number(r.sent) || 0));
    }
    if (!data || data.length < 1000) return out;
  }
}
