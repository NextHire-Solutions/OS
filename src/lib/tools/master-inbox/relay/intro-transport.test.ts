/*
 * The introduction's transport (intro-transport.ts): the server's switch first, then the composer's own send path,
 * from Nicole's channel, with the Introduce button's settings — and an honest answer about what EmailBison did.
 * Nothing here reaches a database or EmailBison: the send core is a fake that records what it was handed.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import type { SendOutboundReplyInput, SendOutboundReplyResult } from "../inbox/send-reply.ts";
import { createIntroTransport, introFailure, type IntroSend } from "./intro-transport.ts";

const INTRO: IntroSend = {
  workspaceId: "ws-1",
  threadId: "thread-1",
  senderChannelId: "chan-nicole",
  to: { name: "Sam Agent", email: "sam@agent.test" },
  cc: [{ name: "Nicole Collins", email: "nicole.c@brokerstaffer.com" }, { name: "Wendy Wagner", email: "wendy@wagner.test" }],
  subject: "Intro: Sam & Wagner Realty",
  html: "<p>Hey Sam,</p>",
};

function fake(answer: SendOutboundReplyResult | Error) {
  const calls: SendOutboundReplyInput[] = [];
  const sendReply = async (input: SendOutboundReplyInput) => {
    calls.push(input);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { calls, sendReply, admin: () => ({}) as never };
}
const OK: SendOutboundReplyResult = { ok: true, provider: "emailbison", providerMessageId: "9001", externalMessageId: "eb:reply:9001", feedback: null };

test("switch off (unset, or anything but 1): refused before anything is read, built or sent", async () => {
  for (const env of [{}, { OS_AUTO_INTRO_LIVE_SEND: "true" }, { OS_BROKERAGE_RELAY_LIVE_SEND: "1" }]) {
    const f = fake(OK);
    const r = await createIntroTransport({ env, sendReply: f.sendReply, admin: f.admin }).send(INTRO);
    assert.deepEqual(r, { ok: false, gated: "live_send_off", error: "OS_AUTO_INTRO_LIVE_SEND is not set to 1 — nothing was sent", definite: true });
    assert.equal(f.calls.length, 0, JSON.stringify(env));
  }
});

test("switch on: the composer's send path, from Nicole's channel, with the Introduce button's settings", async () => {
  const f = fake(OK);
  const r = await createIntroTransport({ env: { OS_AUTO_INTRO_LIVE_SEND: "1" }, sendReply: f.sendReply, admin: f.admin }).send(INTRO);
  assert.deepEqual(r, { ok: true, messageId: "9001" });
  assert.equal(f.calls.length, 1);
  const c = f.calls[0];
  assert.equal(c.senderChannelId, "chan-nicole");
  assert.equal(c.workspaceId, "ws-1");
  assert.equal(c.threadId, "thread-1");
  assert.deepEqual(c.body, { kind: "html", html: "<p>Hey Sam,</p>" });
  assert.equal(c.subject, "Intro: Sam & Wagner Realty");
  assert.equal(c.subjectChanged, true, "the Introduce subject: a new email on EmailBison, as a press sends it");
  assert.deepEqual(c.to, [{ email_address: "sam@agent.test", name: "Sam Agent" }]);
  assert.deepEqual(c.cc, [{ email_address: "nicole.c@brokerstaffer.com" }, { email_address: "wendy@wagner.test" }]);
  assert.equal(c.bcc, undefined);
  assert.equal(c.replyAll, false);
  assert.deepEqual(c.actor, { kind: "automation", name: "automatic introduction" });
  assert.equal(c.attachments, undefined);
});

test("nothing to send from, to, or copy: refused without a call", async () => {
  for (const bad of [{ ...INTRO, senderChannelId: "" }, { ...INTRO, cc: [] }, { ...INTRO, to: { name: null, email: "" } }]) {
    const f = fake(OK);
    const r = await createIntroTransport({ env: { OS_AUTO_INTRO_LIVE_SEND: "1" }, sendReply: f.sendReply, admin: f.admin }).send(bad);
    assert.equal(r.ok, false);
    assert.equal(f.calls.length, 0);
  }
});

test("what a failure means: refused before EmailBison, or by it (4xx) — definite; no answer, or a 5xx — may have gone", async () => {
  const fail = (status: number, body: { error: string; status?: number | null; detail?: string }) => ({ ok: false as const, status, body });
  assert.deepEqual(introFailure(fail(400, { error: "That mailbox is disconnected and cannot send. Choose another From." })), { error: "That mailbox is disconnected and cannot send. Choose another From.", definite: true });
  assert.equal(introFailure(fail(404, { error: "Thread not found" })).definite, true);
  assert.equal(introFailure(fail(500, { error: "sender_email.id missing from inbound payload — cannot reply." })).definite, true);
  assert.deepEqual(introFailure(fail(502, { error: "Unprocessable", status: 422, detail: "{\"message\":\"bad\"}" })), { error: "EmailBison 422: Unprocessable: {\"message\":\"bad\"}", definite: true });
  assert.equal(introFailure(fail(502, { error: "rate limited", status: 429 })).definite, true);
  assert.equal(introFailure(fail(502, { error: "fetch failed", status: null })).definite, false);
  assert.equal(introFailure(fail(502, { error: "Bad gateway", status: 503 })).definite, false);
  // Through the transport.
  const f = fake(fail(502, { error: "fetch failed", status: null }));
  const r = await createIntroTransport({ env: { OS_AUTO_INTRO_LIVE_SEND: "1" }, sendReply: f.sendReply, admin: f.admin }).send(INTRO);
  assert.deepEqual(r, { ok: false, gated: null, error: "fetch failed", definite: false });
});

test("the send core throws: it may have gone — never definite, so never sent again by itself", async () => {
  const f = fake(new Error("EMAILBISON_API_KEY is not set"));
  const r = await createIntroTransport({ env: { OS_AUTO_INTRO_LIVE_SEND: "1" }, sendReply: f.sendReply, admin: f.admin }).send(INTRO);
  assert.deepEqual(r, { ok: false, gated: null, error: "EMAILBISON_API_KEY is not set", definite: false });
});
