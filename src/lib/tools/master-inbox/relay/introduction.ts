/*
 * AUTOMATIC INTRODUCTIONS FROM NICOLE (1 Dec 2026). The client, 30 Nov: "All introductions for clients who are not on
 * the Pay Per Lead model must always be sent from Nicole", then 1 Dec: "We need automatic introductions for all
 * non-Pay Per Lead clients to always be sent from Nicole. Homebase should remain as it is."
 *
 * So an Interested reply reaches the client one of two ways, by how the client is billed:
 *
 *   pay per lead   the hand-off: the agent's own reply, forwarded through Postmark (message.ts). Homebase, unchanged.
 *   everyone else  the introduction: the email the Introduce button writes, sent from Nicole's mailbox
 *                  (nicole.c@brokerstaffer.com, intro-sender.ts) as a reply to the agent, the client's introduction
 *                  contacts copied in. Never from a campaign mailbox, never through Postmark.
 *
 * This file is the introduction's wording and addresses, pure, so every rule is tested. It is the Introduce button's
 * own recipe (composer.tsx insertIntroduction), step for step, so a press and an automatic one read identically:
 *
 *   wording  the client's introduction for this lead's territory and market (routeIntro: done by the caller), with
 *            the phone or brokerage sentence rewritten when the lead has none (fitIntroToLead), then the same
 *            substitution the Templates picker uses; signed by whoever it goes out from (Nicole)
 *   subject  "Intro: {first name} & {brokerage}", or the client's own (introSubjectFor)
 *   To       the address the agent wrote from
 *   Cc       the standing workspace copy (nicole.c@, auto-cc.ts) and then the client's people for this lead
 *
 * Where a person would fix something before pressing Send, an automatic one is HELD instead of sent with a hole:
 * a field the lead doesn't have ("Hi ,"), a {{field}} that would go out as braces, nobody at the client with an email
 * address. The team then introduces by hand.
 *
 * Deliberately not copied: whoever the agent copied on their reply. A person can see and remove them; an automatic
 * email can't, so it goes only to the agent and the client.
 */

import { ALWAYS_CC_EMAIL } from "../inbox/auto-cc.ts";
import {
  fitIntroToLead,
  introBrokerage,
  introContacts,
  introReady,
  introSubjectFor,
  introText,
  missingIntroFields,
  type IntroMacroClient,
} from "../inbox/intro-macro.ts";
import { plainTextToHtml } from "../inbox/plain-text-html.ts";
import { missingVariables, substituteVariables, unknownVariables, type SubstitutionContext } from "../inbox/template-variables.ts";
import { isEmail } from "./settings.ts";

// Which of the two, and the server's switch for introductions: delivery.ts (kept apart so a route can ask cheaply).
export { deliveryOf, INTRO_LIVE_SEND_ENV, introLiveSendAllowed, storedDelivery, type Delivery } from "./delivery.ts";

/** The lead's values, as the conversation hands them to the composer (thread-view.tsx). */
export interface IntroLead {
  name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  title: string | null;
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

/**
 * Company, title and phone, read exactly where the conversation reads them for the Introduce button: the lead row,
 * then the enrichment payload's keys, in the same order — so both say the same thing about the same lead.
 */
export function introLeadFields(lead: { company?: unknown; title?: unknown; custom_fields?: unknown } | null | undefined): Pick<IntroLead, "phone" | "company" | "title"> {
  const cf = (lead?.custom_fields && typeof lead.custom_fields === "object" && !Array.isArray(lead.custom_fields) ? lead.custom_fields : {}) as Record<string, unknown>;
  return {
    company: text(lead?.company) ?? text(cf.company) ?? text(cf.Company),
    title: text(lead?.title) ?? text(cf.title) ?? text(cf.Title),
    phone: text(cf.phone) ?? text(cf.Phone) ?? text(cf["phone number"]) ?? text(cf.phone_number) ?? text(cf.mobile),
  };
}

export interface IntroRecipient {
  name: string | null;
  email: string;
}

export interface IntroEmail {
  fromName: string;
  fromAddress: string;
  to: IntroRecipient;
  /** In the composer's order: the standing workspace copy first, then the client's people. */
  cc: IntroRecipient[];
  /** The client's people only — who is being introduced to (the hand-off's "recipients"). */
  people: IntroRecipient[];
  subject: string;
  textBody: string;
  htmlBody: string;
}

export type IntroPlan =
  | { ok: true; email: IntroEmail }
  | { ok: false; reason: "no_intro_details" | "no_recipients" | "intro_incomplete"; detail: string };

/** The composer's subject rule for {{thread.subject}}: the conversation's, with exactly one "Re: " in front. */
function replySubject(subject: string | null): string | null {
  const base = (subject ?? "").trim();
  if (!base) return null;
  return /^re:\s/i.test(base) ? base : `Re: ${base}`;
}

/**
 * The introduction for one agent, or why there can't be one without a person. `client` is already routed to this
 * lead's territory and wording (routeIntro). `sender` is Nicole's mailbox: its address and the name on it, which signs
 * the email; `exclude` are the agent's own addresses, never copied in.
 */
export function planIntroduction(input: {
  client: IntroMacroClient;
  lead: IntroLead;
  to: IntroRecipient;
  threadSubject: string | null;
  sender: { email: string; name: string | null };
  exclude: string[];
}): IntroPlan {
  const { client, lead, to, sender } = input;
  if (!introReady(client)) {
    return { ok: false, reason: "no_intro_details", detail: `add ${client.name}'s ${missingIntroFields(client).join(" and ")} in Clients → ${client.name} → Introduce to` };
  }

  const toEmail = to.email.trim().toLowerCase();
  const senderEmail = sender.email.trim().toLowerCase();
  const own = new Set([toEmail, senderEmail, ...input.exclude.map((e) => e.trim().toLowerCase())]);
  const seen = new Set<string>();
  const people: IntroRecipient[] = [];
  for (const c of introContacts(client)) {
    const email = (c.email ?? "").trim().toLowerCase();
    if (!isEmail(email) || own.has(email) || seen.has(email)) continue;
    seen.add(email);
    people.push({ name: (c.name ?? "").trim() || null, email });
  }
  if (!people.length) return { ok: false, reason: "no_recipients", detail: `nobody at ${client.name} has an email address for this lead` };

  const vars: SubstitutionContext = {
    lead: { name: lead.name, email: to.email, phone: lead.phone, company: lead.company, title: lead.title },
    thread: { subject: replySubject(input.threadSubject) },
    sender: { name: sender.name, email: sender.email },
  };
  const template = fitIntroToLead(introText(client), lead);
  const gaps = [...missingVariables(template, vars), ...unknownVariables(template)];
  if (gaps.length) return { ok: false, reason: "intro_incomplete", detail: `it would go out without: ${gaps.join(", ")}` };
  const body = substituteVariables(template, vars).trim();
  if (!body) return { ok: false, reason: "intro_incomplete", detail: "the introduction is empty" };

  // The standing copy to Nicole that every reply carries (auto-cc.ts), then the client's people — never the agent.
  const cc: IntroRecipient[] = [];
  const ccSeen = new Set<string>([toEmail]);
  for (const r of [{ name: sender.name, email: ALWAYS_CC_EMAIL }, ...people]) {
    const k = r.email.trim().toLowerCase();
    if (ccSeen.has(k)) continue;
    ccSeen.add(k);
    cc.push({ name: k === senderEmail ? sender.name : r.name, email: k });
  }

  return {
    ok: true,
    email: {
      fromName: sender.name ?? sender.email,
      fromAddress: senderEmail,
      to: { name: to.name, email: toEmail },
      cc,
      people,
      subject: introSubjectFor(client.introSubjectOverride, introBrokerage(client), vars),
      textBody: body,
      htmlBody: plainTextToHtml(body),
    },
  };
}

/*
 * The record's recipients column for an introduction: who it is To, who is copied, and which of those are the client's
 * people. One list, each marked, so the conversation and the page can say exactly what went where.
 */
export type StoredRecipient = IntroRecipient & { role?: "to" | "cc"; ours?: boolean };

export function introRecipientsColumn(email: IntroEmail): StoredRecipient[] {
  const people = new Set(email.people.map((p) => p.email));
  return [
    { ...email.to, role: "to" },
    ...email.cc.map((c) => ({ ...c, role: "cc" as const, ...(people.has(c.email) ? {} : { ours: true }) })),
  ];
}
