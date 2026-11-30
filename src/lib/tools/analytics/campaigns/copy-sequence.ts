import { createEmailBisonClient } from "@/lib/tools/analytics/emailbison/client.ts";
import { describeEmailBisonError } from "@/lib/tools/analytics/emailbison/errors.ts";
import { getAnalyticsSupabase as getSupabase } from "@/lib/tools/analytics/supabase";
import type { EBSequenceStep } from "@/lib/tools/analytics/emailbison/types.ts";
import { clientFieldsProblem, fillSteps, usesClientFields } from "./client-fields.ts";
import { clientFieldValuesForCampaign } from "./client-fields-load";

/*
 * Copying a sequence between campaigns (spec §9.4).
 *
 * "Written as a guided flow, because replacing a live campaign's emails is the
 * most consequential thing you can do here."
 *
 * The probe made that concrete. EmailBison has NO replace-a-sequence call:
 * PUT can only update steps that already exist and refuses to delete the ones
 * you omit. So Replace is delete-every-step-then-post-the-new-ones — several
 * calls, no transaction, and a window in which the target campaign has no
 * sequence at all.
 *
 * Which is why the order of operations below is not negotiable:
 *
 *   1. read the target's current steps
 *   2. WRITE THEM TO campaign_audit_log — before touching anything
 *   3. only then delete
 *   4. then post the new steps
 *
 * If step 4 fails, the emails are gone from EmailBison and the audit row is the
 * only copy that exists anywhere. That is the whole reason the spec asks for it.
 */

export type CopyMode = "replace" | "append";

export interface CopyOptions {
  includeVariants: boolean;
  includeAttachments: boolean;
  /*
   * §9.4 step 4: "Choose whether to bring across variants, attachments and copy
   * tags." Tags were never carried, so a copied sequence landed Untagged and
   * dropped out of the Copy & Offer analysis — which is precisely the analysis
   * that told you the sequence was worth copying. Untagged currently carries
   * 1,811 sends, and this is where a good part of that comes from.
   */
  includeCopyTags: boolean;
}

export interface CopyPlanStep {
  order: number;
  subject: string | null;
  waitInDays: number | null;
  threadReply: boolean;
  isVariant: boolean;
  /** First line of the body, so the preview shows what actually gets sent. */
  opening: string | null;
}

export interface CopyPlan {
  sourceId: number;
  sourceName: string;
  targetId: number;
  targetName: string;
  targetStatus: string;
  mode: CopyMode;
  steps: CopyPlanStep[];
  /** What Replace would destroy. Empty for Append. */
  removing: CopyPlanStep[];
  /** Replace cannot proceed — at least one target step has already sent. */
  blocked: boolean;
  warnings: string[];
}

/*
 * EmailBison prepends "Re: " to the subject of any step with thread_reply.
 * Verified: posting "PROBE STEP 2" with thread_reply came back "Re: PROBE
 * STEP 2", and copying an already-threaded step produced "Re: Re: Join a
 * Zillow preferred brokerage?" — so a sequence copied twice grows a prefix
 * each time. EmailBison owns the prefix; we send the bare subject.
 */
function bareSubject(subject: string | null | undefined, threadReply: boolean): string | null {
  if (!subject) return subject ?? null;
  return threadReply ? subject.replace(/^(?:re:\s*)+/i, "") : subject;
}

/** Strips HTML to the first readable line, for the preview (§9.4). */
function opening(body: string | null | undefined): string | null {
  if (!body) return null;
  const text = body
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .trim();
  const line = text.split("\n").find((l) => l.trim().length > 0);
  return line ? line.trim().slice(0, 120) : null;
}

function toPlanStep(step: EBSequenceStep): CopyPlanStep {
  return {
    order: Number(step.order) || 0,
    subject: step.email_subject ?? null,
    waitInDays: Number(step.wait_in_days) || null,
    threadReply: Boolean(step.thread_reply),
    isVariant: Boolean(step.variant),
    opening: opening(step.email_body),
  };
}

async function fetchSteps(campaignId: number): Promise<EBSequenceStep[]> {
  const eb = createEmailBisonClient();
  const payload = await eb.getCampaignSequenceSteps(campaignId);
  return payload?.data?.sequence_steps ?? [];
}

/*
 * The TARGET may legitimately have no sequence at all.
 *
 * EmailBison answers "Sequence steps do not exist for <name>" with HTTP 200 and
 * `{"data": {"success": false, ...}}` — NOT a 4xx. Verified against a campaign
 * created for the purpose. That shape is why assertApplied() exists: a status
 * check alone reads it as success and hands back an undefined step list.
 *
 * Propagating it as an error broke the single most important case this feature
 * exists for — pushing a proven offer into a freshly-created campaign. An empty
 * target is not a failure, it is the normal starting state.
 *
 * Only the target is treated this way. A SOURCE with no sequence really is
 * nothing to copy, and must still say so.
 */
async function fetchTargetSteps(campaignId: number): Promise<EBSequenceStep[]> {
  try {
    return await fetchSteps(campaignId);
  } catch (error) {
    const message = describeEmailBisonError(error).toLowerCase();
    if (message.includes("do not exist") || message.includes("not found")) return [];
    throw error;
  }
}

/*
 * The target's steps that have sent (EmailBison refuses to delete those).
 * One row per step per day, so a long campaign passes 1,000 rows: paged, and a
 * failed read throws — "nothing has sent" must never be a read error.
 */
async function sentStepIds(campaignId: number): Promise<Set<number>> {
  const sb = getSupabase();
  const out = new Set<number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from("campaign_step_stats_daily")
      .select("sequence_step_id, stat_date")
      .eq("campaign_id", campaignId)
      .gt("sent", 0)
      .order("sequence_step_id")
      .order("stat_date")
      .range(from, from + 999);
    if (error) throw new Error(`campaign_step_stats_daily: ${error.message}`);
    for (const row of (data ?? []) as Array<{ sequence_step_id: number }>) out.add(row.sequence_step_id);
    if (!data || data.length < 1000) return out;
  }
}

/** An error after which EmailBison may still have made the change (a 5xx, or no answer at all). */
function mayHaveLanded(error: unknown): boolean {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" ? status >= 500 : true;
}

/** Builds the preview the operator confirms against. Reads only. */
export async function planCopy(
  sourceId: number,
  targetId: number,
  mode: CopyMode,
  options: CopyOptions,
  teamId: number,
): Promise<CopyPlan> {
  const sb = getSupabase();

  const [{ data: campaigns }, sourceSteps, targetSteps] = await Promise.all([
    sb.from("campaigns").select("id, name, status").eq("team_id", teamId).in("id", [sourceId, targetId]),
    fetchSteps(sourceId),
    fetchTargetSteps(targetId),
  ]);

  const source = campaigns?.find((c) => c.id === sourceId);
  const target = campaigns?.find((c) => c.id === targetId);
  if (!source) throw new Error(`Source campaign ${sourceId} is not in the local cache.`);
  if (!target) throw new Error(`Target campaign ${targetId} is not in the local cache.`);

  /*
   * EmailBison refuses to delete a step that has already sent: "The sequence
   * step can not be deleted as emails have already been sent out for it."
   *
   * That makes Replace impossible on most real campaigns, and finding out
   * halfway through a delete loop is the worst time to learn it. The local
   * step-stats cache already knows which steps have volume, so the preview can
   * say so before anything is touched.
   */
  const blocked = mode === "replace" && targetSteps.length ? await sentStepIds(targetId) : new Set<number>();

  const selected = options.includeVariants
    ? sourceSteps
    : sourceSteps.filter((s) => !s.variant);

  const warnings: string[] = [];

  if (["active", "queued", "launching"].includes(target.status)) {
    // The one that matters most: the target is sending RIGHT NOW.
    warnings.push(
      `"${target.name}" is ${target.status} — it is sending. Its next emails will use the new sequence.`,
    );
  }
  if (mode === "replace" && targetSteps.length) {
    const undeletable = targetSteps.filter((s) => blocked.has(s.id));
    if (undeletable.length) {
      // Not a warning — Replace simply cannot work here.
      warnings.push(
        `Replace will FAIL: ${undeletable.length} of these ${targetSteps.length} steps have already sent emails, and EmailBison refuses to delete those. Use Append instead.`,
      );
    } else {
      warnings.push(
        `EmailBison has no atomic replace. ${targetSteps.length} existing ${
          targetSteps.length === 1 ? "step" : "steps"
        } will be deleted before the new ones are created; if creation then fails, the campaign is left with no sequence. The old sequence is recorded in Activity first.`,
      );
    }
  }
  if (!options.includeVariants && sourceSteps.some((s) => s.variant)) {
    warnings.push(
      `${sourceSteps.filter((s) => s.variant).length} variant(s) will not be copied.`,
    );
  }
  if (options.includeAttachments && sourceSteps.some((s) => s.attachments)) {
    warnings.push("Attachments are copied by reference — verify them on the target afterwards.");
  }
  if (!selected.length) {
    warnings.push("The source has no steps to copy.");
  }

  return {
    sourceId,
    sourceName: source.name,
    targetId,
    targetName: target.name,
    targetStatus: target.status,
    mode,
    steps: selected.map(toPlanStep).sort((a, b) => a.order - b.order),
    removing: mode === "replace" ? targetSteps.map(toPlanStep).sort((a, b) => a.order - b.order) : [],
    blocked: targetSteps.some((s) => blocked.has(s.id)),
    warnings,
  };
}

export interface CopyOutcome {
  ok: boolean;
  created: number;
  deleted: number;
  error?: string;
  /** Set when the target was left without a sequence. Loud on purpose. */
  targetLeftEmpty?: boolean;
  /**
   * Set when the target may now hold the old emails AND the new ones (a Replace
   * whose delete was refused after the new ones went in), or may hold the new
   * ones although an error came back. Never to be retried blind: a retry
   * appends the sequence again.
   */
  checkFirst?: boolean;
  /** Copy dimensions carried across, when asked for (§9.4). */
  tagsCopied?: number;
}

/**
 * Performs the copy.
 *
 * Variant handling: EmailBison accepts `variant_from_step` — an ORDER within
 * the same request — which is the only way to attach a variant to a step that
 * doesn't exist yet. Carrying the source's `variant_from_step_id` across would
 * point at a step in the SOURCE campaign, silently attaching the target's
 * variant to another campaign's step.
 */
export async function applyCopy(
  sourceId: number,
  targetId: number,
  mode: CopyMode,
  options: CopyOptions,
  actor: string,
  teamId: number,
): Promise<CopyOutcome> {
  const sb = getSupabase();
  const eb = createEmailBisonClient();

  const [sourceSteps, targetSteps] = await Promise.all([
    fetchSteps(sourceId),
    fetchTargetSteps(targetId),
  ]);

  const { data: campaigns } = await sb
    .from("campaigns")
    .select("id, name")
    .eq("team_id", teamId)
    .in("id", [sourceId, targetId]);
  const target = campaigns?.find((c) => c.id === targetId);
  const source = campaigns?.find((c) => c.id === sourceId);

  let selected = (options.includeVariants ? sourceSteps : sourceSteps.filter((s) => !s.variant))
    .slice()
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));

  /*
   * {CLIENT_AREA} / {CLIENT_ALIAS} in the source (13 Oct — client-fields.ts):
   * filled for the TARGET's client, which is the point of copying a template
   * into a client's campaign. Decided before the snapshot and before any
   * write, so a refusal leaves the target exactly as it was. A source with no
   * client field is not touched and no client is looked up.
   */
  if (usesClientFields(selected.flatMap((s) => [s.email_subject, s.email_body]))) {
    let values;
    try {
      values = await clientFieldValuesForCampaign("emailbison", targetId);
    } catch (error) {
      return {
        ok: false, created: 0, deleted: 0,
        error: `The source uses a client field, and this campaign's client could not be looked up, so nothing was copied. ${error instanceof Error ? error.message : ""}`.trim(),
      };
    }
    const filled = fillSteps(selected, values);
    const problem = clientFieldsProblem(filled.missing, values);
    if (problem) return { ok: false, created: 0, deleted: 0, error: problem.replace("cannot be saved with it", "cannot be copied in with it") };
    selected = filled.value;
  }

  /*
   * Replace cannot delete a step that has sent, and the new emails go in
   * BEFORE the old ones are deleted — so finding that out at the delete left
   * the campaign sending the old sequence followed by the new one. The preview
   * says so, but it can be minutes old and Push never shows it per campaign:
   * checked again here, before anything is written.
   */
  // Replacing with nothing would delete every old email until EmailBison refuses the last one.
  if (mode === "replace" && targetSteps.length && !selected.length) {
    return { ok: false, created: 0, deleted: 0, error: "The source has no emails to copy, so nothing was replaced." };
  }
  if (mode === "replace" && targetSteps.length) {
    let sent: Set<number>;
    try {
      sent = await sentStepIds(targetId);
    } catch (error) {
      return {
        ok: false, created: 0, deleted: 0,
        error: `Whether this campaign's emails have sent could not be checked, so nothing was replaced. ${error instanceof Error ? error.message : ""}`.trim(),
      };
    }
    const undeletable = targetSteps.filter((step) => sent.has(step.id)).length;
    if (undeletable) {
      return {
        ok: false, created: 0, deleted: 0,
        error: `Nothing was changed: ${undeletable} of this campaign's ${targetSteps.length} emails have already sent, and EmailBison refuses to delete those, so Replace cannot work here. Use Append instead.`,
      };
    }
  }

  /*
   * THE SNAPSHOT. Written before a single destructive call, and containing the
   * full body of every step — not a summary. After the deletes below, this row
   * is the only place the target's previous emails still exist — so a copy
   * whose snapshot was not saved does not go ahead.
   */
  const { data: snapshot, error: snapshotError } = await sb
    .from("campaign_audit_log")
    .insert({
      team_id: teamId,
      campaign_id: targetId,
      campaign_name: target?.name ?? `#${targetId}`,
      action: "copy-sequence",
      actor,
      status: "ok",
      before_state: {
        mode,
        from: { id: sourceId, name: source?.name ?? null },
        previousSequence: targetSteps.map((s) => ({
          id: s.id,
          order: s.order,
          email_subject: s.email_subject,
          email_body: s.email_body,
          wait_in_days: s.wait_in_days,
          variant: s.variant,
          variant_from_step_id: s.variant_from_step_id,
          thread_reply: s.thread_reply,
        })),
      },
      after_state: null,
    })
    .select("id")
    .single();
  if (snapshotError || !snapshot?.id) {
    return {
      ok: false, created: 0, deleted: 0,
      error: `The campaign's current emails could not be recorded in Activity first, so nothing was copied. ${snapshotError?.message ?? ""}`.trim(),
    };
  }

  let deleted = 0;
  // How many new emails went in (null until the create call came back): the catch below must say what the campaign holds.
  let created: number | null = null;
  try {
    /*
     * CREATE FIRST, DELETE LAST — even for Replace.
     *
     * EmailBison refuses to remove a campaign's final step: "Woops, you need at
     * least one sequence step". Deleting everything up front therefore fails on
     * the last one, and by then the other steps are already gone — the campaign
     * is left with a single orphaned step and the copy reports an error.
     *
     * It went unnoticed because Replace into an EMPTY campaign has nothing to
     * delete and works fine; it only breaks when replacing a real sequence,
     * which is the case that matters. Reproduced on the OpsLabs test campaign:
     * deleted 3 of 4, then failed.
     *
     * The sequence editor's PUT route already documents this rule — "deletes
     * run LAST so a sequence is never briefly empty" — and this path simply did
     * not follow it.
     *
     * The new steps are appended after the existing ones and the originals are
     * removed afterwards, which leaves the survivors numbered from
     * targetSteps.length + 1. They are renumbered below.
     */
    const offset = targetSteps.length;
    const orderOf = new Map<number, number>();
    selected.forEach((step, index) => orderOf.set(step.id, offset + index + 1));

    const payload = selected.map((step) => {
      const body: Record<string, unknown> = {
        email_subject: bareSubject(step.email_subject, Boolean(step.thread_reply)),
        email_body: step.email_body,
        order: orderOf.get(step.id),
        wait_in_days: Number(step.wait_in_days) || 0,
        variant: Boolean(step.variant),
        thread_reply: Boolean(step.thread_reply),
      };
      if (options.includeAttachments && step.attachments) {
        body.attachments = step.attachments;
      }
      if (step.variant && step.variant_from_step_id != null) {
        // Order within THIS request, never the source's step id.
        const parentOrder = orderOf.get(step.variant_from_step_id);
        if (parentOrder) body.variant_from_step = parentOrder;
        else body.variant = false; // parent wasn't copied; keep it as a plain step
      }
      return body;
    });

    if (payload.length) {
      await eb.createSequenceSteps(targetId, target?.name ?? "Sequence", payload);
    }
    created = payload.length;

    if (mode === "replace") {
      // Serial, not concurrent: a partial failure should stop rather than race
      // ahead and delete more than it can report. Safe now — the replacements
      // already exist, so the campaign is never without a sequence.
      for (const step of targetSteps) {
        await eb.deleteSequenceStep(step.id);
        deleted++;
      }
    }

    /*
     * Carry the copy dimensions over, matched by POSITION.
     *
     * EmailBison does not return the ids it just created, and re-reading the
     * target's sequence is the only way to learn them. Matching by order rather
     * than by subject because a subject can repeat across steps (every
     * follow-up here inherits the opener's) while position is unique.
     *
     * Failing here must NOT fail the copy: the sequence is already live on
     * EmailBison at this point, and reporting an error the operator would
     * retry — re-running a Replace — is far worse than an untagged sequence
     * they can tag in a click.
     */
    /*
     * Re-read what EmailBison actually created. It does not return the ids it
     * minted, and everything below needs them: renumbering, our own cache, and
     * the copy tags.
     */
    let tagsCopied = 0;
    if (payload.length) {
      try {
        const written = await eb.getCampaignSequenceSteps(targetId);
        const all = (written?.data?.sequence_steps ?? []).slice();
        const removedIds = new Set(mode === "replace" ? targetSteps.map((s) => s.id) : []);
        const created = all
          .filter((step) => !removedIds.has(step.id))
          .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));

        /*
         * Renumber after a Replace. The new steps were appended past the old
         * ones, so once the originals are gone they start at
         * targetSteps.length + 1 — the sequence would read "Step 5, Step 6"
         * with no steps 1-4, and step order is what the whole table sorts by.
         */
        if (mode === "replace" && offset > 0 && written?.data?.sequence_id) {
          try {
            await eb.updateSequenceSteps(
              written.data.sequence_id,
              target?.name ?? "Sequence",
              /*
               * Renumber the SEQUENCE steps only. A variant is an alternative
               * wording of a step, not a position in the sequence — EmailBison
               * stores its order as null. Numbering it alongside the others
               * gave a variant order=2 next to a real step 2 and shifted the
               * rest, so variants keep whatever order they arrived with.
               */
              (() => {
                let position = 0;
                return created.map((step) => ({
                  id: step.id,
                  order: step.variant ? step.order : ++position,
                }));
              })(),
            );
          } catch {
            // Cosmetic only — the steps exist in the right relative order.
          }
        }

        /*
         * Cache the new steps BEFORE tagging them. copy_tags.sequence_step_id
         * is a foreign key into sequence_steps, and the ids EmailBison just
         * minted are not in our cache until sync-steps runs — so writing tags
         * first violates the constraint. The first version did exactly that,
         * and because the Supabase client RETURNS errors rather than throwing,
         * it cheerfully reported "2 tags copied" while writing none.
         *
         * It also makes the copied sequence visible immediately rather than
         * after the next sweep.
         */
        const stepRows = created.map((step, index) => ({
          id: step.id,
          campaign_id: targetId,
          team_id: teamId,
          sequence_id: written?.data?.sequence_id ?? null,
          step_order: Number(step.order) || null,
          email_subject: step.email_subject ?? null,
          email_body: step.email_body ?? null,
          wait_in_days: Number(step.wait_in_days) || null,
          is_variant: Boolean(step.variant),
          variant_from_step_id: step.variant_from_step_id ?? null,
          thread_reply: Boolean(step.thread_reply),
          attachments: step.attachments ?? [],
          synced_at: new Date().toISOString(),
        }));

        if (stepRows.length) {
          const { error: cacheError } = await sb
            .from("sequence_steps")
            .upsert(stepRows, { onConflict: "id" });
          if (cacheError) throw new Error(cacheError.message);
        }

        if (mode === "replace" && targetSteps.length) {
          // The originals are gone from EmailBison; drop them here too, or the
          // table shows the replaced sequence alongside the new one.
          await sb.from("sequence_steps").delete().in("id", targetSteps.map((s) => s.id));
        }

        if (options.includeCopyTags) {
          const { data: sourceTags } = await sb
            .from("copy_tags")
            .select("sequence_step_id, dimension, value, source")
            .in("sequence_step_id", selected.map((s) => s.id));

          const byStep = new Map<number, Array<{ dimension: string; value: string; source: string }>>();
          for (const tag of sourceTags ?? []) {
            const list = byStep.get(tag.sequence_step_id) ?? [];
            list.push({ dimension: tag.dimension, value: tag.value, source: tag.source });
            byStep.set(tag.sequence_step_id, list);
          }

          // Matched by POSITION: a subject repeats across steps here (every
          // follow-up inherits the opener's) while position is unique.
          const rows: Record<string, unknown>[] = [];
          selected.forEach((sourceStep, index) => {
            const targetStep = created[index];
            if (!targetStep) return;
            for (const tag of byStep.get(sourceStep.id) ?? []) {
              rows.push({
                sequence_step_id: targetStep.id,
                team_id: teamId,
                dimension: tag.dimension,
                value: tag.value,
                // Kept as the source's provenance, so a suggestion stays
                // visibly a suggestion rather than becoming a confirmed choice.
                source: tag.source,
                updated_at: new Date().toISOString(),
              });
            }
          });

          if (rows.length) {
            const { error: tagError } = await sb
              .from("copy_tags")
              .upsert(rows, { onConflict: "sequence_step_id,dimension" });
            // Only count what actually landed.
            if (tagError) throw new Error(tagError.message);
            tagsCopied = rows.length;
          }
        }
      } catch {
        // The sequence is live on EmailBison by this point. An untagged or
        // not-yet-cached copy is recoverable in a click; failing the whole
        // operation would invite a retry that replaces the sequence again.
      }
    }

    await sb
      .from("campaign_audit_log")
      .update({ after_state: { created: payload.length, deleted, mode } })
      .eq("id", snapshot.id);

    return { ok: true, created: payload.length, deleted, tagsCopied };
  } catch (error) {
    const raw = describeEmailBisonError(error);
    /*
     * Say what the campaign holds now. The new emails go in first, so a
     * failure after that (a Replace's delete refused) leaves the old and the
     * new together — reported as "nothing created" before, and the Push
     * panel's Retry then appended the sequence once more. A create that came
     * back 5xx or with no answer may have gone in all the same.
     */
    const leftOld = targetSteps.length - deleted;
    const message = created !== null
      ? `${raw} — the new emails WERE added (${created}), and ${leftOld} of the ${targetSteps.length} old ones are still there: this campaign now has both. Its previous steps are in its Activity tab. Do not run the copy again; fix the sequence by hand.`
      : mayHaveLanded(error)
        ? `${raw} — EmailBison may have added the new emails anyway. Look at this campaign's sequence before trying again.`
        : raw;
    const checkFirst = created !== null || mayHaveLanded(error);

    await sb
      .from("campaign_audit_log")
      .update({
        status: "error",
        error: message,
        after_state: { created: created ?? 0, deleted, mode, checkFirst },
      })
      .eq("id", snapshot.id);

    return { ok: false, created: created ?? 0, deleted, error: message, checkFirst };
  }
}
