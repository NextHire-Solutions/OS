// Typed client for EmailBison API.
//
// Auth: `Authorization: Bearer <BISON_API_KEY>` (full token incl. the `22|` prefix)
// Base: env BISON_BASE_URL (e.g., https://send.brokerstaffer.com)
//
// Endpoints used:
//   GET /api/campaigns                                        — list campaigns (page-based)
//   GET /api/campaigns/{campaign_id}/line-area-chart-stats    — daily per-event series
//
// Status values seen in the spec: Active / Paused / Completed / Stopped / Draft /
// Launching / Queued / Failed / Archived / "pending deletion" / Deleted. Mapped to
// our internal 'running' | 'paused' | 'finished' | null discriminator.
//
// Identifier choice: we key bison_campaigns by `uuid` (string), mirroring the
// Instantly pattern where ids are uuids. The list endpoint returns both `id` (int)
// and `uuid`. If MasterInbox turns out to report Bison campaign refs by int id,
// switch this to use `id` instead.
//
// PORTED from the tool's lib/bison.ts (eb7d572). Two changes, both in how the
// environment is read: CLIENT_HEALTH_BISON_API_KEY / CLIENT_HEALTH_BISON_BASE_URL
// (namespaced, because Master Inbox owns the unprefixed names in this process),
// and the base URL is read per call rather than at import so a test can set it.

import { optionalEnv } from "@/lib/env";

function base(): string {
  return (optionalEnv('CLIENT_HEALTH_BISON_BASE_URL') ?? 'https://send.brokerstaffer.com').replace(/\/$/, '');
}

function key(): string {
  const k = optionalEnv('CLIENT_HEALTH_BISON_API_KEY');
  if (!k) throw new Error('CLIENT_HEALTH_BISON_API_KEY is not set');
  return k;
}

async function get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(base() + path);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
  }
  // Retry on transient network errors (TypeError: fetch failed) up to 3 times
  // with exponential backoff. HTTP errors (non-2xx) are NOT retried — those
  // are real responses from Bison and should bubble up immediately.
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url.toString(), {
        headers: {
          Authorization: `Bearer ${key()}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Bison ${path} ${res.status}: ${body.slice(0, 200)}`);
      }
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      // Only retry on network errors; pass HTTP errors through.
      if (err instanceof Error && err.message.startsWith('Bison ')) throw err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 500 * attempt));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export interface BisonCampaignSummary {
  id: number;
  uuid: string;
  name: string;
  status?: string;
  emails_sent?: number;
  total_leads?: number;
  total_leads_contacted?: number;
  replied?: number;          // total replies
  unique_replies?: number;   // unique replies (one per lead) — preferred for reply-rate math
  interested?: number;
  completion_percentage?: number;
  created_at?: string;
  updated_at?: string;
}

interface BisonCampaignsPage {
  data: BisonCampaignSummary[];
  meta?: { current_page: number; last_page: number };
  links?: { next: string | null };
}

interface BisonChartSeries {
  label: string;
  dates: [string, number][]; // [['YYYY-MM-DD', count], ...]
}
interface BisonChartResp {
  data: BisonChartSeries[];
}

/*
 * A runaway guard, never a silent cut (Nov 2026). EmailBison serves 15 campaigns a page whatever is asked, so the old
 * 50-page cap stopped at 750 campaigns — and the sync's relink then UNLINKED every client's campaigns past that point
 * and dropped their sends from the weekly totals. Reaching the guard with pages left now fails the Bison step instead.
 */
export const BISON_MAX_PAGES = 400;

export async function listBisonCampaigns(maxPages: number = BISON_MAX_PAGES): Promise<BisonCampaignSummary[]> {
  const all: BisonCampaignSummary[] = [];
  for (let page = 1; ; page++) {
    const resp = await get<BisonCampaignsPage>('/api/campaigns', { page });
    all.push(...(resp.data ?? []));
    const last = resp.meta?.last_page;
    if (!last || page >= last) break;
    if (page >= maxPages) {
      throw new Error(`Bison /api/campaigns has ${last} pages, more than the ${maxPages} read; nothing relinked`);
    }
  }
  return all;
}

// IMPORTANT: Bison's per-campaign endpoints (line-area-chart-stats, /campaigns/{id},
// /sequence-steps, /stats) accept the INTEGER id only — passing the UUID 404s
// silently. The list endpoint returns both `id` (int) and `uuid` (string); use
// `id` here.
// Fetch both Sent and Replied series in one line-area-chart-stats call.
export async function bisonDailyStats(
  intCampaignId: number,
  startDate: string,
  endDate: string
): Promise<{ date: string; sent: number; replied: number }[]> {
  const resp = await get<BisonChartResp>(`/api/campaigns/${intCampaignId}/line-area-chart-stats`, {
    start_date: startDate,
    end_date: endDate,
  });
  const sent = (resp.data ?? []).find((s) => s.label === 'Sent');
  const replied = (resp.data ?? []).find((s) => s.label === 'Replied');
  const byDate = new Map<string, { sent: number; replied: number }>();
  for (const [d, n] of sent?.dates ?? []) {
    byDate.set(d, { sent: Number(n) || 0, replied: 0 });
  }
  for (const [d, n] of replied?.dates ?? []) {
    const cur = byDate.get(d) ?? { sent: 0, replied: 0 };
    cur.replied = Number(n) || 0;
    byDate.set(d, cur);
  }
  return [...byDate.entries()].map(([date, v]) => ({ date, ...v }));
}

export function mapBisonStatus(raw: string | undefined | null): 'running' | 'paused' | 'finished' | null {
  if (!raw) return null;
  const s = String(raw).toLowerCase().trim();
  if (s === 'active' || s === 'running' || s === 'launching') return 'running';
  if (s === 'paused') return 'paused';
  if (s === 'completed' || s === 'stopped' || s === 'finished') return 'finished';
  return null;
}

// Mirrors Instantly's progress formula: completed / total_leads.
// Bison reports total_leads (campaign size) and exposes completion_percentage
// directly — prefer that when present, else derive from contacted/total.
export function bisonProgressPct(c: BisonCampaignSummary): number {
  if (typeof c.completion_percentage === 'number') {
    return Math.min(100, Math.max(0, c.completion_percentage));
  }
  const total = c.total_leads ?? 0;
  if (total <= 0) return 0;
  return Math.min(100, ((c.total_leads_contacted ?? 0) / total) * 100);
}

export function bisonCampaignSize(c: BisonCampaignSummary): number {
  return c.total_leads ?? 0;
}

// --- Campaign Play/Pause (used by ../campaign-toggle.ts) --------------------
// PORTED from the tool's lib/bison.ts (1590588). Per-campaign endpoints take
// Bison's INTEGER id, never the uuid.

async function patch(path: string): Promise<unknown> {
  const res = await fetch(base() + path, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${key()}`, Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Bison ${path} ${res.status}: ${body.slice(0, 200)}`);
  }
  return res.json().catch(() => ({}));
}

/** Live status straight from Bison, lower-cased (active, queued, paused, completed, …). */
export async function getBisonCampaignStatus(intId: number): Promise<string | null> {
  const r = await get<{ data?: { status?: string }; status?: string }>(`/api/campaigns/${intId}`);
  const status = r?.data?.status ?? r?.status;
  return status ? String(status).toLowerCase() : null;
}

export function pauseBisonCampaign(intId: number): Promise<unknown> {
  return patch(`/api/campaigns/${intId}/pause`);
}

/** paused → queued: Bison starts sending to the campaign's remaining leads. */
export function resumeBisonCampaign(intId: number): Promise<unknown> {
  return patch(`/api/campaigns/${intId}/resume`);
}
