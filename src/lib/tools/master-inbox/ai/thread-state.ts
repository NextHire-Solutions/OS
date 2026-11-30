import { createAdminSupabase } from "@/lib/supabase/admin";

import type { QualificationAnswer, QualificationState } from "./qualification.ts";

/*
 * Where a qualification conversation keeps its place.
 *
 * ---------------------------------------------------------------------------
 * ONE ROW PER (THREAD, AGENT)
 *
 * `agent_thread_state`, from migration 0009. Everything in it is derived from
 * things that really happened — a question we asked, an answer the lead gave,
 * a send the gate refused — so it can always be rebuilt by reading the thread,
 * and losing it costs continuity rather than truth.
 *
 * ---------------------------------------------------------------------------
 * THE TABLE MIGHT NOT BE THERE
 *
 * This code can deploy before migration 0009 runs; the two are in different
 * hands. Every function here therefore reports `available: false` instead of
 * throwing when the table is missing, and the runtime treats that as "no
 * qualification, draft as we always have". The agent keeps working; it simply
 * cannot run a multi-turn script yet. An un-run migration must degrade the
 * feature, never the inbox.
 */

export interface StoredThreadState extends QualificationState {
  id: string;
  workspaceId: string;
  threadId: string;
  agentId: string;
  stopReason: string | null;
  lastInboundMessageId: string | null;
  lastActionAt: string | null;
  sendsAttempted: number;
  sendsMade: number;
  holdReason: string | null;
  heldDraftId: string | null;
  heldAt: string | null;
  handoverAt: string | null;
}

export type StateRead =
  | { available: true; state: StoredThreadState | null }
  | { available: false; reason: string };

/** Postgres/PostgREST's "that relation does not exist" — i.e. un-migrated. */
function isMissingTable(message: string | undefined): boolean {
  const m = (message ?? "").toLowerCase();
  return (
    m.includes("does not exist") ||
    m.includes("could not find the table") ||
    m.includes("schema cache")
  );
}

const COLUMNS =
  "id, workspace_id, thread_id, agent_id, status, step, answers, stop_reason, " +
  "last_inbound_message_id, last_action_at, sends_attempted, sends_made, " +
  "hold_reason, held_draft_id, held_at, handover_at";

function toState(row: Record<string, unknown>): StoredThreadState {
  return {
    id: row.id as string,
    workspaceId: row.workspace_id as string,
    threadId: row.thread_id as string,
    agentId: row.agent_id as string,
    status: (row.status as StoredThreadState["status"]) ?? "qualifying",
    step: Number(row.step ?? 0),
    answers: Array.isArray(row.answers) ? (row.answers as QualificationAnswer[]) : [],
    stopReason: (row.stop_reason as string | null) ?? null,
    lastInboundMessageId: (row.last_inbound_message_id as string | null) ?? null,
    lastActionAt: (row.last_action_at as string | null) ?? null,
    sendsAttempted: Number(row.sends_attempted ?? 0),
    sendsMade: Number(row.sends_made ?? 0),
    holdReason: (row.hold_reason as string | null) ?? null,
    heldDraftId: (row.held_draft_id as string | null) ?? null,
    heldAt: (row.held_at as string | null) ?? null,
    handoverAt: (row.handover_at as string | null) ?? null,
  };
}

export async function loadThreadState(threadId: string, agentId: string): Promise<StateRead> {
  const admin = createAdminSupabase();
  const { data, error } = await admin
    .from("agent_thread_state")
    .select(COLUMNS)
    .eq("thread_id", threadId)
    .eq("agent_id", agentId)
    .maybeSingle();
  if (error) {
    if (isMissingTable(error.message)) return { available: false, reason: "agent_thread_state is missing — run migration 0009" };
    console.error("[agent-state] load failed", error);
    return { available: false, reason: error.message };
  }
  return { available: true, state: data ? toState(data as unknown as Record<string, unknown>) : null };
}

export interface UpsertStateInput {
  workspaceId: string;
  threadId: string;
  agentId: string;
  status?: QualificationState["status"];
  step?: number;
  answers?: QualificationAnswer[];
  stopReason?: string | null;
  lastInboundMessageId?: string | null;
  lastActionAt?: string | null;
  sendsAttempted?: number;
  sendsMade?: number;
  holdReason?: string | null;
  heldDraftId?: string | null;
  heldAt?: string | null;
  handoverAt?: string | null;
}

/**
 * Write the state. Upserts on (thread_id, agent_id) — the unique constraint the
 * migration puts there — so a webhook that fires twice cannot open two rows for
 * one conversation.
 *
 * Returns false rather than throwing: a failure to remember where we are must
 * not fail the draft that was just written.
 */
export async function upsertThreadState(input: UpsertStateInput): Promise<boolean> {
  const admin = createAdminSupabase();
  const row: Record<string, unknown> = {
    workspace_id: input.workspaceId,
    thread_id: input.threadId,
    agent_id: input.agentId,
  };
  if (input.status !== undefined) row.status = input.status;
  if (input.step !== undefined) row.step = input.step;
  if (input.answers !== undefined) row.answers = input.answers;
  if (input.stopReason !== undefined) row.stop_reason = input.stopReason;
  if (input.lastInboundMessageId !== undefined) row.last_inbound_message_id = input.lastInboundMessageId;
  if (input.lastActionAt !== undefined) row.last_action_at = input.lastActionAt;
  if (input.sendsAttempted !== undefined) row.sends_attempted = input.sendsAttempted;
  if (input.sendsMade !== undefined) row.sends_made = input.sendsMade;
  if (input.holdReason !== undefined) row.hold_reason = input.holdReason;
  if (input.heldDraftId !== undefined) row.held_draft_id = input.heldDraftId;
  if (input.heldAt !== undefined) row.held_at = input.heldAt;
  if (input.handoverAt !== undefined) row.handover_at = input.handoverAt;

  const { error } = await admin
    .from("agent_thread_state")
    .upsert(row, { onConflict: "thread_id,agent_id" });
  if (error) {
    if (!isMissingTable(error.message)) console.error("[agent-state] upsert failed", error);
    return false;
  }
  return true;
}

/**
 * Everything a live agent wrote and could not send yet. Drives ai/release.ts.
 *
 * `releasable`: only conversations the release job can still act on — not `stopped` or `handed_over`, which keep
 * their hold_reason for the record (audit, 30 Nov: the 50 oldest were read, so once 50 terminal holds existed the
 * release job saw only them, forever, and replies held outside the send window were never released).
 */
export async function loadHeldStates(workspaceId: string, limit = 50, opts: { releasable?: boolean } = {}): Promise<StoredThreadState[]> {
  const admin = createAdminSupabase();
  let query = admin
    .from("agent_thread_state")
    .select(COLUMNS)
    .eq("workspace_id", workspaceId)
    .not("hold_reason", "is", null);
  if (opts.releasable) query = query.not("status", "in", "(stopped,handed_over)");
  const { data, error } = await query
    .order("held_at", { ascending: true })
    .limit(limit);
  if (error) {
    if (!isMissingTable(error.message)) console.error("[agent-state] held lookup failed", error);
    return [];
  }
  return (data ?? []).map((r) => toState(r as unknown as Record<string, unknown>));
}

export type SendClaim = "claimed" | "lost" | "unavailable" | { error: string };

/**
 * Claim the next automated send on a conversation (audit, 30 Nov): sends_attempted moves from the value this run read
 * to one more, ONLY if no other run has moved it since — a compare-and-set. Two runs that read the same state (a
 * webhook redelivered, a webhook overlapping the release job) used to both pass the gate and both send; now one wins
 * and the other is told "lost". A conversation with no state row yet (expected 0) is claimed by creating the row.
 * "unavailable": the table is not there (migration 0009 not run) — no claim is possible, as before.
 */
export async function claimSendAttempt(input: {
  workspaceId: string;
  threadId: string;
  agentId: string;
  /** sends_attempted as this run read it (0 when it read no row). */
  expected: number;
  now: string;
}): Promise<SendClaim> {
  const admin = createAdminSupabase();
  const { data, error } = await admin
    .from("agent_thread_state")
    .update({ sends_attempted: input.expected + 1, last_action_at: input.now })
    .eq("thread_id", input.threadId)
    .eq("agent_id", input.agentId)
    .eq("sends_attempted", input.expected)
    .select("id");
  if (error) return isMissingTable(error.message) ? "unavailable" : { error: error.message };
  if ((data ?? []).length > 0) return "claimed";
  if (input.expected !== 0) return "lost";
  // No row matched: either another run moved it on, or there is no row yet — create it, unless one appeared.
  const { data: made, error: insErr } = await admin
    .from("agent_thread_state")
    .upsert(
      { workspace_id: input.workspaceId, thread_id: input.threadId, agent_id: input.agentId, sends_attempted: 1, last_action_at: input.now },
      { onConflict: "thread_id,agent_id", ignoreDuplicates: true },
    )
    .select("id");
  if (insErr) return isMissingTable(insErr.message) ? "unavailable" : { error: insErr.message };
  return (made ?? []).length > 0 ? "claimed" : "lost";
}
