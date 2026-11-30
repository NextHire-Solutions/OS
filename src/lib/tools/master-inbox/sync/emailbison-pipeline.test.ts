/*
 * The EmailBison webhook's background pipeline (audit, 30 Nov), against the fake PostgREST and a fake EmailBison:
 *  - the reply agent is handed the sender mailbox's name (as the standalone Master Inbox does);
 *  - every page of OUR sender addresses is read (not the first 50), kept for a while, and an outbound row is never
 *    rewritten as the lead's;
 *  - the From display name is stored on the lead's messages.
 * The AI labeller and the reply agent are stand-ins: nothing here reaches OpenAI.
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "../test/fake-postgrest.ts";
import type { EmailBisonWebhookEnvelope } from "../emailbison/types.ts";

configureFakeEnvironment("MASTER_INBOX_");
const db = new FakePostgrest();
const WS = "ws-1";

/** Our inboxes: 60 pages of 15 (900 senders). The introduction mailbox is the very last one. */
const SENDERS = Array.from({ length: 900 }, (_, i) => ({ id: i + 1, email: i === 899 ? "nicole.c@brokerstaffer.com" : `inbox${i + 1}@outreach.test` }));
let senderPagesFail = false;
const senderPageCalls: number[] = [];
let conversation: Record<string, unknown> = {};
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.host !== "emailbison.test") return db.fetch(input as string, init);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (url.pathname.endsWith("/switch-workspace")) return json({ data: { name: "BrokerStaffer" } });
  if (url.pathname === "/api/sender-emails") {
    const page = Number(url.searchParams.get("page"));
    senderPageCalls.push(page);
    if (senderPagesFail) return json({ message: "Too Many Attempts." }, 429);
    return json({ data: SENDERS.slice((page - 1) * 15, page * 15) });
  }
  if (/\/api\/replies\/\d+\/conversation-thread$/.test(url.pathname)) return json({ data: conversation });
  return json({ data: [] });
}) as typeof fetch;
for (const m of ["warn", "error", "info", "log"] as const) mock.method(console, m, () => {});

const agentCalls: unknown[][] = [];
mock.module("@/lib/tools/master-inbox/ai/runtime", {
  namedExports: { runReplyAgentForThread: async (...args: unknown[]) => { agentCalls.push(args); return { status: "no_agent", reason: "test" }; } },
});
mock.module("@/lib/tools/master-inbox/ai/run", {
  namedExports: { labelInboundMessage: async () => ({ status: "skipped_no_config" }) },
});

const eb = await import("./emailbison.ts");
const handleEmailBisonEvent = eb.handleEmailBisonEvent;
const forgetSenderAddresses = (eb as { forgetSenderAddresses?: () => void }).forgetSenderAddresses ?? (() => {});

const LEAD = { id: 52485, email: "jeff@firstsourcecare.com", first_name: "Jeffrey", last_name: "Holland" };
const CAMPAIGN = { id: 840, name: "Rise Real Estate Tujunga 1" };
const INTRO = { id: 2552502, from_email_address: "nicole.c@brokerstaffer.com", from_name: "Nicole Collins", subject: "Intro: Jeffrey & Rise", html_body: "<div>Hey Jeffrey,</div>", text_body: "Hey Jeffrey,", to: [{ address: "jeff@firstsourcecare.com" }], date_received: "2026-10-29T13:10:56.000Z" };
const REPLY = { id: 2553538, email_subject: "Re: Intro: Jeffrey & Rise", html_body: "<p>Thanks!</p>", text_body: "Thanks!", from_name: "Jeffrey Holland", from_email_address: "jeff@firstsourcecare.com", to: [{ address: "inbox3@outreach.test" }], date_received: "2026-10-29T14:59:06.000Z" };
// A test fixture: only the fields the pipeline reads, so it is cast to the full webhook type (tsc).
const envelope = (reply: Record<string, unknown>) => ({
  event: { type: "LEAD_REPLIED", name: "Lead replied", workspace_id: 7, workspace_name: "BrokerStaffer" },
  data: { lead: LEAD, campaign: CAMPAIGN, sender_email: { id: 3, email: "inbox3@outreach.test", name: "Nicole Collins" }, reply },
}) as unknown as EmailBisonWebhookEnvelope;
const msg = (ext: string) => db.rows("messages").find((m) => m.external_message_id === ext);

function seed() {
  db.reset();
  forgetSenderAddresses();
  agentCalls.length = 0;
  senderPageCalls.length = 0;
  senderPagesFail = false;
  db.seed("workspaces", [{ id: WS, created_at: "2026-01-01T00:00:00.000Z" }]);
  db.seed("clients", [{ id: "client-unknown", name: "Unknown", slug: "unknown", aliases: [] }]);
  const [jeff] = db.seed("leads", [{ workspace_id: WS, email: LEAD.email, full_name: "Jeffrey Holland", emailbison_lead_id: String(LEAD.id) }]);
  const [thread] = db.seed("threads", [{ workspace_id: WS, lead_id: jeff.id, emailbison_thread_id: `eb:lead:${LEAD.id}:campaign:${CAMPAIGN.id}`, client_id: "client-unknown", campaign_name: CAMPAIGN.name, subject: "Re: Jeffrey?", created_at: "2026-10-29T00:11:42.000Z" }]);
  // Nicole's introduction as the send path stored it: OUR email.
  db.seed("messages", [{ workspace_id: WS, thread_id: thread.id, direction: "outbound", external_message_id: `eb:reply:${INTRO.id}`, emailbison_reply_id: String(INTRO.id), sender: INTRO.from_email_address, subject: INTRO.subject, sent_at: INTRO.date_received, recipients: { to: [LEAD.email] } }]);
  conversation = { older_messages: [INTRO], current_reply: REPLY, newer_messages: [] };
  return thread.id as string;
}

async function settle(done: () => boolean) {
  for (let i = 0; i < 300 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
}

test("the reply agent is handed the sender mailbox's name (ourName), as in the standalone", async () => {
  const thread = seed();
  assert.deepEqual(await handleEmailBisonEvent(envelope(REPLY)), { ok: true });
  await settle(() => agentCalls.length > 0);
  assert.deepEqual(agentCalls, [[WS, thread, { ourName: "Nicole Collins" }]]);
});

test("every page of our sender addresses is read: an introduction from inbox #900 stays OURS; the list is kept for the next reply", async () => {
  seed();
  await handleEmailBisonEvent(envelope(REPLY));
  await settle(() => agentCalls.length > 0);
  assert.equal(Math.max(...senderPageCalls), 61, "all 60 pages, then the empty one");
  assert.equal(msg(`eb:reply:${INTRO.id}`)!.direction, "outbound", "Nicole's introduction is still ours");
  assert.equal(msg(`eb:reply:${REPLY.id}`)!.direction, "inbound");

  const before = senderPageCalls.length;
  agentCalls.length = 0;
  await handleEmailBisonEvent(envelope({ ...REPLY, id: 2553999 }));
  await settle(() => agentCalls.length > 0);
  assert.equal(senderPageCalls.length, before, "the next reply reuses the list instead of 61 more calls");
});

test("with the sender list unreadable (429), a stored outbound email is never rewritten as the lead's", async () => {
  seed();
  senderPagesFail = true;
  await handleEmailBisonEvent(envelope(REPLY));
  await settle(() => agentCalls.length > 0);
  assert.equal(msg(`eb:reply:${INTRO.id}`)!.direction, "outbound");
  // A cut-short walk is not kept: the next reply walks again.
  senderPagesFail = false;
  const before = senderPageCalls.length;
  agentCalls.length = 0;
  await handleEmailBisonEvent(envelope({ ...REPLY, id: 2554001 }));
  await settle(() => agentCalls.length > 0);
  assert.ok(senderPageCalls.length > before, "walked again");
});

test("the lead's From display name is stored (webhook and conversation backfill)", async () => {
  seed();
  const OLDER = { id: 2552250, from_email_address: LEAD.email, from_name: " Jeff H. ", text_body: "Who is this?", to: [{ address: "inbox3@outreach.test" }], date_received: "2026-10-28T10:00:00.000Z" };
  conversation = { older_messages: [OLDER, INTRO], current_reply: REPLY, newer_messages: [] };
  await handleEmailBisonEvent(envelope(REPLY));
  await settle(() => agentCalls.length > 0);
  assert.equal(msg(`eb:reply:${REPLY.id}`)!.sender_name, "Jeffrey Holland");
  assert.equal(msg(`eb:reply:${OLDER.id}`)!.sender_name, "Jeff H.");
  assert.equal(msg(`eb:reply:${INTRO.id}`)!.sender_name, undefined, "never on our own email");
});

test("the lead's next reply keeps the phones, emails and Preferred choices staff added (custom_fields merged)", async () => {
  seed();
  const lead = db.rows("leads")[0];
  lead.custom_fields = { phone: "305-555-0100", phones: ["305-555-0100", "305-555-0199"], preferred_phone: "305-555-0199", preferred_email: "jeff.h@gmail.com" };
  await handleEmailBisonEvent({ ...envelope(REPLY), data: { ...envelope(REPLY).data, lead: { ...LEAD, custom_variables: [{ name: "phone", value: "305-555-0111" }, { name: "office city", value: "Tujunga" }] } } } as unknown as EmailBisonWebhookEnvelope);
  await settle(() => agentCalls.length > 0);
  assert.deepEqual(db.rows("leads")[0].custom_fields, {
    phone: "305-555-0111", phones: ["305-555-0100", "305-555-0199"], preferred_phone: "305-555-0199", preferred_email: "jeff.h@gmail.com", "office city": "Tujunga",
  });
});
