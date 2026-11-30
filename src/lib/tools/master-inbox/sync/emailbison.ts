import { createAdminSupabase } from "@/lib/supabase/admin";
import { createEmailBisonClient, type ConvReply } from "@/lib/tools/master-inbox/emailbison/client";
import { labelInboundMessage } from "@/lib/tools/master-inbox/ai/run";
import { runReplyAgentForThread } from "@/lib/tools/master-inbox/ai/runtime";
import { deriveClientIdFromCampaign } from "@/lib/tools/master-inbox/clients/derive";
import type {
  EmailBisonWebhookEnvelope,
  EmailBisonLead,
} from "@/lib/tools/master-inbox/emailbison/types";
import {
  homeThreadFor,
  type FiledMessage,
  inboundFromReply,
  leadFields,
  normalizeRecipientList,
  replyExternalId,
  scheduledExternalId,
  stripHtml,
  threadExternalId,
  unwrapEnvelope,
} from "./emailbison-rows.ts";

// Ported from the tool's lib/sync/emailbison.ts. The envelope → row mapping
// lives in ./emailbison-rows.ts so it can be tested without a database; the
// writes and the provider calls are here, unchanged in order and shape.
//
// Inbound-only sync. We subscribe to `lead_replied` exclusively (see
// RELEVANT_EVENTS in emailbison/types.ts). Everything else is ignored.
//
// Threading: one thread per (workspace, lead, campaign).
//   external_thread_id = "eb:lead:{ebLeadId}:campaign:{campaignId or 'none'}"
// All inbound replies on the same (lead, campaign) collapse into a single
// thread row. Per-message dedup uses external_message_id = "eb:reply:{id}".

interface SyncContext {
  workspaceId: string;
  channelId: string | null;
}

async function resolveContext(
  ebTeamId: number | undefined,
  senderEmail:
    | { id?: number; email?: string; name?: string | null }
    | undefined,
): Promise<SyncContext | null> {
  const supabase = createAdminSupabase();

  // Single-tenant: always the singleton BrokerStaffer workspace.
  const { data: ws } = await supabase
    .from("workspaces")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!ws) return null;

  const senderEmailId = senderEmail?.id;
  if (senderEmailId === undefined) {
    return { workspaceId: ws.id, channelId: null };
  }

  // Channel = one sender_email account. Each is owned by exactly one
  // EmailBison team — pin the team_id here so the reply route can pass it
  // to switchWorkspace when sending. brokerstaffer.com has 2 teams, so the
  // legacy "team_id on workspace" approach can't disambiguate.
  const { data: existing } = await supabase
    .from("channels")
    .select("id, emailbison_team_id")
    .eq("workspace_id", ws.id)
    .eq("provider", "emailbison")
    .eq("emailbison_sender_email_id", String(senderEmailId))
    .limit(1)
    .maybeSingle();

  if (existing) {
    // Keep team_id fresh in case a sender_email gets re-homed to a different
    // EmailBison team. Cheap and idempotent.
    if (ebTeamId !== undefined && existing.emailbison_team_id !== ebTeamId) {
      await supabase
        .from("channels")
        .update({ emailbison_team_id: ebTeamId })
        .eq("workspace_id", ws.id)
        .eq("id", existing.id);
    }
    return { workspaceId: ws.id, channelId: existing.id };
  }

  // Auto-create the channel on first sight. status='connected' because we
  // just received traffic on it, display_name falls back to the email
  // address when no name was provided in the webhook payload.
  // external_account_id stores the actual sending address so the From
  // picker can show it under display_name when EmailBison friendly
  // names collide (the "22 senders all named Nicole Collins" case).
  const display = senderEmail?.name || senderEmail?.email || `EmailBison #${senderEmailId}`;
  const { data: created, error } = await supabase
    .from("channels")
    .insert({
      workspace_id: ws.id,
      type: "email",
      provider: "emailbison",
      display_name: display,
      external_account_id: senderEmail?.email ?? null,
      emailbison_sender_email_id: String(senderEmailId),
      emailbison_team_id: ebTeamId ?? null,
      status: "connected",
      last_synced_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) {
    console.error("[emailbison] channel auto-create failed", error);
    return { workspaceId: ws.id, channelId: null };
  }
  return { workspaceId: ws.id, channelId: created?.id ?? null };
}

export async function upsertLead(ctx: SyncContext, lead: EmailBisonLead): Promise<string | null> {
  const supabase = createAdminSupabase();
  const fields = leadFields(lead);
  const now = new Date().toISOString();

  const { data: existing } = await supabase
    .from("leads")
    .select("id, custom_fields")
    .eq("workspace_id", ctx.workspaceId)
    .eq("emailbison_lead_id", String(lead.id))
    .maybeSingle();

  if (existing) {
    // custom_fields MERGED, as the Instantly sync does (audit, 30 Nov): EmailBison sends only its campaign variables, so
    // overwriting wiped what staff added in the Prospect panel — phones, emails and the Preferred choices — on the
    // lead's next reply (an auto-reply included). EmailBison's own keys still take its newest values.
    const kept = (existing as { custom_fields?: Record<string, unknown> | null }).custom_fields ?? {};
    await supabase
      .from("leads")
      .update({
        ...fields,
        custom_fields: { ...kept, ...fields.custom_fields },
        last_activity_at: now,
      })
      .eq("workspace_id", ctx.workspaceId)
      .eq("id", existing.id);
    return existing.id;
  }

  const { data: inserted, error } = await supabase
    .from("leads")
    .insert({
      workspace_id: ctx.workspaceId,
      emailbison_lead_id: String(lead.id),
      ...fields,
      first_seen_at: now,
      last_activity_at: now,
    })
    .select("id")
    .single();
  if (error) {
    console.error("[emailbison] lead insert failed", error);
    return null;
  }
  return inserted?.id ?? null;
}

export async function upsertThread(
  ctx: SyncContext,
  ourLeadId: string,
  externalThreadId: string,
  defaults: {
    subject?: string | null;
    last_message_at?: string;
    last_message_preview?: string | null;
    needs_reply?: boolean;
    seen?: boolean;
    outbound_sender_email?: string | null;
    client_id?: string | null;
    campaign_id?: string | null;
    campaign_name?: string | null;
  },
): Promise<string | null> {
  const supabase = createAdminSupabase();
  const { data: existing } = await supabase
    .from("threads")
    .select("id, subject, client_id, campaign_name")
    .eq("workspace_id", ctx.workspaceId)
    .eq("emailbison_thread_id", externalThreadId)
    .maybeSingle();

  const update: Record<string, unknown> = {
    lead_id: ourLeadId,
    channel_id: ctx.channelId,
    source_provider: "emailbison",
  };
  if (defaults.subject) update.subject = defaults.subject;
  if (defaults.last_message_at) update.last_message_at = defaults.last_message_at;
  if (defaults.last_message_preview !== undefined)
    update.last_message_preview = defaults.last_message_preview?.slice(0, 200) ?? null;
  if (defaults.needs_reply !== undefined) update.needs_reply = defaults.needs_reply;
  if (defaults.seen !== undefined) update.seen = defaults.seen;
  if (defaults.outbound_sender_email !== undefined)
    update.outbound_sender_email = defaults.outbound_sender_email;
  if (defaults.client_id !== undefined) update.client_id = defaults.client_id;
  if (defaults.campaign_id !== undefined) update.campaign_id = defaults.campaign_id;
  if (defaults.campaign_name !== undefined) update.campaign_name = defaults.campaign_name;

  if (existing) {
    if (existing.subject) delete update.subject;
    // Don't clobber an already-derived client_id — first match wins.
    if (existing.client_id) delete update.client_id;
    // Same for campaign — set once on first webhook touch.
    if (existing.campaign_name) {
      delete update.campaign_name;
      delete update.campaign_id;
    }
    await supabase
      .from("threads")
      .update(update)
      .eq("workspace_id", ctx.workspaceId)
      .eq("id", existing.id);
    return existing.id;
  }

  const { data: inserted, error } = await supabase
    .from("threads")
    .insert({
      workspace_id: ctx.workspaceId,
      ...update,
      emailbison_thread_id: externalThreadId,
    })
    .select("id")
    .single();
  if (error) {
    console.error("[emailbison] thread insert failed", error);
    return null;
  }
  return inserted?.id ?? null;
}

interface MessageUpsertInput {
  ctx: SyncContext;
  threadId: string;
  direction: "inbound" | "outbound";
  externalMessageId: string;
  sender: string | null;
  /** The From display name — inbound only; never sent when unknown, so a stored name is never wiped. */
  sender_name?: string | null;
  recipients: Record<string, unknown>;
  subject: string | null;
  body_html: string | null;
  body_text: string | null;
  sent_at: string;
  emailbison_reply_id?: string | null;
  raw_payload: unknown;
}

export async function upsertMessage(input: MessageUpsertInput): Promise<void> {
  const supabase = createAdminSupabase();
  const { ctx, threadId, externalMessageId, raw_payload, ...rest } = input;

  const row = {
    workspace_id: ctx.workspaceId,
    thread_id: threadId,
    channel_id: ctx.channelId,
    source_provider: "emailbison",
    ...rest,
    external_message_id: externalMessageId,
    raw_payload: raw_payload as object,
  };

  const { data: existing } = await supabase
    .from("messages")
    .select("id, direction")
    .eq("workspace_id", ctx.workspaceId)
    .eq("external_message_id", externalMessageId)
    .maybeSingle();
  if (existing) {
    // Never overwrite raw_payload on update — the first write is the
    // canonical source (webhook envelope for the triggering reply, vs
    // backfill writes that only have the reply object). Preserving lets
    // us inspect what the webhook actually delivered.
    // Nor its conversation (29 Oct): a message already filed stays where it is. A backfill for another lead's reply
    // moved an introduction out of the conversation it was sent from (homeThreadFor says why).
    const { raw_payload: _drop, thread_id: _stays, ...preserveable } = row;
    void _drop;
    void _stays;
    // Nor ever "outbound" back to "inbound" (audit, 30 Nov): only our own send (or a sender list that knew the address)
    // writes outbound, so an inbound verdict on such a row only means the sender list missed one of our inboxes —
    // which turned Nicole's introduction into the lead's words and undid the 29 Oct home-thread filing.
    if ((existing as { direction?: string | null }).direction === "outbound" && preserveable.direction === "inbound") {
      const { direction: _kept, sender_name: _name, ...rest } = preserveable;
      void _kept;
      void _name;
      await supabase.from("messages").update(rest).eq("workspace_id", ctx.workspaceId).eq("id", existing.id);
      return;
    }
    await supabase
      .from("messages")
      .update(preserveable)
      .eq("workspace_id", ctx.workspaceId)
      .eq("id", existing.id);
  } else {
    const { error } = await supabase.from("messages").insert(row);
    if (error) console.error("[emailbison] message insert failed", error);
  }
}

/*
 * OUR sender addresses, per EmailBison team: sender_email_id -> address. Every page, not the first 50 (audit, 30 Nov):
 * pages are a fixed 15 rows, so the old 50-page stop knew 750 of ~3,000 inboxes, and a message we sent from any other
 * inbox — Nicole's introduction among them — was classified as the LEAD's and rewritten "inbound" by every backfill.
 * The walk (up to 200 calls) is kept for a while per process and shared by concurrent webhooks instead of being
 * repeated on every reply. A walk cut short (a 429, an error) is used once but never kept: a short list is what
 * misfiles our own mail. EmailBison stops page-number paging at 1,000 pages.
 */
const SENDER_LIST_TTL_MS = 30 * 60_000;
const SENDER_LIST_MAX_PAGES = 1000;
const senderLists = new Map<string, { at: number; map: Map<number, string> }>();
const senderWalks = new Map<string, Promise<Map<number, string>>>();

/** Forget the kept sender lists (tests; a re-homed inbox shows up on the next walk anyway). */
export function forgetSenderAddresses(): void {
  senderLists.clear();
  senderWalks.clear();
}

async function ourSenderEmails(
  client: ReturnType<typeof createEmailBisonClient>,
  ebTeamId: number | undefined,
): Promise<Map<number, string>> {
  const key = String(ebTeamId ?? "default");
  const kept = senderLists.get(key);
  if (kept && Date.now() - kept.at < SENDER_LIST_TTL_MS) return kept.map;
  const running = senderWalks.get(key);
  if (running) return running;
  const walk = (async () => {
    const map = new Map<number, string>();
    let complete = false;
    for (let page = 1; page <= SENDER_LIST_MAX_PAGES; page++) {
      try {
        const rows = (await client.listSenderEmails(page)).data ?? [];
        if (rows.length === 0) {
          complete = true;
          break;
        }
        for (const se of rows) {
          if (se.id && se.email) map.set(se.id, se.email);
        }
      } catch (err) {
        console.error("[emailbison] listSenderEmails page", page, "failed", err);
        break;
      }
    }
    if (complete) senderLists.set(key, { at: Date.now(), map });
    else if (kept) for (const [id, email] of kept.map) if (!map.has(id)) map.set(id, email);
    return map;
  })().finally(() => senderWalks.delete(key));
  senderWalks.set(key, walk);
  return walk;
}

// Backfills the full conversation context once an inbound reply has been
// stored. Pulls:
//   - all outbound scheduled emails for this (lead, campaign) via
//     /api/leads/{lead_id}/sent-emails
//   - the full reply chain (older + current + newer) via
//     /api/replies/{reply_id}/conversation-thread
// Upserts each into the messages table. Idempotent — re-runs are safe.
// Returns the conversation the reply belongs to (29 Oct): `threadId`, or — when the email it answers was sent from
// another of our conversations — that one (homeThreadFor), and the reply is moved there.
async function backfillConversation(
  ctx: SyncContext,
  threadId: string,
  ebLeadId: number,
  ebReplyId: number,
  campaignId: number | undefined,
  leadEmail: string | null | undefined,
  ebTeamId: number | undefined,
  seedSender: { id: number; email: string } | null = null,
  /** Who sent the reply (its From address). */
  replier: string | null = null,
  /** The conversation as it was before this reply's webhook touched it (null: the webhook made it; "unknown": unreadable). */
  before: ThreadSnapshot | null | "unknown" = null,
): Promise<{ target: string; asLead: boolean }> {
  let client;
  try {
    client = createEmailBisonClient();
  } catch (err) {
    console.error("[emailbison] cannot construct client for backfill", err);
    return { target: threadId, asLead: true };
  }

  // Switch EmailBison API context to the team this lead belongs to. Without
  // this, sent-emails / conversation-thread return empty (wrong workspace).
  if (ebTeamId !== undefined) {
    try {
      await client.switchWorkspace(ebTeamId);
    } catch (err) {
      console.error("[emailbison] switchWorkspace failed", err);
      // Continue anyway — fetches may still succeed if context already matched.
    }
  }

  // sender_email_id -> email for every one of OUR sender addresses (ourSenderEmails), pre-seeded with the webhook's
  // own sender so there is at least one entry even if the walk fails. It says which conversation messages are ours.
  const senderEmailMap = new Map<number, string>(await ourSenderEmails(client, ebTeamId));
  if (seedSender) senderEmailMap.set(seedSender.id, seedSender.email);
  if (senderEmailMap.size === 0) {
    console.warn("[emailbison] sender_email map is empty — outbound sender lookups will fail");
  }

  // (1) The conversation thread (the replies before and after this one) — read first (29 Oct): it says where the
  // reply belongs.
  let all: ConvReply[] = [];
  try {
    const res = await client.getReplyThread(ebReplyId);
    all = [
      ...(res.data?.older_messages ?? []),
      ...(res.data?.current_reply ? [res.data.current_reply] : []),
      ...(res.data?.newer_messages ?? []),
    ];
  } catch (err) {
    console.error("[emailbison] getReplyThread failed", err);
  }
  // An unreadable snapshot (the conversation could not be put back): filed as before.
  const found = before === "unknown" ? null : await homeOf(ctx, threadId, all, ebReplyId, replier);
  const home = found && (await moveReplyHome(ctx, threadId, found, ebReplyId, before as ThreadSnapshot | null)) ? found : null;
  const target = home ?? threadId;

  // (2) Outbound scheduled emails for this lead, filtered to this campaign — only into the lead's own (lead, campaign)
  // conversation: a reply moved home is another conversation's, not this lead's campaign history.
  if (!home) {
    try {
      const res = await client.getLeadSentEmails(ebLeadId);
      const sent = (res.data ?? []).filter(
        (s) => !campaignId || s.campaign_id === campaignId,
      );
      for (const s of sent) {
        if (!s.sent_at) continue; // skip not-yet-sent
        // Prefer the nested sender_email.email (always present on scheduled
        // emails); fall back to the legacy flat sender_email_id lookup.
        const senderAddr =
          s.sender_email?.email ??
          (s.sender_email_id ? senderEmailMap.get(s.sender_email_id) ?? null : null);
        await upsertMessage({
          ctx,
          threadId,
          direction: "outbound",
          externalMessageId: scheduledExternalId(s.id),
          sender: senderAddr,
          recipients: leadEmail ? { to: [leadEmail] } : {},
          subject: s.email_subject ?? null,
          body_html: s.email_body ?? null,
          body_text: stripHtml(s.email_body ?? ""),
          sent_at: s.sent_at,
          raw_payload: s,
        });
      }
    } catch (err) {
      console.error("[emailbison] getLeadSentEmails failed", err);
    }
  }

  // (3) The conversation's messages, into the reply's conversation (one already filed stays where it is — upsertMessage).
  try {
    // Build a lowercase set of OUR sender addresses. The ONLY reliable
    // direction signal is `from_email_address` — EmailBison sets
    // `sender_email_id` on BOTH inbound and outbound (it's the id of OUR
    // account that received or sent the message, not the direction). Using
    // it for direction classification flips lead replies onto the wrong side
    // of the thread view.
    const ourSenderAddrs = new Set(
      Array.from(senderEmailMap.values()).map((s) => s.toLowerCase()),
    );

    for (const r of all) {
      const fromLower = r.from_email_address?.toLowerCase() ?? null;
      const isOurs = Boolean(fromLower && ourSenderAddrs.has(fromLower));
      const direction: "inbound" | "outbound" = isOurs ? "outbound" : "inbound";
      // Use EmailBison's reply id as the canonical external_message_id —
      // matches what the immediate send-time insert in
      // /threads/[threadId]/reply writes, so backfill becomes an
      // idempotent update instead of producing a duplicate row.
      const externalMessageId = replyExternalId(r.id);
      const fallbackSender =
        direction === "outbound" && r.sender_email_id
          ? senderEmailMap.get(r.sender_email_id) ?? null
          : null;
      // Recipients: pull the full to/cc/bcc shape from the conversation
      // thread reply instead of just primary_to_email_address. Prior to
      // 2026-06-24 this site overwrote our send-time {to, cc, bcc}
      // snapshot with {to: [primary]} and silently dropped every CC.
      const backfillTo = normalizeRecipientList(r.to);
      await upsertMessage({
        ctx,
        threadId: target,
        direction,
        externalMessageId,
        sender: r.from_email_address ?? r.from_name ?? fallbackSender,
        ...(direction === "inbound" && typeof r.from_name === "string" && r.from_name.trim()
          ? { sender_name: r.from_name.trim().slice(0, 200) }
          : {}),
        recipients: {
          to: backfillTo.length > 0
            ? backfillTo
            : r.primary_to_email_address
              ? [r.primary_to_email_address]
              : [],
          cc: normalizeRecipientList(r.cc),
          bcc: normalizeRecipientList(r.bcc),
        },
        subject: r.subject ?? null,
        body_html: r.html_body ?? null,
        body_text: r.text_body ?? null,
        sent_at: r.date_received ?? new Date().toISOString(),
        emailbison_reply_id: String(r.id),
        raw_payload: r,
      });
    }
  } catch (err) {
    console.error("[emailbison] conversation backfill failed", err);
  }
  // A reply filed home is a copied-in person's (homeThreadFor): not the lead's.
  return { target, asLead: !home };
}

/** The reply's home among our conversations, from what we already hold of its EmailBison conversation (homeThreadFor). */
async function homeOf(ctx: SyncContext, threadId: string, conversation: ConvReply[], ebReplyId: number, replier: string | null): Promise<string | null> {
  const others = conversation.filter((r) => r.id !== ebReplyId).map((r) => replyExternalId(r.id));
  if (!others.length || !replier) return null;
  const supabase = createAdminSupabase();
  const { data, error } = await supabase
    .from("messages")
    .select("thread_id, direction, sent_at, recipients")
    .eq("workspace_id", ctx.workspaceId)
    .in("external_message_id", others);
  if (error) {
    console.error("[emailbison] home lookup failed — filed as before", error.message);
    return null;
  }
  const filed = (data ?? []) as FiledMessage[];
  // The lead of each conversation those messages sit in (homeThreadFor follows an email only to its To person's).
  const threadIds = [...new Set(filed.map((m) => m.thread_id).filter((x): x is string => !!x))];
  const leadOf = new Map<string, string | null>();
  if (threadIds.length) {
    const { data: ts, error: tErr } = await supabase.from("threads").select("id, lead_id").eq("workspace_id", ctx.workspaceId).in("id", threadIds);
    const leadIds = [...new Set(((ts ?? []) as Array<{ lead_id: string | null }>).map((t) => t.lead_id).filter((x): x is string => !!x))];
    const { data: ls, error: lErr } = leadIds.length ? await supabase.from("leads").select("id, email").in("id", leadIds) : { data: [], error: null };
    if (tErr || lErr) {
      console.error("[emailbison] home lead lookup failed — filed as before", (tErr ?? lErr)!.message);
      return null;
    }
    const emailOf = new Map(((ls ?? []) as Array<{ id: string; email: string | null }>).map((l) => [l.id, l.email]));
    for (const t of (ts ?? []) as Array<{ id: string; lead_id: string | null }>) leadOf.set(t.id, t.lead_id ? emailOf.get(t.lead_id) ?? null : null);
  }
  return homeThreadFor(threadId, filed, replier, (id) => leadOf.get(id) ?? null);
}

/* The conversation's fields the webhook overwrites (upsertThread), as they were. */
type ThreadSnapshot = Record<string, unknown> & { id: string };
const SNAPSHOT_FIELDS = "id, lead_id, channel_id, subject, last_message_at, last_message_preview, needs_reply, seen, outbound_sender_email, client_id, campaign_id, campaign_name";
async function snapshotThread(ctx: SyncContext, externalThreadId: string): Promise<ThreadSnapshot | null | "unknown"> {
  const { data, error } = await createAdminSupabase()
    .from("threads")
    .select(SNAPSHOT_FIELDS)
    .eq("workspace_id", ctx.workspaceId)
    .eq("emailbison_thread_id", externalThreadId)
    .maybeSingle();
  if (error) {
    console.error("[emailbison] conversation snapshot failed — the reply will be filed as before", error.message);
    return "unknown";
  }
  return (data as ThreadSnapshot | null) ?? null;
}

/*
 * The reply into its home conversation, which shows it as the newest and as needing a reply (as the webhook does for
 * the conversation it was put in). The conversation it leaves is put back as it was before this reply (`before`) —
 * unless something else changed it since — or, when the webhook made it just for this reply and nothing else is in
 * it, removed. A replay of the webhook (the reply already home) tidies the same way. False: the reply is not in its
 * home (the move failed, or it was filed elsewhere) — it is labelled where it is.
 */
async function moveReplyHome(ctx: SyncContext, from: string, home: string, ebReplyId: number, before: ThreadSnapshot | null): Promise<boolean> {
  const supabase = createAdminSupabase();
  const { data: moved, error } = await supabase
    .from("messages")
    .update({ thread_id: home })
    .eq("workspace_id", ctx.workspaceId)
    .eq("external_message_id", replyExternalId(ebReplyId))
    .eq("thread_id", from)
    .select("sent_at, body_text");
  if (error) {
    console.error("[emailbison] moving the reply home failed", error.message);
    return false;
  }
  let sentAt: string | null;
  const m = (moved ?? [])[0] as { sent_at: string | null; body_text: string | null } | undefined;
  if (m) {
    sentAt = m.sent_at;
    console.info(JSON.stringify({ tag: "[emailbison] reply filed with the email it answers", reply: ebReplyId, from, home }));
    if (m.sent_at) {
      await supabase
        .from("threads")
        .update({ last_message_at: m.sent_at, last_message_preview: m.body_text?.slice(0, 200) ?? null, needs_reply: true, seen: false, updated_at: new Date().toISOString() })
        .eq("workspace_id", ctx.workspaceId)
        .eq("id", home)
        .or(`last_message_at.is.null,last_message_at.lt.${m.sent_at}`);
    }
  } else {
    // Nothing moved: a replay of this webhook, or a second backfill. Home only if the reply really is there.
    const { data: now } = await supabase.from("messages").select("thread_id, sent_at").eq("workspace_id", ctx.workspaceId).eq("external_message_id", replyExternalId(ebReplyId)).maybeSingle();
    const at = now as { thread_id: string | null; sent_at: string | null } | null;
    if (!at || at.thread_id !== home) return false;
    sentAt = at.sent_at;
  }
  if (from === home) return true;
  if (before && before.id === from) {
    // Back as it was — only while it still shows this reply as its newest (the webhook's write): a later change stays.
    const { id: _id, ...fields } = before;
    void _id;
    let put = supabase.from("threads").update(fields).eq("workspace_id", ctx.workspaceId).eq("id", from);
    if (sentAt) put = put.eq("last_message_at", sentAt);
    await put;
    return true;
  }
  const { data: left, error: leftErr } = await supabase.from("messages").select("id").eq("thread_id", from).limit(1);
  const { data: made } = await supabase.from("threads").select("created_at").eq("id", from).maybeSingle();
  const fresh = !!made && Date.now() - new Date((made as { created_at: string }).created_at).getTime() < 10 * 60_000;
  if (!leftErr && (left ?? []).length === 0 && fresh) {
    const { error: delErr } = await supabase.from("threads").delete().eq("workspace_id", ctx.workspaceId).eq("id", from);
    if (delErr) console.error("[emailbison] the emptied conversation could not be removed", delErr.message);
  }
  return true;
}

export async function handleEmailBisonEvent(envelope: EmailBisonWebhookEnvelope): Promise<{
  ok: boolean;
  reason?: string;
}> {
  const { eventBlock, payload, eventType } = unwrapEnvelope(envelope);
  if (!eventType) return { ok: false, reason: "missing event type" };

  if (eventType !== "lead_replied") {
    return { ok: true, reason: `ignored event type: ${eventType}` };
  }

  if (!payload.lead || !payload.reply) {
    return { ok: false, reason: "missing lead or reply" };
  }

  const ctx = await resolveContext(eventBlock?.workspace_id, payload.sender_email);
  if (!ctx) return { ok: false, reason: "no workspace mapping" };

  const ourLeadId = await upsertLead(ctx, payload.lead);
  if (!ourLeadId) return { ok: false, reason: "lead upsert failed" };

  const externalThreadId = threadExternalId(payload.lead.id, payload.campaign?.id);
  const msg = inboundFromReply(payload.reply, payload.lead.email ?? null);


  // Tag thread with the matching BrokerStaffer client (or "Unknown") based on the
  // EmailBison campaign name. Webhook payload carries it directly, so we
  // never hit the EmailBison /campaigns endpoint just for this lookup.
  const clientId = await deriveClientIdFromCampaign(payload.campaign?.name ?? null, {
    platform: "emailbison",
    id: payload.campaign?.id,
  });

  // The conversation as it was, should the reply turn out to belong elsewhere (moveReplyHome puts it back).
  const before = await snapshotThread(ctx, externalThreadId);

  const threadId = await upsertThread(ctx, ourLeadId, externalThreadId, {
    subject: msg.subject,
    last_message_at: msg.sent_at,
    last_message_preview: msg.body_text,
    needs_reply: true,
    seen: false,
    // The webhook ALWAYS carries data.sender_email — that's the canonical
    // OUR-side address for the thread. Pin it so the UI never has to guess.
    outbound_sender_email: payload.sender_email?.email ?? null,
    client_id: clientId,
    campaign_id: payload.campaign?.id != null ? String(payload.campaign.id) : null,
    campaign_name: payload.campaign?.name ?? null,
  });
  if (!threadId) return { ok: false, reason: "thread upsert failed" };

  // Always insert the triggering inbound reply first.
  await upsertMessage({
    ctx,
    threadId,
    direction: msg.direction,
    externalMessageId: msg.externalMessageId,
    sender: msg.sender,
    // The From display name (audit, 30 Nov: never stored, which switched off the relay's same-name agent rule and the
    // DNC rule that stops the person's other addresses under the same name).
    ...(msg.sender_name ? { sender_name: msg.sender_name } : {}),
    recipients: msg.recipients,
    subject: msg.subject,
    body_html: msg.body_html,
    body_text: msg.body_text,
    sent_at: msg.sent_at,
    emailbison_reply_id: msg.emailbison_reply_id,
    raw_payload: envelope,
  });

  // Background pipeline — webhook returns 200 the moment the lead /
  // thread / message rows are committed. Backfill of the full
  // conversation history (2-3 EmailBison API calls), AI labeling
  // and agent-draft generation all continue asynchronously and
  // write their results when ready. The realtime channel surfaces
  // those writes to any open inbox tab on its own debounce.
  //
  // Previously these steps awaited inline, holding the webhook
  // response on ~1-2 s of EmailBison + OpenAI latency. Concurrent
  // user navigation contended for the same Node worker / DB pool
  // and surfaced as the multi-second UI freeze operators reported.
  //
  // Capture the narrowed references in locals so TS knows they're
  // defined inside the closure — the IIFE is a new function scope
  // and loses the synchronous narrowing the outer guards gave us.
  const lead = payload.lead;
  const reply = payload.reply;
  const campaignId = payload.campaign?.id ?? null;
  const senderEmail =
    payload.sender_email?.id && payload.sender_email.email
      ? { id: payload.sender_email.id, email: payload.sender_email.email }
      : null;
  const senderEmailName = payload.sender_email?.name ?? null;
  const eventBlockWorkspaceId = eventBlock?.workspace_id;
  void (async () => {
    // The conversation the reply belongs to — this one, or the one the email it answers was sent from (29 Oct).
    let home = threadId;
    let asLead = true;
    try {
      ({ target: home, asLead } = await backfillConversation(
        ctx,
        threadId,
        lead.id,
        reply.id,
        campaignId ?? undefined,
        lead.email,
        eventBlockWorkspaceId,
        senderEmail,
        reply.from_email_address ?? msg.sender ?? null,
        before,
      ));
    } catch (err) {
      console.error("[emailbison] async backfill failed", err);
    }
    // Someone CC'd on the email the reply answers (Sergei, Rise's team lead, on Jeffrey's introduction) is not that
    // conversation's lead: a person handles the reply — never labelled (no Interested alert, no hand-off) nor answered.
    if (!asLead) {
      console.info(JSON.stringify({ tag: "[emailbison] a CC'd person's reply, filed with the email it answers — left to a person", thread: home }));
      return;
    }
    try {
      const r = await labelInboundMessage({
        workspaceId: ctx.workspaceId,
        threadId: home,
        messageId: msg.externalMessageId,
        subject: msg.subject,
        bodyText: msg.body_text,
        bodyHtml: msg.body_html,
      });
      if (r.status === "labeled") {
        console.log(`[ai] thread ${home} -> ${r.label}`);
      } else if (r.status === "errored") {
        console.error(`[ai] thread ${home} errored: ${r.error}`);
      }
    } catch (err) {
      console.error("[ai] labelInboundMessage failed", err);
    }
      /*
       * THE REPLY AGENT ENGINE, not "the first active agent, draft it".
       *
       * This used to pick the oldest active agent and ask it for a draft. The
       * client-approved upgrade replaces that with `runReplyAgentForThread`:
       * one active agent per client, a run mode that is acted on (pause stops,
       * shadow drafts, live is gated off), the qualification script with
       * per-thread state, and the safety gate. It resolves the lead, the
       * sender and the conversation itself, which is why it takes only the
       * thread. It never throws — every failure is an outcome, not an error.
       */
    try {
      // The sender mailbox's display name ("Your name (the sender): …" in the drafting prompt) — the one thing the
      // thread row does not hold, so it is handed in, as the standalone Master Inbox does (audit, 30 Nov).
      const outcome = await runReplyAgentForThread(ctx.workspaceId, home, { ourName: senderEmailName });
      console.log(`[agents] thread ${home}: ${outcome.status}${"mode" in outcome && outcome.mode ? ` / ${outcome.mode}` : ""}`);
    } catch (err) {
      console.error("[agents] draft generation pass failed", err);
    }
  })();

  return { ok: true };
}
