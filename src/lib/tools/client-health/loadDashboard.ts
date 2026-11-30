// Server-side data loader. Pulls the last N weeks of metrics in a single
// query so the dashboard can switch weeks client-side without re-fetching.

import { getSupabase } from './supabase';
import { masterByToolId } from '@/lib/clients/master-lookup';
import { alignWithStripe, stripeAnchor, type BillingAlignment } from '@/lib/clients/billing-align.ts';
import { stripeFactsByClient } from '@/lib/clients/billing-align-load';
import { easternDay } from '@/lib/commissions/schedule';
import { lifecycleOf } from "./publish";
import { perLeadByHealthId } from './per-lead-load';
import type { PerLead } from './per-lead.ts';
import { generateSeed } from './seed';
import {
  HISTORICAL_WEEKS,
  type BillingInterval,
  type BisonCampaign,
  type DashboardClient,
  type InstantlyCampaign,
  type Plan,
  type ToggledCampaign,
  type WeeklyMetric,
} from './types';
import { addDays, getMondayOf, weekKey } from './derive';
import { readAll } from './read-all';

interface ClientRow {
  id: string;
  name: string;
  plan: Plan;
  weekly_target: number;
  start_date: string | null;
  instantly_campaign_ids: string[];
  bison_campaign_ids: string[];
  campaign_size: number;
  hidden: boolean;
  client_paused: boolean;
  portal_active: boolean;
  billing_anchor_date: string | null;
  billing_interval: BillingInterval | null;
  billing_interval_days: number | null;
  emails_today: number | null;
  emails_today_date: string | null;
  portal_synced_at: string | null;
  time_zone: string | null;
  dnc_count: number | null;
  agents_count: number | null;
  last_lead_activity_at: string | null;
  stagnant_intros_count: number | null;
  intros_since_last_billing: number | null;
  monthly_target: number | null;
  intros_this_month: number | null;
  portal_url: string | null;
  /** Other spellings this client's campaigns are named by (migration on the tool). */
  campaign_aliases: string[] | null;
  intro_dates: string[] | null;
  toggle_paused_campaigns: ToggledCampaign[] | null;
}

export async function loadDashboardClients(): Promise<{
  clients: DashboardClient[];
  allInstantlyCampaigns: InstantlyCampaign[];
  allBisonCampaigns: BisonCampaign[];
  source: 'supabase' | 'seed';
  error?: string;
  /** Why the clients billed per lead couldn't be read: they are then shown by introductions, and the screens say so. */
  perLeadError?: string;
  /**
   * Set when the cycle dates may not be the ones Client Health usually shows: the OS records or Stripe couldn't be
   * read, so every client fell back to the dates on its own record. The billing-cycle pause acts on none then.
   */
  datesUnsure?: string;
}> {
  let sb;
  try {
    sb = getSupabase();
  } catch (err) {
    return {
      clients: generateSeed(),
      allInstantlyCampaigns: [],
      allBisonCampaigns: [],
      source: 'seed',
      error: (err as Error).message,
    };
  }

  // Sliding window: this Monday minus N-1 weeks.
  const earliestMonday = weekKey(addDays(getMondayOf(new Date()), -7 * (HISTORICAL_WEEKS - 1)));

  // Supabase's PostgREST caps a single response at 1000 rows by default. With
  // 40+ clients × 26 weeks of history we bump straight into that ceiling and
  // random weeks get silently dropped from random clients (Chucktown/Howe hit
  // this and looked like they had zero intros this week). Paginate through
  // the metrics table explicitly so every row lands in memory. The other
  // three tables are small — one row per client / one per campaign — and
  // stay well under 1000.
  const PAGE_SIZE = 1000;
  async function fetchAllMetrics(): Promise<{ data: WeeklyMetric[]; error: { message: string } | null }> {
    const all: WeeklyMetric[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await sb!
        .from('weekly_metrics')
        .select('*')
        .gte('week_key', earliestMonday)
        .order('week_key', { ascending: false })
        .order('client_id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (error) return { data: all, error };
      const rows = (data ?? []) as WeeklyMetric[];
      all.push(...rows);
      if (rows.length < PAGE_SIZE) break;
    }
    return { data: all, error: null };
  }

  const [clientsRes, metricsRes, campaignsRes, bisonRes, masters, stripeFacts, perLead] = await Promise.all([
    sb.from('clients').select('*').order('name'),
    fetchAllMetrics(),
    // Paged: bison_campaigns passed 1,000 rows (read-all.ts) — "stay well under 1000" above no longer holds for it.
    readAll<InstantlyCampaign>((a, b) => sb!.from('instantly_campaigns').select('*').order('id').range(a, b)),
    readAll<BisonCampaign>((a, b) => sb!.from('bison_campaigns').select('*').order('id').range(a, b)),
    // Null on failure: "could not read" is not "no markets" (R1).
    masterByToolId('clientHealth').catch(() => null),
    /*
     * Each client's Stripe subscriptions, so the billing cycle follows the
     * real charge date (13 Oct — billing-align.ts). Null when Stripe cannot be
     * read: every client then keeps the dates on its record, as before.
     */
    stripeFactsByClient().catch(() => null),
    /*
     * The clients billed per lead and their leads, as their Billing tab counts them (12 Nov — per-lead.ts): they are
     * measured by those, not by introductions they never get. An Error when they can't be read, so the screens say so.
     */
    perLeadByHealthId().catch((e: unknown): Error => (e instanceof Error ? e : new Error(String(e)))),
  ]);
  const perLeadById: Map<string, PerLead> = perLead instanceof Error ? new Map() : perLead;
  const perLeadError = perLead instanceof Error ? perLead.message : undefined;
  const today = easternDay(new Date());

  if (clientsRes.error) {
    return {
      clients: generateSeed(),
      allInstantlyCampaigns: [],
      allBisonCampaigns: [],
      source: 'seed',
      error: clientsRes.error.message,
    };
  }

  const allInstantlyCampaigns = (campaignsRes.data ?? []) as InstantlyCampaign[];
  const allBisonCampaigns = (bisonRes.data ?? []) as BisonCampaign[];
  const clients = (clientsRes.data ?? []) as ClientRow[];
  if (clients.length === 0) {
    return { clients: [], allInstantlyCampaigns, allBisonCampaigns, source: 'supabase', perLeadError };
  }

  const metricsByClient = new Map<string, Record<string, WeeklyMetric>>();
  for (const m of (metricsRes.data ?? []) as WeeklyMetric[]) {
    let bucket = metricsByClient.get(m.client_id);
    if (!bucket) {
      bucket = {};
      metricsByClient.set(m.client_id, bucket);
    }
    bucket[m.week_key] = m;
  }

  const campaignsById = new Map<string, InstantlyCampaign>(
    allInstantlyCampaigns.map((c) => [c.id, c])
  );
  const bisonById = new Map<string, BisonCampaign>(
    allBisonCampaigns.map((c) => [c.id, c])
  );

  const dashboardClients: DashboardClient[] = clients.map((c) => {
    const linkedCampaigns = (c.instantly_campaign_ids ?? [])
      .map((id) => campaignsById.get(id))
      .filter((x): x is InstantlyCampaign => Boolean(x));
    const linkedBison = (c.bison_campaign_ids ?? [])
      .map((id) => bisonById.get(id))
      .filter((x): x is BisonCampaign => Boolean(x));

    const masterId = masters?.get(c.id)?.id ?? null;
    const alignment: BillingAlignment = stripeFacts && masterId
      ? alignWithStripe(
          {
            billing_anchor_date: c.billing_anchor_date ?? null, start_date: c.start_date,
            billing_interval: c.billing_interval ?? 'biweekly', billing_interval_days: c.billing_interval_days ?? null,
          },
          stripeFacts.get(masterId) ?? [],
          today,
        )
      : { kind: 'none' };

    return {
      id: c.id,
      name: c.name,
      plan: c.plan,
      weekly_target: c.weekly_target,
      start_date: c.start_date,
      stripe_anchor: stripeAnchor(alignment),
      billing_alignment: alignment,
      instantly_campaign_ids: c.instantly_campaign_ids ?? [],
      bison_campaign_ids: c.bison_campaign_ids ?? [],
      campaign_size: c.campaign_size ?? 0,
      // The status column, so an onboarding client is not shown as active.
      status: lifecycleOf(c),
      hidden: c.hidden ?? false,
      client_paused: c.client_paused ?? false,
      portal_active: c.portal_active ?? false,
      billing_anchor_date: c.billing_anchor_date ?? null,
      billing_interval: c.billing_interval ?? 'biweekly',
      // Other spellings this client's campaigns are named by. This tool matches
      // campaigns by NAME, so the list is shown in the client modal; the OS is
      // the single editor and writes it alongside Analytics and os_clients.
      campaign_aliases: c.campaign_aliases ?? [],
      intro_dates: c.intro_dates ?? [],
      toggle_paused_campaigns: c.toggle_paused_campaigns ?? [],
      // The OS's own markets, joined through os_clients.ch_client_id (R1).
      markets: masters ? masters.get(c.id)?.markets ?? { markets: null, mls: [], areas: [] } : null,
      analytics_client_id: masters?.get(c.id)?.links.analytics ?? null,
      onboarding_date: masters?.get(c.id)?.onboardingDate ?? null,
      billing_interval_days: c.billing_interval_days ?? null,
      emails_today: c.emails_today ?? 0,
      emails_today_date: c.emails_today_date ?? null,
      portal_synced_at: c.portal_synced_at ?? null,
      time_zone: c.time_zone ?? null,
      dnc_count: c.dnc_count ?? 0,
      agents_count: c.agents_count ?? 0,
      last_lead_activity_at: c.last_lead_activity_at ?? null,
      stagnant_intros_count: c.stagnant_intros_count ?? 0,
      intros_since_last_billing: c.intros_since_last_billing ?? 0,
      total_intros_corofy: (c as { total_intros_corofy?: number }).total_intros_corofy ?? 0,
      total_interested_corofy: (c as { total_interested_corofy?: number }).total_interested_corofy ?? 0,
      monthly_target: c.monthly_target ?? 0,
      intros_this_month: c.intros_this_month ?? 0,
      portal_url: c.portal_url ?? null,
      campaigns: linkedCampaigns,
      bisonCampaigns: linkedBison,
      metricsByWeek: metricsByClient.get(c.id) ?? {},
      portalActive: c.portal_active ?? false,
      per_lead: perLeadById.get(c.id) ?? null,
    };
  });

  const datesUnsure = masters === null ? 'the OS client records could not be read'
    : stripeFacts === null ? 'Stripe could not be read'
    : undefined;
  /*
   * A failed read of the weeks or the campaigns is not zero sends or no campaigns (audit M4): the rows above then
   * hold whatever was read before the failure. Said in `error`, which the billing-cycle pause refuses to act on.
   */
  const partial = [
    metricsRes.error && `weekly metrics: ${metricsRes.error.message}`,
    campaignsRes.error && `Instantly campaigns: ${campaignsRes.error.message}`,
    bisonRes.error && `EmailBison campaigns: ${bisonRes.error.message}`,
  ].filter(Boolean).join('; ');
  return {
    clients: dashboardClients, allInstantlyCampaigns, allBisonCampaigns, source: 'supabase', perLeadError,
    ...(datesUnsure ? { datesUnsure } : {}),
    ...(partial ? { error: `Some of Client Health couldn't be read (${partial})` } : {}),
  };
}
