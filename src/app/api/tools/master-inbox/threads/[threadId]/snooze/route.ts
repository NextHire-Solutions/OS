import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth/workspace";
import { createServerSupabase } from "@/lib/supabase/server";
import { snoozeThread, unsnoozeThread } from "@/lib/tools/master-inbox/inbox/snooze";

// Snoozes (or un-snoozes) a thread. POST body:
//   { remind_at: ISO-8601 string }   -> create reminder + thread.status='reminder'
//   { dismiss: true }                -> drop active reminder + thread.status='open'

export const dynamic = "force-dynamic";

const snoozeSchema = z.object({
  remind_at: z.string().datetime(),
  note: z.string().max(500).optional(),
});

const dismissSchema = z.object({ dismiss: z.literal(true) });

export async function POST(
  request: Request,
  context: { params: Promise<{ threadId: string }> },
) {
  const { threadId } = await context.params;
  const session = await requireSession();

  // Membership check via user-scoped client.
  const supabase = await createServerSupabase();
  const { data: thread } = await supabase
    .from("threads")
    .select("id, workspace_id")
    .eq("id", threadId)
    .maybeSingle();
  if (!thread) return NextResponse.json({ error: "Thread not found" }, { status: 404 });

  const body = await request.json().catch(() => null);

  // Dismiss path: cancel any active reminder and put the thread back in inbox.
  const dismissParse = dismissSchema.safeParse(body);
  if (dismissParse.success) {
    const r = await unsnoozeThread(threadId);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ ok: true, dismissed: true });
  }

  // Snooze path: insert a pending reminder + flip thread status — the shared lib (inbox/snooze.ts), which writes the
  // reminder first and reports a failed write instead of answering ok (audit, 30 Nov).
  const parsed = snoozeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    );
  }
  const r = await snoozeThread(threadId, parsed.data.remind_at, parsed.data.note ?? null, session.user.id ?? null);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });

  return NextResponse.json({ ok: true, remind_at: parsed.data.remind_at });
}
