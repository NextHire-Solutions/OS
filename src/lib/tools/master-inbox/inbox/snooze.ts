import { getMasterInboxSupabase } from "@/lib/tools/master-inbox/supabase";

/*
 * Snooze / un-snooze one inbox thread — the inbox's Snooze (threads/snooze POST), moved here unchanged on 25 Nov so the
 * Claude connector's inbox_snooze runs exactly the same code; the inbox screen's own route (threads/[threadId]/snooze)
 * uses it too since 30 Nov, with the person who snoozed. Snooze: any earlier pending reminder is dismissed, one new
 * pending reminder (with its optional note) is added, and the thread's status becomes "reminder". Un-snooze: the pending
 * reminder is dismissed and the thread goes back to "open". Nothing leaves the OS.
 */
export type SnoozeResult = { ok: true; remind_at?: string; dismissed?: true } | { ok: false; status: number; error: string };

async function threadOf(threadId: string): Promise<{ id: string; workspace_id: string } | null> {
  const { data: thread } = await getMasterInboxSupabase().from("threads").select("id, workspace_id").eq("id", threadId).maybeSingle();
  return (thread as { id: string; workspace_id: string } | null) ?? null;
}

export async function unsnoozeThread(threadId: string): Promise<SnoozeResult> {
  const thread = await threadOf(threadId);
  if (!thread) return { ok: false, status: 404, error: "Thread not found" };
  const admin = getMasterInboxSupabase();
  const { error: rErr } = await admin.from("reminders").update({ status: "dismissed" }).eq("thread_id", threadId).eq("status", "pending");
  if (rErr) return { ok: false, status: 500, error: `The reminder could not be dismissed: ${rErr.message}` };
  const { error: tErr } = await admin.from("threads").update({ status: "open" }).eq("id", threadId);
  if (tErr) return { ok: false, status: 500, error: `The conversation could not be put back: ${tErr.message}` };
  return { ok: true, dismissed: true };
}

/*
 * The new reminder is written FIRST (audit, 30 Nov): every write's error used to be ignored, so a failed reminder insert
 * still moved the thread to "reminder" and answered ok — a conversation in no view, with nothing to ever bring it back
 * (the connector then reported "snoozed until …"). Now nothing changes unless the reminder was written; only then are
 * the earlier pending reminders dismissed and the thread snoozed, and a failure is reported.
 */
export async function snoozeThread(threadId: string, remindAt: string, note: string | null, userId: string | null = null): Promise<SnoozeResult> {
  const thread = await threadOf(threadId);
  if (!thread) return { ok: false, status: 404, error: "Thread not found" };
  const admin = getMasterInboxSupabase();
  const { data: made, error: insErr } = await admin
    .from("reminders")
    .insert({
      workspace_id: thread.workspace_id,
      thread_id: threadId,
      user_id: userId,
      remind_at: remindAt,
      note,
      status: "pending",
    })
    .select("id")
    .single();
  const reminderId = (made as { id?: string } | null)?.id;
  if (insErr || !reminderId) return { ok: false, status: 500, error: `The reminder could not be saved: ${insErr?.message ?? "no row"}` };
  // Cancel any prior pending reminder so the new one is the only active.
  const { error: dErr } = await admin.from("reminders").update({ status: "dismissed" }).eq("thread_id", threadId).eq("status", "pending").neq("id", reminderId);
  if (dErr) console.error("[snooze] an earlier reminder could not be dismissed", dErr.message);
  const { error: tErr } = await admin.from("threads").update({ status: "reminder" }).eq("id", threadId);
  if (tErr) return { ok: false, status: 500, error: `The conversation could not be snoozed: ${tErr.message}` };
  return { ok: true, remind_at: remindAt };
}
