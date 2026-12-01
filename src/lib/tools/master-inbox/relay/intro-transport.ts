import type { SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "./gate.ts";
import { INTRO_LIVE_SEND_ENV, introLiveSendAllowed, type IntroRecipient } from "./introduction.ts";
import type { SendOutboundReplyInput, SendOutboundReplyResult } from "../inbox/send-reply.ts";

/*
 * The last inch of an automatic introduction (introduction.ts): handing it to EmailBison through the composer's own
 * send path, sendOutboundReply (inbox/send-reply.ts) — the code a person's Send runs, so the outbound message, the
 * thread's preview and the drafts are recorded exactly as for an Introduce press. From Nicole's mailbox only: the
 * caller passes her channel, and send-reply refuses a channel that is missing or disconnected rather than falling
 * back to the campaign mailbox.
 *
 * The server's switch is checked again here, before anything else: with OS_AUTO_INTRO_LIVE_SEND unset nothing is
 * read, built or sent, whatever the caller decided.
 */

export interface IntroSend {
  workspaceId: string;
  threadId: string;
  /** channels.id of Nicole's mailbox on this conversation's platform (intro-sender.ts). */
  senderChannelId: string;
  to: IntroRecipient;
  cc: IntroRecipient[];
  subject: string;
  html: string;
}

export type IntroSendResult =
  | { ok: true; messageId: string | null }
  | {
      ok: false;
      /** Set when the server's switch refused it — nothing was attempted. */
      gated: "live_send_off" | null;
      error: string;
      /** True when EmailBison definitely did not send it; false when it may have (never retried by itself). */
      definite: boolean;
    };

export interface IntroTransport {
  send(intro: IntroSend): Promise<IntroSendResult>;
}

export interface IntroTransportDeps {
  env?: Env;
  /** The send core; tests pass a fake. */
  sendReply?: (input: SendOutboundReplyInput) => Promise<SendOutboundReplyResult>;
  admin?: () => SupabaseClient;
}

/**
 * What a failed send means. Everything send-reply refuses before it calls EmailBison (no such conversation, the
 * mailbox missing or disconnected, no team, nothing to reply to) answers with its own status and sent nothing.
 * EmailBison's own errors come back as 502 carrying EmailBison's status: a 4xx is a refusal (nothing sent); no
 * status, or a 5xx, may have gone through.
 */
export function introFailure(res: Extract<SendOutboundReplyResult, { ok: false }>): { error: string; definite: boolean } {
  const ebStatus = typeof res.body.status === "number" ? res.body.status : null;
  const error = [res.body.error, res.body.detail].filter(Boolean).join(": ").slice(0, 500) || `send failed (${res.status})`;
  if (res.status !== 502) return { error, definite: true };
  return { error: ebStatus ? `EmailBison ${ebStatus}: ${error}` : error, definite: ebStatus !== null && ebStatus >= 400 && ebStatus < 500 };
}

export function createIntroTransport(deps: IntroTransportDeps = {}): IntroTransport {
  return {
    async send(intro) {
      const env = deps.env ?? process.env;
      if (!introLiveSendAllowed(env)) {
        return { ok: false, gated: "live_send_off", error: `${INTRO_LIVE_SEND_ENV} is not set to 1 — nothing was sent`, definite: true };
      }
      if (!intro.senderChannelId || !intro.cc.length || !intro.to.email) {
        return { ok: false, gated: null, error: "the introduction has no sender, recipient or copy — nothing was sent", definite: true };
      }
      let res: SendOutboundReplyResult;
      try {
        const sendReply = deps.sendReply ?? (await import("../inbox/send-reply.ts")).sendOutboundReply;
        const admin = deps.admin ? deps.admin() : (await import("@/lib/supabase/admin")).createAdminSupabase();
        res = await sendReply({
          admin,
          workspaceId: intro.workspaceId,
          threadId: intro.threadId,
          senderChannelId: intro.senderChannelId,
          body: { kind: "html", html: intro.html },
          subject: intro.subject,
          // The Introduce button's subject is a changed one, which EmailBison sends as a new email (6 Oct).
          subjectChanged: true,
          to: [{ email_address: intro.to.email, ...(intro.to.name ? { name: intro.to.name } : {}) }],
          cc: intro.cc.map((c) => ({ email_address: c.email })),
          replyAll: false,
          injectPreviousEmailBody: true,
          actor: { kind: "automation", name: "automatic introduction" },
        });
      } catch (e) {
        // Thrown, not answered: whether EmailBison got it can't be known here, so it is never sent again by itself.
        return { ok: false, gated: null, error: (e instanceof Error ? e.message : String(e)).slice(0, 500), definite: false };
      }
      if (res.ok) return { ok: true, messageId: res.providerMessageId };
      return { ok: false, gated: null, ...introFailure(res) };
    },
  };
}
