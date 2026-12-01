import { NextResponse } from "next/server";
import { rosterRowForPortal } from "@/lib/tools/master-inbox/clients/roster-for-portal";

import { requireSession } from "@/lib/auth/workspace";
import { osTable } from "@/lib/clients/os-db";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { introSenderFor } from "@/lib/tools/master-inbox/inbox/intro-sender";
import { directHandoffReason } from "@/lib/tools/master-inbox/relay/settings";
import { storedDelivery } from "@/lib/tools/master-inbox/relay/delivery";
import { SENDING_STUCK_MS, stamp } from "@/lib/tools/master-inbox/relay/wording";
import {
  INTRO_ROW_COLUMNS,
  INTRO_SUBJECT_COLUMN,
  introBrokerage,
  introClientFromRow,
  introReady,
  introText,
  introContactEmails,
  missingIntroFields,
  routeIntro,
  type IntroRoute,
} from "@/lib/tools/master-inbox/inbox/intro-macro";

/*
 * What the composer's Introduce button needs, for this conversation.
 *
 * Answers with the macro already carrying the client's details, and the
 * address to Cc. The lead's values are deliberately left as `{{lead.*}}`
 * tokens: the composer resolves them with the same `substituteVariables` the
 * Templates picker uses, so a macro inserted by the button and one inserted
 * from the picker read identically.
 *
 * Always 200 when the caller is allowed to ask. "This client has no contact
 * yet" is an answer, not an error — the button renders it as a tooltip and
 * disables itself, and an error status would show as a failed request in the
 * console for a perfectly normal state.
 */

export const dynamic = "force-dynamic";

type Unavailable = {
  available: false;
  reason: string;
  clientName?: string;
  /** Nicole's automatic introduction went (or is going) on this conversation: the composer refuses a second at Send. */
  autoIntroduced?: true;
};
type Available = {
  available: true;
  clientName: string;
  /** The macro, client details filled in, `{{lead.*}}` still to resolve. */
  body: string;
  /** The brokerage the subject names: "Intro: {lead first name} & {brokerage}" (6 Oct). */
  brokerage: string;
  /** The client's own subject, `{{lead.*}}` still to resolve. Null is the standard one. */
  subject: string | null;
  /**
   * Every named contact's address, comma-separated, to merge into Cc. Null
   * when none of them has one.
   */
  cc: string | null;
  /*
   * The workspace's "Introduction" label, so the composer can apply it once
   * the introduction has actually been sent. Null when the workspace has no
   * such label, in which case the composer simply does not label — it never
   * invents one, because creating a label here would start the introduction
   * machinery (portal pipeline, Follow Up Boss) on a workspace that has
   * deliberately not set it up.
   */
  introductionLabelId: string | null;
  /*
   * Introductions go out from Nicole (Eddy, 5 Oct): the mailbox to put in
   * From for this conversation, or null with the reason when there is none
   * this platform can send from. See intro-sender.ts.
   */
  sender: { email: string; channelId: string | null; problem: string | null };
  /*
   * Who this lead is introduced to when the client's people have territories
   * (6 Oct): picked by the lead's campaign name. See routeIntro.
   */
  route: IntroRoute;
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ threadId: string }> },
) {
  const { threadId } = await context.params;
  const session = await requireSession();
  const admin = createAdminSupabase();

  const { data: thread, error: threadErr } = await admin
    .from("threads")
    .select("id, workspace_id, client_id, source_provider, campaign_name")
    .eq("id", threadId)
    .maybeSingle();
  if (threadErr) {
    return NextResponse.json({ error: threadErr.message }, { status: 500 });
  }
  if (!thread || thread.workspace_id !== session.activeWorkspace.id) {
    return NextResponse.json({ error: "No such conversation" }, { status: 404 });
  }

  /*
   * Nicole's automatic introduction (1 Dec) already went on this conversation — or is going: a second one from the
   * button would introduce the agent twice. A record that can't be read never blocks the button.
   */
  try {
    const { data: auto } = await osTable("os_brokerage_relays")
      .select("status, from_address, sent_at, decided_at")
      .eq("thread_id", threadId)
      .in("status", ["sending", "sent", "bounced"])
      .limit(5);
    // A send with no answer for ten minutes is never finished by itself (the conversation's line says to check
    // EmailBison): it doesn't keep the button off for good.
    const stuck = (r: Record<string, unknown>) =>
      r.status === "sending" && Date.now() - Date.parse(String(r.decided_at ?? "")) > SENDING_STUCK_MS;
    const went = ((auto ?? []) as Array<Record<string, unknown>>).find((r) => storedDelivery(r.from_address) === "introduction" && !stuck(r));
    if (went) {
      const when = stamp((went.sent_at as string | null) ?? (went.decided_at as string | null), new Date().toISOString());
      return NextResponse.json<Unavailable>({
        available: false,
        autoIntroduced: true,
        reason: went.status === "sending"
          ? "Nicole's automatic introduction is being sent on this conversation right now."
          : `Nicole's automatic introduction already went on this conversation${when ? ` at ${when}` : ""}.`,
      });
    }
  } catch {
    /* unreadable: the button works as ever */
  }

  const clientId = (thread.client_id as string | null) ?? null;
  if (!clientId) {
    return NextResponse.json<Unavailable>({
      available: false,
      reason: "This conversation is not assigned to a client yet.",
    });
  }

  const { data: miClient } = await admin
    .from("clients")
    .select("id, name")
    .eq("id", clientId)
    .maybeSingle();
  const clientName = (miClient?.name as string | undefined) ?? "this client";

  /*
   * The introduction details live on the OS record, keyed to the Master Inbox
   * client by `mi_client_id`. A missing table (migration 0005 not run) or a
   * client with no OS record are both "nothing to introduce with" rather than
   * failures.
   */
  let row: Record<string, unknown> | null = null;
  try {
    // Any of the client's portals, not only the one the record links —
    // see lib roster-for-portal.
    const found = await rosterRowForPortal(
      clientId,
      (miClient?.name as string | undefined) ?? null,
      `${INTRO_ROW_COLUMNS}, ${INTRO_SUBJECT_COLUMN}, pipeline_entry, relay_settings`,
    );
    if (found.error) throw new Error(found.error);
    row = found.row;
  } catch {
    return NextResponse.json<Unavailable>({
      available: false,
      clientName,
      reason: `The introduction details for ${clientName} could not be read.`,
    });
  }

  if (!row) {
    return NextResponse.json<Unavailable>({
      available: false,
      clientName,
      reason: `${clientName} is not on the workspace roster, so it has no introduction details.`,
    });
  }

  // The new model: no introduction email goes out, so the button that writes one is off, and says why.
  const direct = directHandoffReason(row, clientName);
  if (direct) return NextResponse.json<Unavailable>({ available: false, clientName, reason: direct });

  // Only the people for this lead's territory, when the client has territories.
  const { client, route } = routeIntro(
    introClientFromRow(row, clientName),
    (thread.campaign_name as string | null) ?? null,
  );

  if (!introReady(client)) {
    const missing = missingIntroFields(client).join(" and ");
    return NextResponse.json<Unavailable>({
      available: false,
      clientName: client.name,
      reason: `No intro template: add ${client.name}'s ${missing} in Clients → ${client.name} → Introduce to.`,
    });
  }

  const { data: introLabel } = await admin
    .from("labels")
    .select("id")
    .eq("workspace_id", session.activeWorkspace.id)
    .ilike("name", "Introduction")
    .maybeSingle();

  return NextResponse.json<Available>({
    available: true,
    clientName: client.name,
    body: introText(client),
    brokerage: introBrokerage(client),
    subject: client.introSubjectOverride ?? null,
    cc: introContactEmails(client).join(", ") || null,
    introductionLabelId: (introLabel?.id as string | undefined) ?? null,
    sender: await introSenderFor(admin, session.activeWorkspace.id, (thread.source_provider as string | null) ?? "emailbison"),
    route,
  });
}
