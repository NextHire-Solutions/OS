import { limited, reportRateLimit } from "./rate-limit.ts";
import { assertApplied, EmailBisonApiError } from "./errors.ts";

// Re-exported so existing importers keep working.
export { EmailBisonApiError } from "./errors.ts";
import type {
  EBCampaign,
  EBCampaignLeadRow,
  EBCampaignSchedule,
  EBCampaignStats,
  EBConversationThread,
  EBDailySeriesResponse,
  EBLead,
  EBReply,
  EBSenderEmail,
  EBSentEmail,
  EBSequenceStepsResponse,
  EBWorkspace,
  Paginated,
} from "./types.ts";

/*
 * EmailBison HTTP client.
 *
 * Ported from outreachify-revyops with three changes:
 *   - one instance, so the BASE_URLS map is gone (base URL is env-configurable
 *     so a second instance stays a config change, not a code change);
 *   - every request goes through the rate-limit gate;
 *   - only the methods v1 actually needs.
 *
 * Two details are carried over VERBATIM because they were clearly earned in
 * production: the error path that tries .json() then falls back to .text()
 * before throwing, and the `{data: ...}` unwrap guard on single-resource GETs
 * (EmailBison is inconsistent about wrapping).
 */

function retryPolicy(error: unknown) {
  if (!(error instanceof EmailBisonApiError)) {
    // A network error (DNS, socket reset) has no status. Worth one more try.
    return error instanceof TypeError ? {} : null;
  }
  if (error.statusCode === 429 || error.statusCode >= 500) {
    return { statusCode: error.statusCode, retryAfterMs: error.retryAfterMs };
  }
  return null;
}

/*
 * For a call that CREATES something — a campaign, a copy of one, emails
 * appended to a sequence. A 5xx or a dropped connection may come AFTER
 * EmailBison made it (a proxy's 502/504, a socket reset on the answer), and
 * sending it again makes a second campaign or a second set of emails. Only a
 * 429 is certain not to have been processed, so only a 429 is sent again.
 */
function createRetryPolicy(error: unknown) {
  return error instanceof EmailBisonApiError && error.statusCode === 429
    ? { statusCode: 429, retryAfterMs: error.retryAfterMs }
    : null;
}

/** Retry-After is seconds or an HTTP date; anything else is no hint at all. */
function retryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

/** How a call may be repeated: true (the default policy), false (never), "rate-limited" (a 429 only — creates). */
type RetryMode = boolean | "rate-limited";

export interface EmailBisonClientOptions {
  baseUrl: string;
  apiKey: string;
}

export class EmailBisonClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor({ baseUrl, apiKey }: EmailBisonClientOptions) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.apiKey = apiKey;
  }

  /**
   * `retry: false` — never sent twice (a create whose answer was lost may have been made: a retry would make two).
   * `retry: "rate-limited"` — sent again only after a 429, which EmailBison refused before doing anything.
   */
  async request<T>(endpoint: string, options: RequestInit = {}, opts: { retry?: RetryMode } = {}): Promise<T> {
    return limited(async () => {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          ...options.headers,
        },
        // EmailBison is an external service and this data changes constantly.
        // Caching here would silently serve stale numbers.
        cache: "no-store",
      });

      /*
       * Report the budget back to the gate on EVERY response, including error
       * ones — a 429 is exactly when the number matters most. The gate wraps an
       * opaque function and cannot see headers itself, so this is the only place
       * that can tell it how much room is left.
       */
      reportRateLimit(response.headers);

      if (!response.ok) {
        let body: unknown;
        try {
          body = await response.json();
        } catch {
          body = await response.text().catch(() => null);
        }

        throw new EmailBisonApiError(
          `EmailBison ${response.status} ${response.statusText} on ${endpoint}`,
          response.status,
          body,
          retryAfterMs(response.headers.get("retry-after")),
        );
      }

      // Some writes answer 200 with an empty body (pause is one). Treat an
      // unparseable body as "no payload" rather than failing an action that
      // actually succeeded.
      const payload = await response.json().catch(() => null);
      /*
       * A 2xx is not proof the change landed. EmailBison answers some writes
       * with `success: false` in the body, and trusting the status alone would
       * report those as applied — the exact silent failure spec §9.5 forbids,
       * and the hardest kind to notice because the UI looks right while the
       * sending platform never changed. Reads never carry `success`, so this
       * costs them nothing.
       */
      assertApplied(payload, endpoint);
      return payload as T;
    }, opts.retry === false ? () => null : opts.retry === "rate-limited" ? createRetryPolicy : retryPolicy);
  }

  /**
   * Walks an index endpoint to exhaustion using CURSOR pagination.
   *
   * Cursor, not page numbers, for a reason that bites silently:
   *
   *   "Traditional page based pagination is automatically limited to 1000 pages
   *    for all index routes"  — docs.emailbison.com/get-started/pagination
   *
   * Pages are a fixed 15 rows and `per_page` is IGNORED on every endpoint
   * (verified against /api/leads, /api/replies, /api/campaigns and
   * /api/sender-emails). 1000 pages x 15 is a hard ceiling of 15,000 records,
   * reached with no error and no marker — the walk just ends. Replies stand at
   * ~8,000 today, so page-based paging would have started dropping data
   * somewhere around next year with nothing in the logs to say so.
   *
   * `maxPages` stays as a genuine runaway guard against a malformed cursor that
   * never advances, and it now WARNS LOUDLY because hitting it means real data
   * was left behind.
   */
  private async fetchAllPages<T>(
    endpoint: string,
    params: Record<string, string | number> = {},
    maxPages = 8000,
  ): Promise<T[]> {
    const all: T[] = [];
    let cursor: string | null = null;
    let pages = 0;

    for (;;) {
      const query = new URLSearchParams({
        ...Object.fromEntries(
          Object.entries(params).map(([k, v]) => [k, String(v)]),
        ),
        pagination_type: "cursor",
      });
      if (cursor) query.set("cursor", cursor);

      const response: Paginated<T> = await this.request<Paginated<T>>(
        `${endpoint}?${query.toString()}`,
      );
      all.push(...(response.data ?? []));
      pages++;

      const next = response.meta?.next_cursor ?? null;
      /*
       * AN ENDPOINT THAT IGNORES CURSOR MODE.
       *
       * /api/campaigns/sending-schedules answers `pagination_type=cursor` with
       * an ordinary numbered page: `current_page: 1, last_page: 2, total: 24`
       * and no `next_cursor` key at all (probed 13 Oct). With no cursor this
       * walk ended after the first 15 rows and called it everything — the
       * Schedule screen showed 15 campaigns when 24 were sending, and its
       * forecast was short by the other nine.
       *
       * "No next_cursor" therefore means "the end" only when the response is
       * cursor-shaped. If it is page-shaped and says there are more pages,
       * they are read by number. Only ever on the first response: a cursor
       * walk never turns into a page walk half way.
       */
      if (!next && cursor === null && pages === 1) {
        const meta = response.meta;
        const pageShaped = !!meta && !("next_cursor" in meta) && typeof meta.last_page === "number";
        const last = pageShaped ? meta!.last_page! : 1;
        for (let page = (meta?.current_page ?? 1) + 1; pageShaped && page <= last; page++) {
          if (pages >= maxPages) {
            console.warn(`[emailbison] ${endpoint}: hit the ${maxPages}-page runaway guard — DATA WAS LEFT BEHIND`);
            break;
          }
          const q = new URLSearchParams({
            ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
            page: String(page),
          });
          const more: Paginated<T> = await this.request<Paginated<T>>(`${endpoint}?${q.toString()}`);
          all.push(...(more.data ?? []));
          pages++;
          // A page that comes back empty before `last_page` means the list
          // shrank while it was being read; there is nothing further to fetch.
          if (!more.data?.length) break;
        }
      }
      // A null next_cursor is the documented end-of-data marker.
      if (!next) break;
      // Guard against a cursor that returns itself, which would loop forever.
      if (next === cursor) {
        console.warn(`[emailbison] ${endpoint}: cursor stopped advancing at page ${pages}`);
        break;
      }
      if (pages >= maxPages) {
        console.warn(
          `[emailbison] ${endpoint}: hit the ${maxPages}-page runaway guard — DATA WAS LEFT BEHIND`,
        );
        break;
      }
      cursor = next;
    }

    return all;
  }

  /** EmailBison sometimes wraps single resources in `{ data: ... }` and sometimes doesn't. */
  private unwrap<T extends object>(response: T | { data: T }): T {
    if (response && typeof response === "object" && "data" in response) {
      return (response as { data: T }).data;
    }
    return response as T;
  }

  // --- workspaces ------------------------------------------------------------

  /** Q1: confirms whether the token sees one workspace or several. */
  async getWorkspaces(): Promise<EBWorkspace[]> {
    const response =
      await this.request<{ data: EBWorkspace[] }>("/api/workspaces");
    return response.data ?? [];
  }

  async getWorkspaceStats(from: string, to: string) {
    return this.request<{ data: Record<string, string | number> }>(
      `/api/workspaces/v1.1/stats?start_date=${from}&end_date=${to}`,
    );
  }

  // --- campaigns -------------------------------------------------------------

  async getAllCampaigns(): Promise<EBCampaign[]> {
    return this.fetchAllPages<EBCampaign>("/api/campaigns");
  }

  async getCampaign(id: number): Promise<EBCampaign> {
    return this.unwrap(
      await this.request<EBCampaign | { data: EBCampaign }>(
        `/api/campaigns/${id}`,
      ),
    );
  }

  /**
   * Range aggregate for one campaign, including per-step stats.
   *
   * Called with `from === to` by the nightly job to build the daily table — the
   * top level feeds campaign_day_stats (total_leads_contacted is the Prospects
   * series) and sequence_step_stats feeds campaign_step_stats_daily. One call,
   * two tables. Q6 verifies a single-day range returns both correctly.
   */
  async getCampaignStats(id: number, from: string, to: string) {
    return this.request<EBCampaignStats>(`/api/campaigns/${id}/stats`, {
      method: "POST",
      body: JSON.stringify({ start_date: from, end_date: to }),
    });
  }

  // --- campaign writes --------------------------------------------------------
  // These change what real prospects receive. Every caller must record the
  // outcome in campaign_audit_log, and must never report success it didn't get.

  /** `active`/`completed` → `paused`. Returns 200 with an empty body. */
  async pauseCampaign(id: number) {
    return this.request<unknown>(`/api/campaigns/${id}/pause`, { method: "PATCH" });
  }

  /**
   * `paused` → `queued`. NOT an undo of pause.
   *
   * Probed 2026-07-31: campaign 69 went `completed` → `paused` → `queued`, i.e.
   * from finished to ready-to-email its 828 attached leads. There is no call
   * that returns it to `completed`. Callers must confirm with the lead count in
   * front of the operator. See docs/eb-api-findings.md.
   */
  async resumeCampaign(id: number) {
    return this.request<{ data?: EBCampaign }>(`/api/campaigns/${id}/resume`, {
      method: "PATCH",
    });
  }

  async archiveCampaign(id: number) {
    return this.request<unknown>(`/api/campaigns/${id}/archive`, { method: "PATCH" });
  }

  /** Makes a campaign: never repeated after a 5xx or a lost answer (see createRetryPolicy). */
  async duplicateCampaign(id: number, opts: { retry?: RetryMode } = {}) {
    return this.request<{ data?: EBCampaign }>(`/api/campaigns/${id}/duplicate`, {
      method: "POST",
    }, { retry: opts.retry === undefined || opts.retry === true ? "rate-limited" : opts.retry });
  }

  /** Settings only — name, limits, tracking flags. Never status. */
  async updateCampaign(id: number, patch: Record<string, unknown>) {
    return this.request<{ data?: EBCampaign }>(`/api/campaigns/${id}/update`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  /**
   * Tags are the ONLY genuinely bulk campaign write EmailBison offers besides
   * delete — pause, resume and archive are all per-campaign, so a bulk pause is
   * a fan-out that has to report per-item results.
   */
  async setCampaignTags(
    action: "attach" | "remove",
    tagIds: number[],
    campaignIds: number[],
  ) {
    const path =
      action === "attach" ? "/api/tags/attach-to-campaigns" : "/api/tags/remove-from-campaigns";
    return this.request<unknown>(path, {
      method: "POST",
      body: JSON.stringify({ tag_ids: tagIds, campaign_ids: campaignIds }),
    });
  }

  /**
   * Appends steps. Existing ones are untouched — there is no call that
   * replaces a sequence, which is why Replace has to delete first.
   */
  async createSequenceSteps(
    campaignId: number,
    title: string,
    steps: Array<Record<string, unknown>>,
  ) {
    // Appends: a repeat after a 5xx or a lost answer would append the emails twice.
    return this.request<EBSequenceStepsResponse>(
      `/api/campaigns/v1.1/${campaignId}/sequence-steps`,
      { method: "POST", body: JSON.stringify({ title, sequence_steps: steps }) },
      { retry: "rate-limited" },
    );
  }

  /** Updates ONLY the steps listed, each of which must carry its `id`. */
  async updateSequenceSteps(
    sequenceId: number,
    title: string,
    steps: Array<Record<string, unknown>>,
  ) {
    return this.request<EBSequenceStepsResponse>(
      `/api/campaigns/v1.1/sequence-steps/${sequenceId}`,
      { method: "PUT", body: JSON.stringify({ title, sequence_steps: steps }) },
    );
  }

  /** Turn a step or variant on or off. EmailBison only allows it while the campaign is PAUSED. */
  async setSequenceStepActive(stepId: number, active: boolean) {
    return this.request<unknown>(`/api/campaigns/sequence-steps/${stepId}/activate-or-deactivate`, {
      method: "PATCH",
      body: JSON.stringify({ active }),
    });
  }

  async deleteSequenceStep(stepId: number) {
    return this.request<unknown>(`/api/campaigns/sequence-steps/${stepId}`, {
      method: "DELETE",
    });
  }

  async getCampaignSequenceSteps(id: number) {
    return this.request<EBSequenceStepsResponse>(
      `/api/campaigns/v1.1/${id}/sequence-steps`,
    );
  }

  // --- campaign membership: leads and inboxes ---------------------------------
  //
  // All five verified live against OpsLabs campaigns on 2026-09-09 and written
  // up in docs/eb-api-findings.md. The paths are worth reading twice: adding
  // leads is `…/leads/attach-leads`, while removing them is a DELETE on
  // `…/leads` itself, and inboxes use `attach-`/`remove-` prefixes on the
  // campaign. Being one segment out returns a plain 404 that reads exactly like
  // "EmailBison cannot do this" — which is what it cost me the first time.

  /**
   * Creates or updates up to 500 leads by email (POST /api/leads/create-or-update/multiple), with the fields the
   * Database app's enrichment worker gives a lead (prospect-sync/lead-map.ts). "patch" (the default) changes only the
   * fields sent and keeps the rest of a lead that exists; "put" replaces them all, as the worker does. The answer
   * lists the leads it took; a personal-domain address the workspace does not accept is left out of it.
   */
  async upsertLeads(leads: ReadonlyArray<Record<string, unknown>>, existing: "put" | "patch" = "patch") {
    return this.request<{ data?: Array<{ id: number | string; email?: string }> }>(`/api/leads/create-or-update/multiple`, {
      method: "POST",
      body: JSON.stringify({ existing_lead_behavior: existing, leads }),
    });
  }

  /**
   * Adds existing leads to a campaign. Idempotent: EmailBison replies
   * "Existing leads were not added" rather than duplicating them.
   *
   * THIS IS A COPY, NOT A MOVE — the leads stay in every campaign they were
   * already in. A move is this followed by `removeLeadsFromCampaign` on the
   * source, and that second call is the one that changes history.
   */
  async attachLeadsToCampaign(campaignId: number, leadIds: number[], opts: { allowParallel?: boolean } = {}) {
    // allowParallel: EmailBison's allow_parallel_sending — add a lead even while another campaign is emailing it
    // (measured 19 Nov: refused without it, added with it). Off unless a caller asks.
    return this.request<{ data?: { success?: boolean; message?: string } }>(
      `/api/campaigns/${campaignId}/leads/attach-leads`,
      { method: "POST", body: JSON.stringify(opts.allowParallel ? { lead_ids: leadIds, allow_parallel_sending: true } : { lead_ids: leadIds }) },
    );
  }

  /**
   * One page of a campaign's leads BY NUMBER (15 rows), with the page count —
   * so many pages can be read at once (Duplicate & Renew: 4,668 leads in 12 s
   * against ~95 s by cursor). Page numbers stop at 1,000 (15,000 leads): the
   * caller falls back to the cursor walk past that. Each row carries the lead's
   * own status and a `lead_campaign_data` row per campaign it is on.
   */
  async getCampaignLeadsPage(campaignId: number, page: number): Promise<{ rows: EBCampaignLeadRow[]; lastPage: number; total: number }> {
    const response = await this.request<Paginated<EBCampaignLeadRow>>(`/api/campaigns/${campaignId}/leads?page=${page}`);
    return {
      rows: response?.data ?? [],
      lastPage: Number(response?.meta?.last_page ?? 1),
      total: Number(response?.meta?.total ?? 0),
    };
  }

  /**
   * One page of a campaign's inboxes BY NUMBER (15 rows), with the page count —
   * read many at once: LIV Indy's 1,769 inboxes in 4.4 s against 29 s by
   * cursor (measured 19 Nov, same 1,769 ids either way).
   */
  async getCampaignSenderEmailsPage(campaignId: number, page: number): Promise<{ rows: EBSenderEmail[]; lastPage: number; total: number }> {
    const response = await this.request<Paginated<EBSenderEmail>>(`/api/campaigns/${campaignId}/sender-emails?page=${page}`);
    return {
      rows: response?.data ?? [],
      lastPage: Number(response?.meta?.last_page ?? 1),
      total: Number(response?.meta?.total ?? 0),
    };
  }

  /** Every lead row of a campaign by cursor — for campaigns past page-number reach. */
  async getAllCampaignLeadRows(campaignId: number): Promise<EBCampaignLeadRow[]> {
    return this.fetchAllPages<EBCampaignLeadRow>(`/api/campaigns/${campaignId}/leads`);
  }

  /**
   * EmailBison's own MOVE: the leads stop on `fromId` (their row there stays,
   * reading stopped / stopped_moved_another_campaign — history kept) and start
   * on `toId`. Measured 19 Nov on throwaways: works from a running or a paused
   * campaign into a draft; repeating it is harmless. WITHOUT allowParallel a
   * lead that is ALSO In Sequence on a third campaign is stopped on `fromId`
   * and NOT added to `toId` (dropped from both). WITH it every lead is added
   * to `toId` but stays In Sequence on `fromId` (still there 4 minutes later):
   * a copy — renew then stops the ones that arrived (stopFutureEmails).
   */
  async moveLeadsToCampaign(fromId: number, toId: number, leadIds: number[], opts: { allowParallel?: boolean } = {}) {
    // allowParallel: allow_parallel_sending, so a lead another campaign is emailing is moved too, not dropped.
    return this.request<{ data?: { success?: boolean; message?: string } }>(
      `/api/campaigns/${fromId}/leads/move-to-another-campaign`,
      { method: "POST", body: JSON.stringify(opts.allowParallel ? { target_campaign_id: toId, lead_ids: leadIds, allow_parallel_sending: true } : { target_campaign_id: toId, lead_ids: leadIds }) },
    );
  }

  /**
   * Stops future emails to these leads on THIS campaign only (their row there reads stopped / stopped_manually; their
   * other campaigns are untouched — measured 19 Nov). Duplicate & Renew uses it after a parallel-sending move, which
   * adds a lead to the new campaign but leaves it In Sequence on the old one.
   */
  async stopFutureEmails(campaignId: number, leadIds: number[]) {
    return this.request<{ data?: { success?: boolean; message?: string } }>(
      `/api/campaigns/${campaignId}/leads/stop-future-emails`,
      { method: "POST", body: JSON.stringify({ lead_ids: leadIds }) },
    );
  }

  /** A campaign's sending schedule: days, start/end time, timezone. */
  async getCampaignSchedule(campaignId: number): Promise<EBCampaignSchedule | null> {
    const response = await this.request<{ data?: EBCampaignSchedule | null }>(`/api/campaigns/${campaignId}/schedule`);
    return response?.data ?? null;
  }

  /** Every campaign whose name contains `term` (EmailBison's own search, all pages). */
  async searchCampaigns(term: string): Promise<EBCampaign[]> {
    return this.fetchAllPages<EBCampaign>("/api/campaigns", { search: term });
  }

  /** Attaches a whole lead list. */
  async attachLeadListToCampaign(campaignId: number, leadListId: number) {
    return this.request<{ data?: { success?: boolean; message?: string } }>(
      `/api/campaigns/${campaignId}/leads/attach-lead-list`,
      { method: "POST", body: JSON.stringify({ lead_list_id: leadListId }) },
    );
  }

  /**
   * Removes leads from THIS campaign only. The leads themselves survive, as
   * does their membership of every other campaign, and so does the send history
   * — removal stops future emails, it does not unsend past ones.
   */
  async removeLeadsFromCampaign(campaignId: number, leadIds: number[]) {
    return this.request<{ data?: { success?: boolean; message?: string } }>(
      `/api/campaigns/${campaignId}/leads`,
      { method: "DELETE", body: JSON.stringify({ lead_ids: leadIds }) },
    );
  }

  /** Idempotent: re-attaching replies "These emails already exist on this campaign". */
  async attachSenderEmails(campaignId: number, senderEmailIds: number[]) {
    return this.request<{ data?: { success?: boolean; message?: string } }>(
      `/api/campaigns/${campaignId}/attach-sender-emails`,
      { method: "POST", body: JSON.stringify({ sender_email_ids: senderEmailIds }) },
    );
  }

  async removeSenderEmails(campaignId: number, senderEmailIds: number[]) {
    return this.request<{ data?: { success?: boolean; message?: string } }>(
      `/api/campaigns/${campaignId}/remove-sender-emails`,
      { method: "DELETE", body: JSON.stringify({ sender_email_ids: senderEmailIds }) },
    );
  }

  /**
   * How many leads a campaign actually holds, in ONE call.
   *
   * The authority on what an attach or remove really did. EmailBison reports
   * `success: true` on an attach even when it silently drops leads it will not
   * accept — a `bounced` lead is refused without a word — so the only honest
   * "applied" figure is the difference in this number, never the length of the
   * array we sent.
   */
  /** The workspace's tags — including the mail-server tags EmailBison puts on every lead. */
  async listTags(): Promise<{ id: number; name: string }[]> {
    const response = await this.request<{ data?: { id: number; name: string }[] }>(`/api/tags`);
    return response?.data ?? [];
  }

  /** Ids of a campaign's leads that carry one tag (every page, by cursor). */
  async campaignLeadIdsWithTag(campaignId: number, tagId: number): Promise<number[]> {
    const rows = await this.fetchAllPages<{ id: number }>(`/api/campaigns/${campaignId}/leads`, {
      "filters[tag_ids][]": tagId,
    });
    return rows.map((r) => r.id);
  }

  /**
   * This campaign's leads matching a term — with an email address, the lead
   * itself if it is on the campaign (checked 9 Oct: 1 hit when attached, 0 once
   * removed). `total` says whether the search actually narrowed.
   */
  async searchCampaignLeads(campaignId: number, term: string): Promise<{ total: number; leadIds: number[] }> {
    const response = await this.request<{ data?: Array<{ id: number }>; meta?: { total?: number } }>(
      `/api/campaigns/${campaignId}/leads?search=${encodeURIComponent(term)}`,
    );
    return {
      total: Number(response?.meta?.total ?? response?.data?.length ?? 0),
      leadIds: (response?.data ?? []).map((r) => Number(r.id)),
    };
  }

  async getCampaignLeadCount(campaignId: number): Promise<number> {
    const response = await this.request<{ meta?: { total?: number } }>(
      `/api/campaigns/${campaignId}/leads?page=1`,
    );
    return Number(response?.meta?.total ?? 0);
  }

  /**
   * How many inboxes a campaign has, in ONE call.
   *
   * The full list is ~45 pages and 12.6 seconds; this is one page and 0.76,
   * because the count rides on `meta.total`. Used to put the headline number on
   * screen while the walk that produces the list is still running.
   */
  async getCampaignSenderEmailCount(campaignId: number): Promise<number> {
    const response = await this.request<{ meta?: { total?: number } }>(
      `/api/campaigns/${campaignId}/sender-emails?page=1`,
    );
    return Number(response?.meta?.total ?? 0);
  }

  /** The inboxes currently sending for a campaign, all pages. */
  async getCampaignSenderEmails(campaignId: number) {
    return this.fetchAllPages<EBSenderEmail>(
      `/api/campaigns/${campaignId}/sender-emails`,
    );
  }

  /**
   * Creates an empty campaign.
   *
   * `lead_ids` and `lead_list_id` are accepted and SILENTLY IGNORED here —
   * verified. Leads go on afterwards, via attachLeadsToCampaign.
   */
  async createCampaign(name: string, opts: { retry?: RetryMode } = {}) {
    return this.request<{ data?: EBCampaign }>("/api/campaigns", {
      method: "POST",
      body: JSON.stringify({ name, type: "outbound" }),
    }, { retry: opts.retry === undefined || opts.retry === true ? "rate-limited" : opts.retry });
  }

  async deleteCampaign(id: number) {
    return this.request<unknown>(`/api/campaigns/${id}`, { method: "DELETE" });
  }

  /**
   * The upcoming send forecast, all pages (§10).
   *
   * Paginated — 15 campaigns per page — so the single-page call this replaces
   * would silently under-report the day's volume once the workspace grew past
   * one page. It already has two. This endpoint pages by NUMBER and ignores
   * cursor mode; `fetchAllPages` reads it either way (13 Oct).
   */
  async getAllSendingSchedules(
    day: "today" | "tomorrow" | "day_after_tomorrow" = "today",
  ): Promise<Array<{ campaign_id: number; emails_being_sent: number }>> {
    return this.fetchAllPages<{ campaign_id: number; emails_being_sent: number }>(
      "/api/campaigns/sending-schedules",
      { day },
    );
  }

  async getSendingSchedules(
    day: "today" | "tomorrow" | "day_after_tomorrow" = "today",
  ) {
    return this.request<Paginated<unknown>>(
      `/api/campaigns/sending-schedules?day=${day}`,
    );
  }

  // --- sender emails ---------------------------------------------------------

  async getAllSenderEmails(): Promise<EBSenderEmail[]> {
    return this.fetchAllPages<EBSenderEmail>("/api/sender-emails");
  }

  /**
   * One page of warmup scores for a date range (13 Oct — the Inboxes page).
   *
   * By page NUMBER, not cursor: the list is ~115 pages and the caller reads a
   * few side by side, which a cursor walk cannot do. Well inside the 1,000-page
   * ceiling numbered paging has (that is 15,000 inboxes).
   */
  async getWarmupScoresPage(startDate: string, endDate: string, page: number) {
    const query = new URLSearchParams({ start_date: startDate, end_date: endDate, page: String(page) });
    return this.request<Paginated<{ id: number; warmup_score: number | null }>>(
      `/api/warmup/sender-emails?${query.toString()}`,
    );
  }

  /** The campaigns one inbox is attached to, with each campaign's status. */
  async getSenderEmailCampaigns(senderEmailId: number) {
    return this.fetchAllPages<{ id: number; status: string | null }>(
      `/api/sender-emails/${senderEmailId}/campaigns`,
    );
  }

  // --- replies ---------------------------------------------------------------

  async getRepliesPage(params: {
    page?: number;
    per_page?: number;
    campaign_id?: number;
    folder?: string;
    status?: string;
  } = {}) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) query.set(key, String(value));
    }
    const qs = query.toString();
    return this.request<Paginated<EBReply>>(
      `/api/replies${qs ? `?${qs}` : ""}`,
    );
  }

  /**
   * Tracked replies for ONE campaign.
   *
   * This, not `/api/replies`, is the reply source. `/api/replies` is the master
   * inbox: ~1.9M rows, 959K of them our own outbound, most with campaign_id
   * NULL. The campaign-scoped feed returns only genuine tracked replies with a
   * real campaign_id and lead_id.
   */
  /**
   * One page of a campaign's replies, cursor-paged.
   *
   * Per-campaign rather than the global /api/replies, and that is a 17,000x
   * difference: the global endpoint holds every inbound message across every
   * sender inbox — 2,017,465 rows — of which only ~8,000 are tracked replies
   * tied to a campaign send. Walking it would be ~134,000 requests to find 0.4%
   * of what it returns.
   *
   * Cursor rather than page numbers because page mode caps at 1000 pages and
   * stops silently; `per_page` is ignored everywhere, so pages are 15 rows and
   * that ceiling is only 15,000 replies per campaign.
   */
  async getCampaignRepliesPage(campaignId: number, cursor: string | null = null) {
    const query = new URLSearchParams({ pagination_type: "cursor" });
    if (cursor) query.set("cursor", cursor);
    return this.request<Paginated<EBReply>>(
      `/api/campaigns/${campaignId}/replies?${query.toString()}`,
    );
  }

  /**
   * One page of a campaign's SENT emails, cursor-paged.
   *
   * The only source of campaign lead membership. EmailBison exposes no endpoint
   * that lists a campaign's leads — the lead list is workspace-wide and carries
   * no campaign — but every send names both, and carries the whole lead object
   * including its custom variables, so one walk gives membership and lead
   * details together with no per-lead call.
   *
   * CURSOR, not pages, for the same reason as getCampaignRepliesPage: page mode
   * caps at 1,000 pages of 15 and stops silently, and campaign 55 alone has
   * 18,575 sends. Probed 2026-08-06: campaign_ids[], pagination_type=cursor and
   * the scheduled_date_local filter all compose in one request.
   *
   * Not routed through fetchAllPages — that accumulates every row in memory and
   * offers no cursor to persist, which is exactly what a 1,239-page campaign and
   * a resumable backfill need.
   */
  async getSentEmailsPage(
    campaignId: number,
    cursor: string | null = null,
    sentOnOrAfter: string | null = null,
  ) {
    const query = new URLSearchParams({
      status: "sent",
      pagination_type: "cursor",
    });
    query.set("campaign_ids[]", String(campaignId));
    if (cursor) query.set("cursor", cursor);
    if (sentOnOrAfter) {
      query.set("scheduled_date_local[criteria]", ">=");
      query.set("scheduled_date_local[value]", sentOnOrAfter);
    }
    return this.request<Paginated<EBSentEmail>>(`/api/scheduled-emails?${query.toString()}`);
  }

  /**
   * One lead, by id.
   *
   * This is how the Replies view gets its attributes, rather than walking the
   * whole list. Pages are a fixed 15 rows, so a full walk of 69,794 leads is
   * 4,653 SERIAL requests (~25 min, because a cursor cannot be parallelised).
   * Fetching the 6,675 people who have actually replied runs at the client's
   * concurrency of 4, and after the first backfill only new repliers are
   * fetched — which makes the nightly run seconds rather than minutes.
   */
  async getLead(id: number): Promise<EBLead | null> {
    try {
      return this.unwrap(await this.request<EBLead | { data: EBLead }>(`/api/leads/${id}`));
    } catch (error) {
      // A lead deleted in EmailBison is a 404, which is an answer, not a fault.
      if (error instanceof EmailBisonApiError && error.statusCode === 404) return null;
      throw error;
    }
  }

  /**
   * Finds leads by an arbitrary term — used with an email address to resolve an
   * outcome back to the campaign that first contacted that person.
   */
  async searchLeads(term: string): Promise<Array<{ id: number; email?: string }>> {
    const response = await this.request<{ data?: Array<{ id: number; email?: string }> }>(
      `/api/leads?search=${encodeURIComponent(term)}&per_page=5`,
    );
    return response?.data ?? [];
  }

  /**
   * The leads with exactly this address, each with every campaign it is on
   * (`lead_campaign_data`) — one call instead of a search per campaign
   * (checked 26 Oct), and its own status (bounced, unsubscribed, ...). The
   * search is a search, so anything but an exact address match is dropped here.
   */
  async findLeadsByEmail(email: string): Promise<Array<{ id: number; email: string; status: string | null; campaigns: Array<{ campaignId: number; status: string | null }> }>> {
    const want = email.trim().toLowerCase();
    const PER_PAGE = 15;
    const out: Array<{ id: number; email: string; status: string | null; campaigns: Array<{ campaignId: number; status: string | null }> }> = [];
    /*
     * Every page the search returns, up to five: other leads can contain the
     * address (bigjohn@… for john@…), so the exact one is not always on page
     * one. Five pages is 75 near-matches — far beyond any real address.
     */
    for (let page = 1; page <= 5; page++) {
      const response = await this.request<{
        data?: Array<{ id: number; email?: string; status?: string | null; lead_campaign_data?: Array<{ campaign_id?: number | string; status?: string | null }> }>;
        meta?: { last_page?: number };
      }>(`/api/leads?search=${encodeURIComponent(want)}&per_page=${PER_PAGE}&page=${page}`);
      const rows = response?.data ?? [];
      for (const r of rows) {
        if ((r.email ?? "").trim().toLowerCase() !== want) continue;
        out.push({
          id: Number(r.id),
          email: want,
          status: r.status ?? null,
          campaigns: (r.lead_campaign_data ?? [])
            .filter((c) => c.campaign_id != null && Number.isFinite(Number(c.campaign_id)))
            .map((c) => ({ campaignId: Number(c.campaign_id), status: c.status ?? null })),
        });
      }
      const last = Number(response?.meta?.last_page ?? 0);
      if (rows.length < PER_PAGE || (last && page >= last)) break;
    }
    return out;
  }

  /** Sends made to one lead — the source for first_send_at (Median Reply Time). */
  async getLeadSentEmails(leadId: number) {
    return this.request<{ data?: Array<Record<string, unknown>> }>(
      `/api/leads/${leadId}/sent-emails`,
    );
  }

  /** Both reply timings in one call. See the Q16 note in types.ts. */
  async getConversationThread(replyId: number) {
    return this.request<EBConversationThread>(
      `/api/replies/${replyId}/conversation-thread`,
    );
  }

  // --- daily series ----------------------------------------------------------
  // Raw transport only. Endpoint selection and label mapping live in
  // daily-series.ts so there is exactly one place to change if EB moves them.

  async getDailySeries(
    path: string,
    query: URLSearchParams,
  ): Promise<EBDailySeriesResponse> {
    return this.request<EBDailySeriesResponse>(`${path}?${query.toString()}`);
  }
}

/** Builds a client from the environment. Server-only. */
export function createEmailBisonClient(): EmailBisonClient {
  const baseUrl = (
    process.env.ANALYTICS_EMAILBISON_BASE_URL || "https://send.brokerstaffer.com"
  ).replace(/\/$/, "");
  const apiKey = process.env.ANALYTICS_EMAILBISON_API_KEY;

  if (!apiKey) {
    throw new Error(
      "ANALYTICS_EMAILBISON_API_KEY is not set. See .env.example.",
    );
  }

  return new EmailBisonClient({ baseUrl, apiKey });
}
