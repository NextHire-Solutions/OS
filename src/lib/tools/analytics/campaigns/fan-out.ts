import { randomUUID } from "node:crypto";
import { createEmailBisonClient } from "@/lib/tools/analytics/emailbison/client.ts";
import { describeEmailBisonError } from "@/lib/tools/analytics/emailbison/errors.ts";
import { healthyOnly } from "./attach-health-io.ts";
import { getAnalyticsSupabase as getSupabase } from "@/lib/tools/analytics/supabase";
import { renderName } from "./fan-out-name.ts";
import { clientFieldsProblem } from "./client-fields.ts";
import { clientFieldValuesForClient, fillCampaignSequence } from "./client-fields-load";

/*
 * One template campaign → one real campaign per client.
 *
 * Set a campaign up once, pick five clients, get five campaigns: each with the
 * sequence copied, its inboxes attached, and its own name. It replaces building
 * the same thing five times by hand.
 *
 * WHY NOT ONE CAMPAIGN SHARED BY FIVE CLIENTS. Because the arithmetic breaks.
 * campaign_clients is keyed one client per campaign, and every client number in
 * the product — the KPI band, the Clients table, Attribution — is a rollup over
 * the campaigns belonging to that client. A campaign counted under five clients
 * would make the Clients table sum to five times the band, and splitting its
 * sends between them needs a rule nobody has. One campaign per client keeps
 * every existing number correct and costs only that there are five to manage.
 *
 * LEADS ARE NOT COPIED, DELIBERATELY. The whole point is that these campaigns
 * go to DIFFERENT audiences — that is what makes them different clients. Copying
 * the template's leads would mail one client's list under another's name, which
 * is the worst thing this feature could do. They land empty, ready for leads.
 */

export interface FanOutTarget {
  clientId: string;
  clientName: string;
  ok: boolean;
  campaignId: number | null;
  name: string;
  steps: number;
  inboxes: number;
  error?: string;
  /** Something the reader must know about a campaign that WAS built — e.g. client fields it could not fill. */
  note?: string;
}

export interface FanOutSummary {
  batchId: string;
  created: number;
  failed: number;
  targets: FanOutTarget[];
}

export async function fanOutToClients(
  sourceCampaignId: number,
  clientIds: string[],
  nameTemplate: string,
  options: { copyInboxes: boolean },
  actor: string,
  teamId: number,
): Promise<FanOutSummary> {
  const sb = getSupabase();
  const eb = createEmailBisonClient();
  const batchId = randomUUID();

  const { data: clientRows } = await sb
    .from("clients")
    .select("id, name")
    .eq("team_id", teamId)
    .in("id", clientIds);
  const clients = (clientRows ?? []) as Array<{ id: string; name: string }>;

  /*
   * The source's inboxes are read ONCE and reused for every target. Reading
   * them per client would be ~45 pages each, and they cannot change midway.
   */
  let senderIds: number[] = [];
  // Only the healthy ones go onto the new campaigns (20 Nov, attach-health.ts): judged once, for every target.
  let inboxNote: string | null = null;
  if (options.copyInboxes) {
    const senders = await eb.getCampaignSenderEmails(sourceCampaignId);
    const health = await healthyOnly(senders.map((s) => s.id).filter(Boolean));
    senderIds = health.ids;
    inboxNote = health.note;
  }

  const summary: FanOutSummary = { batchId, created: 0, failed: 0, targets: [] };
  const auditRows: Record<string, unknown>[] = [];
  const mappings: Record<string, unknown>[] = [];

  /*
   * SERIAL. Each target is a duplicate, a rename and up to three inbox writes
   * against the same workspace; running them at once trades a few seconds for
   * several half-built campaigns when the API starts refusing.
   */
  for (const client of clients) {
    const name = renderName(nameTemplate, client.name);
    const target: FanOutTarget = {
      clientId: client.id,
      clientName: client.name,
      ok: false,
      campaignId: null,
      name,
      steps: 0,
      inboxes: 0,
    };

    try {
      const response = await eb.duplicateCampaign(sourceCampaignId);
      const created = Number(response?.data?.id);
      if (!Number.isInteger(created) || created <= 0) {
        throw new Error("EmailBison did not return a new campaign id");
      }
      target.campaignId = created;

      await eb.updateCampaign(created, { name });

      /*
       * The duplicate arrives with the template's sequence, placeholders and
       * all. {CLIENT_AREA} / {CLIENT_ALIAS} are filled HERE for this client —
       * one template, each client's own area (13 Oct — client-fields.ts). A
       * sequence with no client field costs the one read this always did and
       * no write.
       *
       * If they cannot be filled the campaign still exists and is still this
       * client's, so it is reported, not failed — and it cannot be started
       * while a placeholder remains (campaigns/actions.ts).
       */
      try {
        const values = await clientFieldValuesForClient(client.id);
        const result = await fillCampaignSequence(eb, created, name, values);
        target.steps = result.steps;
        const problem = clientFieldsProblem(result.missing, values);
        if (problem) target.note = `Client fields not filled: ${problem.replace(", so the sequence cannot be saved with it", "")}`;
        else if (result.filled) target.note = `${result.filled} client field${result.filled === 1 ? "" : "s"} filled in`;
      } catch (error) {
        // The count is cosmetic; an unfilled client field is not, so it is said.
        target.note = `Could not check the sequence for client fields: ${describeEmailBisonError(error)}. Open its sequence before starting it.`;
      }

      if (senderIds.length) {
        for (let i = 0; i < senderIds.length; i += 250) {
          await eb.attachSenderEmails(created, senderIds.slice(i, i + 250));
        }
        target.inboxes = senderIds.length;
      }
      if (inboxNote) target.note = [target.note, inboxNote].filter(Boolean).join(" ");

      target.ok = true;
      summary.created++;

      /*
       * PINNED AS `manual`. Attribution is normally derived by matching the
       * client's name inside the campaign's name, and sync-clients recomputes
       * every `auto` row on each run. A human picked this client explicitly, so
       * it is pinned — the sync skips manual rows — and the campaign cannot
       * drift to a different client because someone edited its name later.
       */
      mappings.push({
        campaign_id: created,
        client_id: client.id,
        match_method: "manual",
        matched_on: "fan-out",
        confidence: 1,
        ambiguous: false,
        excluded: false,
        exclude_reason: null,
        resolved_at: new Date().toISOString(),
      });
    } catch (error) {
      target.error = describeEmailBisonError(error);
      summary.failed++;
      // Keep going. One client failing says nothing about the next, and
      // stopping would turn one bad target into four unattempted ones.
    }

    summary.targets.push(target);
    auditRows.push({
      team_id: teamId,
      campaign_id: target.campaignId ?? sourceCampaignId,
      campaign_name: name,
      action: "fan-out",
      actor,
      status: target.ok ? "ok" : "error",
      error: target.error ?? null,
      before_state: { source_campaign_id: sourceCampaignId, client: client.name },
      after_state: target.ok
        ? { campaign_id: target.campaignId, steps: target.steps, inboxes: target.inboxes }
        : null,
      batch_id: batchId,
    });
  }

  /*
   * ORDER MATTERS, AND IT BIT.
   *
   * campaign_clients.campaign_id is a FOREIGN KEY to campaigns(id). Writing the
   * mapping alongside the audit rows, before the campaign was cached, meant
   * every mapping failed the constraint — and because the result was never
   * checked, it failed in total silence: the campaigns appeared, the audit was
   * written, and not one of them was attributed to the client that had just
   * been chosen for it. They would have shown as Unassigned.
   *
   * So: cache the campaigns first, then map them, and CHECK BOTH.
   */
  const createdRows = summary.targets
    .filter((t) => t.ok && t.campaignId)
    .map((t) => ({
      id: t.campaignId as number,
      team_id: teamId,
      name: t.name,
      status: "draft",
      synced_at: new Date().toISOString(),
    }));

  /*
   * A failed cache write is NOT thrown: the campaigns exist in EmailBison by
   * now, and throwing answered a bare 500 with no ids, no pins and no audit —
   * and a retry made every campaign again (audit 23 Nov, M7). Each one says
   * what was not done instead; the next campaign sync caches it, and the pin
   * (which needs the cached row) is left for a person, as the note says.
   */
  let cached = true;
  if (createdRows.length) {
    const { error } = await sb.from("campaigns").upsert(createdRows, { onConflict: "id" });
    if (error) {
      cached = false;
      for (const t of summary.targets) {
        if (t.ok) t.error = `Created in EmailBison, but not yet in Campaign Analytics (${error.message}), so it is not linked to ${t.clientName} — link it once the next sync shows it. Do not create it again.`;
      }
    }
  }

  if (cached && mappings.length) {
    const { error } = await sb
      .from("campaign_clients")
      .upsert(mappings, { onConflict: "campaign_id" });
    /*
     * Not fatal to the campaigns — they exist in EmailBison either way, and
     * throwing here would lose the ids the caller needs. Reported per target
     * instead, so the screen cannot claim an attribution that was not written.
     */
    if (error) {
      for (const t of summary.targets) {
        if (t.ok) t.error = `Created, but not linked to the client: ${error.message}`;
      }
    }
  }

  if (auditRows.length) await sb.from("campaign_audit_log").insert(auditRows);

  return summary;
}
