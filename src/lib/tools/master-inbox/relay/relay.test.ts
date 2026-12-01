/*
 * Interested replies → the brokerage, end to end against the in-memory
 * database (test/fake-postgrest.ts). Postmark is a fake transport that records
 * what it was handed; the fake database refuses any request to any other host
 * and lists it in `db.blocked`, which every test asserts is empty — so nothing
 * here can leave the process, and the tests prove what the relay does when it
 * is in practice (the default): it decides and records, and never calls the
 * transport.
 */

import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest, type Row } from "../test/fake-postgrest.ts";
import type { RelayEmail } from "./message.ts";
import type { SendResult, Transport } from "./postmark.ts";
import type { Env } from "./gate.ts";

configureFakeEnvironment("MASTER_INBOX_");
for (const v of ["OS_BROKERAGE_RELAY_LIVE_SEND", "POSTMARK_SERVER_TOKEN", "OS_BROKERAGE_RELAY_FROM", "OS_BROKERAGE_RELAY"]) delete process.env[v];

const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;
for (const m of ["log", "warn", "error", "info"] as const) mock.method(console, m, () => {});

const relay = await import("./relay.ts");

const WS = "00000000-0000-4000-8000-000000000001";
const GO_LIVE = "2026-10-15T00:00:00.000Z";
const NOW = new Date("2026-10-15T15:00:00.000Z");
const at = (min: number) => new Date(NOW.getTime() + min * 60_000).toISOString();
const LIVE = { OS_BROKERAGE_RELAY_LIVE_SEND: "1" };

/* ------------------------------------------------------------ the fake Postmark */

const handed: RelayEmail[] = [];
let answer: SendResult = { ok: true, messageId: "pm-1", submittedAt: null };
const transport: Transport = {
  async send(email) {
    handed.push(email);
    return answer;
  },
};

/* ------------------------------------------------------------ the fake database */

function add(table: string, rows: Row[]): Array<Row & { id: string }> {
  const all = db.seed(table, [...db.rows(table), ...rows]);
  return all.slice(all.length - rows.length);
}

let L: Record<"interested" | "meetings" | "notInterested" | "introduction" | "unsubscribe", string>;
let P: Record<"jeff" | "wag" | "paused" | "demo" | "unknown", string>;
let C: Record<"jeff" | "wag" | "paused" | "demo", string>;

function seed(settings: Row = {}, jeffRelay: Row = {}) {
  db.reset();
  handed.length = 0;
  answer = { ok: true, messageId: "pm-1", submittedAt: null };
  db.seed("workspaces", [{ id: WS }]);
  const [interested, meetings, notInterested, introduction, unsubscribe] = db.seed("labels", [
    { workspace_id: WS, name: "Interested" },
    { workspace_id: WS, name: "Meetings Booked" },
    { workspace_id: WS, name: "Not Interested" },
    { workspace_id: WS, name: "Introduction" },
    { workspace_id: WS, name: "Unsubscribe" },
  ]);
  L = { interested: interested.id, meetings: meetings.id, notInterested: notInterested.id, introduction: introduction.id, unsubscribe: unsubscribe.id };
  const [jeff, wag, paused, demo, unknown] = db.seed("clients", [
    { name: "Jeff Cook Real Estate", slug: "jeff-cook-real-estate", aliases: [] },
    { name: "Wagner Realty", slug: "wagner-realty", aliases: [] },
    { name: "Sleepy Homes", slug: "sleepy-homes", aliases: [] },
    { name: "Demo Portal", slug: "demo-portal", aliases: [] },
    { name: "Unknown", slug: "unknown", aliases: [] },
  ]);
  P = { jeff: jeff.id, wag: wag.id, paused: paused.id, demo: demo.id, unknown: unknown.id };
  const [cJeff, cWag, cPaused, cDemo] = db.seed("os_clients", [
    {
      name: "Jeff Cook Real Estate", aliases: [], status: "active", mi_client_id: jeff.id, brokerage: "Jeff Cook Real Estate",
      contact_name: "Angela Oakes", contact_role: "Recruiter", contact_email: "angela@jeffcook.test",
      contact2_name: "Lance Overstreet", contact2_role: "Broker", contact2_email: "lance@jeffcook.test",
      contact3_name: "Stan Taylor", contact3_role: "Broker", contact3_email: "stan@jeffcook.test",
      contact_territories: { "1": ["Charlotte"], "2": ["Charleston", "Summerville"], "3": ["Charleston", "Summerville"] },
      more_contacts: [], intro_variants: [], relay_settings: (jeffRelay.enabled === true && !("live" in jeffRelay) ? { ...jeffRelay, live: true } : jeffRelay), pipeline_entry: "introduction",
    },
    { name: "Wagner Realty", aliases: [], status: "active", mi_client_id: wag.id, contact_name: "Wendy Wagner", contact_role: "Owner", contact_email: "wendy@wagner.test", relay_settings: {}, pipeline_entry: "introduction" },
    { name: "Sleepy Homes", aliases: [], status: "paused", mi_client_id: paused.id, contact_name: "Pat", contact_role: "Owner", contact_email: "pat@sleepy.test", relay_settings: {} },
    { name: "Demo Portal", aliases: [], status: "active", mi_client_id: demo.id, contact_name: "Demo Person", contact_role: "Owner", contact_email: "demo@demo.test", relay_settings: {} },
  ]);
  C = { jeff: cJeff.id, wag: cWag.id, paused: cPaused.id, demo: cDemo.id };
  // Every brokerage here is on pay per lead unless a test says otherwise (30 Nov: the hand-off goes live for no one else).
  db.seed("os_usage_billing_settings", [cJeff, cWag, cPaused, cDemo].map((c) => ({ os_client_id: c.id, test_only: true })));
  db.seed("os_relay_settings", [
    { workspace_id: WS, enabled: true, practice_mode: true, mode: "automatic", forward_later_replies: false, counts_as_introduction: false, hourly_cap: 5, enabled_since: GO_LIVE, ...settings },
  ]);
  for (const t of ["os_brokerage_relays", "os_brokerage_relay_agents", "os_relay_campaigns", "os_campaign_portals", "os_portal_blocks", "os_notifications",
    "leads", "threads", "messages", "label_assignments", "client_dnc_entries", "client_agents", "client_pipeline_entries", "client_pipeline_stages"]) db.seed(t, []);
}

interface Conv {
  portal: string;
  campaign: string;
  campaignId?: string;
  name?: string;
  email?: string;
  text?: string;
  subject?: string;
  /** The agent's message's own subject (an auto-reply puts "Automatic reply:" here). */
  replySubject?: string;
  replyAt?: string;
}

function conversation(c: Conv) {
  const [lead] = add("leads", [{ full_name: c.name ?? "Jordan Ellis", email: c.email ?? "jordan@coastal.test" }]);
  const [thread] = add("threads", [{
    workspace_id: WS, client_id: c.portal, lead_id: lead.id, campaign_id: c.campaignId ?? "101", campaign_name: c.campaign,
    source_provider: "emailbison", subject: c.subject ?? "Quick question, Jordan",
  }]);
  const [outbound, reply] = add("messages", [
    { thread_id: thread.id, direction: "outbound", sender: "nicole.c@brokerstaffer.com", sender_name: "Nicole Collins", subject: "Quick question, Jordan", body_text: "Hi Jordan, I came across your listings and wanted to ask…", sent_at: at(-24 * 60) },
    { thread_id: thread.id, direction: "inbound", sender: c.email ?? "jordan@coastal.test", sender_name: c.name ?? "Jordan Ellis", subject: c.replySubject ?? "Re: Quick question, Jordan", body_text: c.text ?? "Sure, happy to chat. Mornings work best — (843) 555-0142.", sent_at: c.replyAt ?? at(-3), raw_payload: { data: { reply: { raw_message_id: "<agent-1@mail.test>" } } } },
  ]);
  return { lead, thread, outbound, reply };
}

function label(labelId: string, threadId: string, when = at(-2)) {
  add("label_assignments", [{ workspace_id: WS, label_id: labelId, target_type: "thread", target_id: threadId, assigned_at: when }]);
}

const CHARLESTON = "Jeff Cook Real Estate + Charleston, SC + ZF NS1";
/*
 * The Introduction label after a hand-off (handoff-introduction.ts), faked: it records the conversation and does what
 * the real label does to the conversation's labels (one label per conversation: Introduction replaces the others).
 * `alertSettled` says the Interested Slack alert has had its turn, unless a test says otherwise.
 */
const introduced: string[] = [];
let introduceFails: string | null = null;
let alertDone = true;
const fakeIntroduce = async (threadId: string) => {
  if (introduceFails) return { ok: false as const, error: introduceFails };
  introduced.push(threadId);
  const keep = db.rows("label_assignments").filter((r) => !(r.target_type === "thread" && r.target_id === threadId));
  db.seed("label_assignments", [...keep, { workspace_id: WS, label_id: L.introduction, target_type: "thread", target_id: threadId, assigned_at: new Date().toISOString() }]);
  return { ok: true as const, announced: true };
};
const deps = (env: Env = {}) => ({ ws: WS, transport, env, introduce: fakeIntroduce, alertSettled: async () => alertDone });
const records = () => db.rows("os_brokerage_relays");
const recordFor = (threadId: string) => records().find((r) => r.thread_id === threadId)!;

/** Nothing written outside the OS's own tables, and nothing sent to any host but the fake database. */
function assertContained() {
  const writes = db.calls.filter((c) => !["GET", "HEAD"].includes(c.method));
  assert.deepEqual(writes.filter((c) => !c.table.startsWith("os_")).map((c) => `${c.method} ${c.table}`), [], "only os_* tables are written");
  assert.deepEqual(db.blocked, [], "no request left for any other host");
}

/* ============================================================ the defaults */

test("PRACTICE (the default): decided, recorded with the full message, and the transport is never called", async () => {
  seed();
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);

  const r = await relay.sweepBrokerageRelay(NOW, deps());
  assert.deepEqual(r.outcomes, { practice: 1 }, JSON.stringify(r));
  assert.equal(handed.length, 0, "never handed to Postmark");

  const rec = recordFor(thread.id);
  assert.equal(rec.status, "practice");
  assert.equal(rec.practice, true);
  assert.equal(rec.os_client_id, C.jeff);
  assert.equal(rec.resolved_by, "campaign_name");
  assert.deepEqual((rec.recipients as Row[]).map((x) => x.email), ["lance@jeffcook.test", "stan@jeffcook.test"], "Charleston's people");
  assert.equal(rec.from_address, "agents@leads.brokerstaffer.com");
  assert.equal(rec.from_name, "Jordan Ellis via BrokerStaffer");
  assert.equal(rec.reply_to, '"Jordan Ellis" <jordan@coastal.test>');
  // The agreed format (plan §2): the conversation's subject; the agent's words, then the conversation quoted.
  assert.equal(rec.subject, "Re: Quick question, Jordan");
  assert.ok(String(rec.text_body).startsWith("Sure, happy to chat."));
  assert.match(String(rec.text_body), /Nicole Collins wrote:\n> Hi Jordan/);
  assert.deepEqual(rec.headers, [{ Name: "In-Reply-To", Value: "<agent-1@mail.test>" }, { Name: "References", Value: "<agent-1@mail.test>" }]);
  assert.equal(rec.pipeline_action, "label_introduction", "an existing client: labelled Introduction once a hand-off really goes (20 Nov)");
  assert.equal(rec.counts_as_introduction, false);
  assertContained();
});

test("View email (23 Oct): a practised hand-off's email exactly as Postmark would be given it — reading it sends nothing and writes nothing", async () => {
  seed({ mode: "one_click" });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  const rec = recordFor(thread.id);
  const callsBefore = db.calls.length;
  const v = await relay.relayEmailView(String(rec.id), { ws: WS, env: {} });
  assert.deepEqual([v.prepared, v.record.status, v.record.practice, v.server.liveSendAllowed], [true, "ready", true, false]);
  const { addressHeader } = await import("./message.ts");
  const { postmarkPayload } = await import("./postmark.ts");
  // The headers a real send would carry, built by the send's own function from the same record.
  const sent = postmarkPayload({
    fromName: String(rec.from_name), fromAddress: String(rec.from_address), from: "", to: rec.recipients as Array<{ name: string | null; email: string }>,
    toHeader: (rec.recipients as Array<{ name: string | null; email: string }>).map((x) => addressHeader(x.name, x.email)).join(", "),
    replyTo: String(rec.reply_to), subject: String(rec.subject), textBody: String(rec.text_body), htmlBody: String(rec.html_body),
    headers: rec.headers as Array<{ Name: string; Value: string }>, metadata: {},
  }, v.postmark.stream);
  const e = v.email!;
  assert.equal(e.from, sent.From);
  assert.equal(e.to.map((t) => t.header).join(", "), sent.To);
  assert.deepEqual(e.to.map((t) => t.email), ["lance@jeffcook.test", "stan@jeffcook.test"]);
  assert.equal(e.replyTo, sent.ReplyTo);
  assert.equal(e.subject, sent.Subject);
  assert.equal(e.textBody, sent.TextBody);
  assert.equal(e.htmlBody, sent.HtmlBody);
  assert.deepEqual(e.headers, sent.Headers);
  assert.deepEqual([v.postmark.trackOpens, v.postmark.trackLinks, v.postmark.tag], [sent.TrackOpens, sent.TrackLinks, sent.Tag]);
  assert.equal(v.record.agentName, "Jordan Ellis");
  assert.equal(handed.length, 0, "never handed to Postmark");
  assert.deepEqual(db.calls.slice(callsBefore).filter((c) => !["GET", "HEAD"].includes(c.method)), [], "reading it writes nothing");
  assertContained();

  // One that stopped before an email was built: said so, no email.
  const [held] = add("os_brokerage_relays", [{ workspace_id: WS, thread_id: thread.id, kind: "handoff", status: "held", reason: "no_recipients", recipients: [], practice: true, created_at: at(-1) }]);
  const h = await relay.relayEmailView(held.id, { ws: WS, env: {} });
  assert.deepEqual([h.prepared, h.email], [false, null]);
  await assert.rejects(relay.relayEmailView("11111111-1111-4111-8111-111111111111", { ws: WS, env: {} }), /No such hand-off/);
});

test("practice even with every database switch open, while OS_BROKERAGE_RELAY_LIVE_SEND is unset — and the REAL transport is never reached", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  // No fake transport: the relay builds the real Postmark one. Any request it made would land in db.blocked.
  const r = await relay.sweepBrokerageRelay(NOW, { ws: WS, env: {} });
  assert.deepEqual(r.outcomes, { practice: 1 });
  assert.equal(recordFor(thread.id).practice, true);
  assertContained();
});

test("practice when the env switch is on but Settings still says practice, or the brokerage's own switch is off", async () => {
  for (const [settings, jeffRelay, why] of [
    [{ practice_mode: true }, { enabled: true }, "practice mode"],
    [{ practice_mode: false }, {}, "brokerage switch off"],
  ] as const) {
    seed(settings, jeffRelay);
    const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
    label(L.interested, thread.id);
    const r = await relay.sweepBrokerageRelay(NOW, deps(LIVE));
    assert.deepEqual(r.outcomes, { practice: 1 }, why);
    assert.equal(handed.length, 0, why);
    assertContained();
  }
});

test("the global switch off: nothing at all — not read, not recorded", async () => {
  seed({ enabled: false, practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const r = await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  assert.equal(r.off, "switched off in Settings");
  assert.equal(records().length, 0);
  assert.equal(handed.length, 0);
  assertContained();
});

test("no settings row (never switched on), migration 0035 not run, or OS_BROKERAGE_RELAY=0: off", async () => {
  seed();
  db.seed("os_relay_settings", []);
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  assert.equal((await relay.sweepBrokerageRelay(NOW, deps(LIVE))).off, "switched off in Settings");
  db.missingTables.add("os_relay_settings");
  assert.equal((await relay.sweepBrokerageRelay(NOW, deps(LIVE))).off, "migration 0035 has not been run");
  db.missingTables.clear();
  seed();
  assert.equal((await relay.sweepBrokerageRelay(NOW, deps({ ...LIVE, OS_BROKERAGE_RELAY: "0" }))).off, "OS_BROKERAGE_RELAY=0");
  assert.equal(records().length, 0);
  assert.equal(handed.length, 0);
  assertContained();
});

/* ============================================================ live */

test("LIVE only with every lock open: handed to Postmark once, exactly as the plan shows it", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const r = await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  assert.deepEqual(r.outcomes, { sent: 1 }, JSON.stringify(r));
  assert.equal(handed.length, 1);
  const e = handed[0];
  assert.equal(e.from, '"Jordan Ellis via BrokerStaffer" <agents@leads.brokerstaffer.com>');
  assert.equal(e.toHeader, '"Lance Overstreet" <lance@jeffcook.test>, "Stan Taylor" <stan@jeffcook.test>');
  assert.equal(e.replyTo, '"Jordan Ellis" <jordan@coastal.test>');
  assert.equal(e.subject, "Re: Quick question, Jordan");
  const rec = recordFor(thread.id);
  assert.equal(rec.status, "sent");
  assert.equal(rec.practice, false);
  assert.equal(rec.provider_message_id, "pm-1");
  assert.equal(e.metadata.relay_id, rec.id);
  // Next minute: nothing new.
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 60_000), deps(LIVE));
  assert.equal(handed.length, 1);
  assertContained();
});

/*
 * THE PILOT FENCE (24 Oct): BrokerStaffer's own hand-off goes live first. With
 * OS_BROKERAGE_RELAY_LIVE_ONLY=brokerstaffer.com, a client's brokerage that is
 * switched on — by mistake — is only practised, and Postmark is never called
 * for it; BrokerStaffer's own goes to its people. A contact list that mixes in
 * one outside address is practised whole, never sent in part.
 */
function seedBrokerStaffer(contact3: string | null = null) {
  const [portal] = add("clients", [{ name: "BrokerStaffer", slug: "brokerstaffer", aliases: [] }]);
  const [rec] = add("os_clients", [{
    name: "BrokerStaffer", aliases: [], status: "active", mi_client_id: portal.id, brokerage: "BrokerStaffer",
    contact_name: "Ryan", contact_role: "Sales", contact_email: "ryan.j@brokerstaffer.com",
    contact2_name: "Eddy", contact2_role: "Owner", contact2_email: "eddy@brokerstaffer.com",
    ...(contact3 ? { contact3_name: "Outside", contact3_role: "Other", contact3_email: contact3 } : {}),
    more_contacts: [], intro_variants: [], relay_settings: { enabled: true, mode: "automatic", live: true }, pipeline_entry: "introduction",
  }]);
  // On pay per lead, as BrokerStaffer's own record is (a test row): its campaigns hand off to its own sales team.
  add("os_usage_billing_settings", [{ os_client_id: rec.id, test_only: true }]);
  return { portal: portal.id, client: rec.id };
}
const FENCED = { ...LIVE, OS_BROKERAGE_RELAY_LIVE_ONLY: "brokerstaffer.com" };

test("THE PILOT FENCE: a client's brokerage switched on by mistake is only practised — Postmark never called; BrokerStaffer's own goes live to its people", async () => {
  seed({ practice_mode: false, mode: "one_click" }, { enabled: true, mode: "automatic" });
  const bs = seedBrokerStaffer();
  const client = conversation({ portal: P.jeff, campaign: CHARLESTON });
  const ours = conversation({ portal: bs.portal, campaign: "BrokerStaffer - Dallas recruiting", email: "taylor@agent.test", name: "Taylor Agent" });
  label(L.interested, client.thread.id);
  label(L.interested, ours.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps(FENCED));
  const jeff = recordFor(client.thread.id);
  assert.equal(jeff.status, "practice", "the client's hand-off is practised");
  assert.equal(jeff.practice, true);
  assert.match(String(jeff.detail), /OS_BROKERAGE_RELAY_LIVE_ONLY/, "and says why");
  assert.equal(handed.length, 1, "Postmark is called once — for BrokerStaffer only");
  assert.equal(handed[0].toHeader, '"Ryan" <ryan.j@brokerstaffer.com>, "Eddy" <eddy@brokerstaffer.com>');
  assert.ok(handed.every((e) => e.to.every((r) => r.email.endsWith("@brokerstaffer.com"))), "every address handed over is BrokerStaffer's");
  const mine = recordFor(ours.thread.id);
  assert.equal(mine.status, "sent");
  assert.equal(mine.practice, false);
  assertContained();
});

test("THE PILOT FENCE: one outside address among BrokerStaffer's contacts → the whole hand-off is practised, nothing sent in part", async () => {
  seed({ practice_mode: false }, {});
  const bs = seedBrokerStaffer("someone@client-brokerage.test");
  const ours = conversation({ portal: bs.portal, campaign: "BrokerStaffer - Dallas recruiting", email: "taylor@agent.test", name: "Taylor Agent" });
  label(L.interested, ours.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps(FENCED));
  assert.equal(recordFor(ours.thread.id).status, "practice");
  assert.equal(handed.length, 0);
});

test("THE PILOT FENCE: set but naming no valid domain fences everything; unset leaves the locks as they were", async () => {
  seed({ practice_mode: false }, { enabled: true, mode: "automatic" });
  const bs = seedBrokerStaffer();
  const a = conversation({ portal: bs.portal, campaign: "BrokerStaffer - Dallas recruiting", email: "taylor@agent.test", name: "Taylor Agent" });
  label(L.interested, a.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps({ ...LIVE, OS_BROKERAGE_RELAY_LIVE_ONLY: " , not a domain" }));
  assert.equal(recordFor(a.thread.id).status, "practice");
  assert.equal(handed.length, 0);
});

/*
 * PRACTICE OR LIVE PER BROKERAGE (18 Nov, the user: "we do not want to make changes each time for new clients in
 * railway"): each brokerage is set to Practice or Live on the page. Never chosen is Practice — except while the old server
 * list is still set, when it decides as it did (so the change itself sent or stopped nothing).
 */
test("PRACTICE OR LIVE: switched on but never chosen, or set to Practice → practised and says so, Postmark never called; set to Live → sent", async () => {
  for (const [live, status] of [[null, "practice"], [false, "practice"], [true, "sent"]] as const) {
    seed({ practice_mode: false }, { enabled: true, mode: "automatic", live });
    const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
    label(L.interested, thread.id);
    await relay.sweepBrokerageRelay(NOW, deps(LIVE));
    const rec = recordFor(thread.id);
    assert.equal(rec.status, status, `live ${live}`);
    assert.equal(rec.practice, status === "practice", `live ${live}`);
    assert.equal(handed.length, status === "sent" ? 1 : 0, `live ${live}: Postmark`);
    if (status === "practice") assert.equal(rec.detail, "practised: this brokerage is set to Practice", `live ${live}: says why`);
    assertContained();
  }
});

test("PRACTICE OR LIVE: while the old server list is still set, a brokerage never chosen follows it as before — and a choice wins", async () => {
  const list = { ...LIVE, OS_BROKERAGE_RELAY_LIVE_ONLY: "jeffcook.test" };
  for (const [live, status] of [[null, "sent"], [false, "practice"], [true, "sent"]] as const) {
    seed({ practice_mode: false }, { enabled: true, mode: "automatic", live });
    const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
    label(L.interested, thread.id);
    await relay.sweepBrokerageRelay(NOW, deps(list));
    assert.equal(recordFor(thread.id).status, status, `live ${live}, Jeff Cook on the list`);
  }
  // Set to Live but not on the list while it is still set: the list still holds it back (and the transport too).
  seed({ practice_mode: false }, { enabled: true, mode: "automatic", live: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps({ ...LIVE, OS_BROKERAGE_RELAY_LIVE_ONLY: "brokerstaffer.com" }));
  assert.equal(recordFor(thread.id).status, "practice");
  assert.match(String(recordFor(thread.id).detail), /OS_BROKERAGE_RELAY_LIVE_ONLY/);
  assert.equal(handed.length, 0);
});

test("PRACTICE OR LIVE: prepared while Live, set to Practice before the press — the press sends nothing", async () => {
  seed({ practice_mode: false, mode: "one_click" }, { enabled: true, live: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  const rec = recordFor(thread.id);
  assert.deepEqual([rec.status, rec.practice], ["ready", false], "prepared for real, waiting for a press");
  (db.rows("os_clients").find((c) => c.id === C.jeff) as Row).relay_settings = { enabled: true, live: false };
  await relay.sendToBrokerage(String(rec.id), thread.id, "amy@brokerstaffer.com", deps(LIVE), new Date(NOW.getTime() + 60_000)).catch(() => null);
  assert.equal(handed.length, 0, "nothing went");
  assert.equal(recordFor(thread.id).practice, true, "prepared again, in practice");
});

test("PRACTICE OR LIVE: the page's save stores the choice, refuses anything but a yes/no, and an old page can't overwrite a newer choice", async () => {
  seed({}, { enabled: true });
  const out = await relay.saveBrokerageSettings(C.jeff, { live: false }, deps({}));
  assert.equal(out.relay.live, false);
  assert.equal(((db.rows("os_clients").find((c) => c.id === C.jeff) as Row).relay_settings as Row).live, false);
  await assert.rejects(() => relay.saveBrokerageSettings(C.jeff, { live: "yes" }, deps({})), /live must be true \(Live\) or false \(Practice\)/);
  // A page that loaded it as Live, saving after someone set it to Practice: refused, nothing changed.
  await assert.rejects(() => relay.saveBrokerageSettings(C.jeff, { enabled: false, ifRelay: { enabled: true, mode: null, recipients: "intro_contacts", address: null, hourlyCap: null, live: true } }, deps({})), /./);
  const kept = (db.rows("os_clients").find((c) => c.id === C.jeff) as Row).relay_settings as Row;
  assert.deepEqual([kept.enabled, kept.live], [true, false]);
});

test("a definite Postmark refusal frees the agent's slot so Try again works; an unknown outcome refuses a retry", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  answer = { ok: false, gated: null, error: "Postmark refused (422, code 406): Inactive recipient", definite: true };
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  let rec = recordFor(thread.id);
  assert.equal(rec.status, "failed");
  assert.equal(rec.reason, "send_failed");
  assert.equal(db.rows("os_brokerage_relay_agents").length, 0, "slot freed");

  answer = { ok: true, messageId: "pm-2", submittedAt: null };
  const v = await relay.sendToBrokerage(String(rec.id), thread.id, "amy@brokerstaffer.com", deps(LIVE), NOW);
  assert.equal(v.status, "sent");
  assert.equal(handed.length, 2);

  // Unknown outcome: may have gone — never retried, not even by a click.
  seed({ practice_mode: false }, { enabled: true });
  const c2 = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, c2.thread.id);
  answer = { ok: false, gated: null, error: "Postmark did not answer: socket hang up", definite: false };
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  rec = recordFor(c2.thread.id);
  assert.equal(rec.reason, "send_unknown");
  assert.equal(db.rows("os_brokerage_relay_agents").length, 1, "slot kept: it may have been delivered");
  await assert.rejects(relay.sendToBrokerage(String(rec.id), c2.thread.id, "amy@brokerstaffer.com", deps(LIVE), NOW), /check Postmark/);

  // One of several addresses inactive (406): the others may have it — unknown too, said as such (21 Oct review).
  seed({ practice_mode: false }, { enabled: true });
  const c3 = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, c3.thread.id);
  answer = { ok: false, gated: null, error: "Postmark refused an inactive address (422, code 406): Found inactive addresses: angela@jeffcook.test.", definite: false, partial: true };
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  rec = recordFor(c3.thread.id);
  assert.equal(rec.status, "failed");
  assert.equal(rec.reason, "send_partial");
  assert.equal(db.rows("os_brokerage_relay_agents").length, 1, "slot kept");
  await assert.rejects(relay.sendToBrokerage(String(rec.id), c3.thread.id, "amy@brokerstaffer.com", deps(LIVE), NOW), /check Postmark/);
  assertContained();
});

/* ============================================================ one click */

test("ONE CLICK (the default mode): the sweep prepares it; nothing goes until a person presses Send to brokerage", async () => {
  seed({ mode: "one_click", practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const r = await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  assert.deepEqual(r.outcomes, { ready: 1 });
  assert.equal(handed.length, 0);
  const rec = recordFor(thread.id);
  assert.equal(rec.status, "ready");
  assert.equal(db.rows("os_brokerage_relay_agents").length, 0, "a prepared hand-off claims nothing");

  const v = await relay.sendToBrokerage(String(rec.id), thread.id, "amy@brokerstaffer.com", deps(LIVE), NOW);
  assert.equal(v.status, "sent");
  assert.equal(v.decidedBy, "amy@brokerstaffer.com");
  assert.equal(handed.length, 1);
  await assert.rejects(relay.sendToBrokerage(String(rec.id), thread.id, "amy@brokerstaffer.com", deps(LIVE), NOW), /already sent/);
  assert.equal(handed.length, 1);
  assertContained();
});

test("one click in practice: the press records 'would have gone' and sends nothing", async () => {
  seed({ mode: "one_click" });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  const v = await relay.sendToBrokerage(String(recordFor(thread.id).id), thread.id, "amy@brokerstaffer.com", deps(LIVE), NOW);
  assert.equal(v.status, "practice");
  assert.equal(handed.length, 0);
  assertContained();
});

test("a press re-checks: Interested taken off since the sweep prepared it → not sent", async () => {
  seed({ mode: "one_click", practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  db.seed("label_assignments", []);
  const v = await relay.sendToBrokerage(String(recordFor(thread.id).id), thread.id, "amy@brokerstaffer.com", deps(LIVE), NOW);
  assert.equal(v.status, "skipped");
  assert.equal(v.reason, "no_longer_interested");
  assert.equal(handed.length, 0);
});

/* ============================================================ once */

test("once per conversation: the next sweep, a re-label and Meetings Booked on top add nothing", async () => {
  seed();
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  label(L.interested, thread.id, at(0));
  label(L.meetings, thread.id, at(0));
  const again = await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 60_000), deps());
  assert.equal(again.claimed, 0);
  assert.equal(records().length, 1);
});

test("never twice: the same agent's second conversation with the same brokerage is skipped; another brokerage gets its own", async () => {
  seed();
  const a = conversation({ portal: P.jeff, campaign: CHARLESTON });
  const b = conversation({ portal: P.jeff, campaign: "Jeff Cook Real Estate + Summerville", campaignId: "102", email: "jordan@coastal.test" });
  const c = conversation({ portal: P.wag, campaign: "Wagner Realty - Miami agents", campaignId: "200", email: "jordan@coastal.test", subject: "Wagner?" });
  label(L.interested, a.thread.id, at(-3));
  label(L.interested, b.thread.id, at(-2));
  label(L.interested, c.thread.id, at(-1));
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(recordFor(a.thread.id).status, "practice");
  assert.equal(recordFor(b.thread.id).status, "skipped");
  assert.equal(recordFor(b.thread.id).reason, "already_delivered");
  assert.equal(recordFor(c.thread.id).status, "practice");
  // Only that conversation: Wagner's hand-off quotes Wagner's conversation, never Jeff Cook's.
  assert.equal(recordFor(c.thread.id).subject, "Re: Wagner?");
  assert.doesNotMatch(String(recordFor(c.thread.id).text_body), /Jeff Cook|Charleston|Quick question/);
  assert.deepEqual((recordFor(c.thread.id).recipients as Row[]).map((x) => x.email), ["wendy@wagner.test"]);
  assertContained();
});

test("an attempt that stopped after claiming the agent (before 'sending') carries on — it is not 'already delivered' to itself", async () => {
  seed();
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const [rec] = add("os_brokerage_relays", [{
    workspace_id: WS, dedupe_key: `handoff:${thread.id}`, kind: "handoff", thread_id: thread.id, trigger: "Interested", triggered_at: at(-2),
    status: "held", reason: "evaluating", practice: true, created_at: at(-10), updated_at: at(-10), attempts: 0, recipients: [],
  }]);
  add("os_brokerage_relay_agents", [{ workspace_id: WS, os_client_id: C.jeff, agent_email: "jordan@coastal.test", mode: "practice", relay_id: rec.id }]);
  const r = await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(r.rechecked, 1);
  assert.equal(recordFor(thread.id).status, "practice");
});

test("one click: an agent already handed to this brokerage is marked so at once, not offered a button", async () => {
  seed();
  const a = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, a.thread.id, at(-3));
  await relay.sweepBrokerageRelay(NOW, deps());
  db.seed("os_relay_settings", db.rows("os_relay_settings").map((r) => ({ ...r, mode: "one_click" })));
  const b = conversation({ portal: P.jeff, campaign: "Jeff Cook Real Estate + Summerville", campaignId: "102" });
  label(L.interested, b.thread.id, at(1));
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 2 * 60_000), deps());
  assert.equal(recordFor(b.thread.id).status, "skipped");
  assert.equal(recordFor(b.thread.id).reason, "already_delivered");
});

test("a conversation with no campaign at all is never guessed from the inbox: skipped", async () => {
  seed();
  const { thread } = conversation({ portal: P.jeff, campaign: "" });
  db.seed("threads", db.rows("threads").map((t) => (t.id === thread.id ? { ...t, campaign_id: null, campaign_name: null } : t)));
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.deepEqual([recordFor(thread.id).status, recordFor(thread.id).reason], ["skipped", "no_campaign"]);
});

test("practice does not use up the live delivery (claims are kept apart by mode)", async () => {
  seed();
  const a = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, a.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.deepEqual(db.rows("os_brokerage_relay_agents").map((r) => r.mode), ["practice"]);
  // Pilot starts; the same agent's NEW conversation is live.
  db.seed("os_relay_settings", [{ workspace_id: WS, enabled: true, practice_mode: false, mode: "automatic", hourly_cap: 5, enabled_since: GO_LIVE }]);
  db.seed("os_clients", db.rows("os_clients").map((r) => (r.id === C.jeff ? { ...r, relay_settings: { enabled: true, live: true } } : r)));
  const b = conversation({ portal: P.jeff, campaign: "Jeff Cook Real Estate + Charlotte", campaignId: "103" });
  label(L.interested, b.thread.id, at(1));
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 2 * 60_000), deps(LIVE));
  assert.equal(recordFor(b.thread.id).status, "sent");
  assert.deepEqual((recordFor(b.thread.id).recipients as Row[]).map((x) => x.email), ["angela@jeffcook.test"], "Charlotte → Angela");
});

/* ============================================================ which brokerage */

test("unknown campaign: held on the short list; the team assigns it and it goes", async () => {
  seed();
  const { thread } = conversation({ portal: P.unknown, campaign: "Template Zillow Flex", campaignId: "900" });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(recordFor(thread.id).status, "held");
  assert.equal(recordFor(thread.id).reason, "unknown_campaign");

  const overview = await relay.relayOverview({ ws: WS, env: {} });
  assert.deepEqual(overview.held.map((h) => [h.campaignId, h.conversations]), [["900", 1]]);
  assert.equal(overview.server.liveSendAllowed, false);
  assert.equal(overview.server.tokenSet, false);

  const res = await relay.assignCampaign({ platform: "emailbison", campaignId: "900", campaignName: "Template Zillow Flex", osClientId: C.wag, ignore: false }, "amy@brokerstaffer.com", deps(), NOW);
  assert.deepEqual(res, { rechecked: 1, outcomes: { practice: 1 }, queued: 0 });
  const rec = recordFor(thread.id);
  assert.equal(rec.resolved_by, "team");
  assert.equal(rec.os_client_id, C.wag);
  assert.equal(db.rows("os_relay_campaigns")[0].decided_by, "amy@brokerstaffer.com");
  assert.equal(db.rows("os_campaign_portals").length, 0, "portal routing is never changed by the relay");
  assertContained();
});

test("'not a brokerage campaign' skips it for good", async () => {
  seed();
  const { thread } = conversation({ portal: P.unknown, campaign: "Not Interested - All Clients", campaignId: "901" });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  await relay.assignCampaign({ platform: "emailbison", campaignId: "901", campaignName: null, osClientId: null, ignore: true }, "amy@brokerstaffer.com", deps(), NOW);
  assert.equal(recordFor(thread.id).status, "skipped");
  assert.equal(recordFor(thread.id).reason, "ignored_campaign");
});

test("the campaign says one brokerage, the conversation is filed under another: held", async () => {
  seed();
  const { thread } = conversation({ portal: P.wag, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(recordFor(thread.id).reason, "campaign_conflict");
  assert.equal(recordFor(thread.id).detail, "Wagner Realty");

  // The team says it is the campaign's brokerage: the hold clears (21 Oct review — it used to stay held forever).
  await relay.assignCampaign({ platform: "emailbison", campaignId: "101", campaignName: CHARLESTON, osClientId: C.jeff, ignore: false }, "amy@brokerstaffer.com", deps(), NOW);
  const rec = recordFor(thread.id);
  assert.deepEqual([rec.status, rec.resolved_by, rec.os_client_id], ["practice", "team", C.jeff]);
  assertContained();
});

/* ============================================================ the checks */

async function outcomeOf(setup: (thread: Row & { id: string }, lead: Row & { id: string }) => void, conv: Partial<Conv> = {}) {
  seed();
  const { thread, lead } = conversation({ portal: P.jeff, campaign: CHARLESTON, ...conv });
  label(L.interested, thread.id);
  setup(thread, lead);
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  assert.equal(handed.length, 0);
  assertContained();
  const r = recordFor(thread.id);
  return [r.status, r.reason, r.detail ?? null];
}

test("never for a paused or churned brokerage, or Demo Portal", async () => {
  seed();
  const a = conversation({ portal: P.paused, campaign: "Sleepy Homes - Tampa" });
  const b = conversation({ portal: P.demo, campaign: "Demo Portal test campaign", campaignId: "5" });
  label(L.interested, a.thread.id);
  label(L.interested, b.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.deepEqual([recordFor(a.thread.id).status, recordFor(a.thread.id).reason, recordFor(a.thread.id).detail], ["skipped", "brokerage_not_active", "paused"]);
  assert.deepEqual([recordFor(b.thread.id).status, recordFor(b.thread.id).reason], ["skipped", "excluded"]);
});

test("never for an out-of-office or automatic reply", async () => {
  assert.deepEqual(await outcomeOf(() => {}, { text: "I am currently out of the office until Monday, 20 October." }), ["skipped", "auto_reply", null]);
  assert.deepEqual(await outcomeOf(() => {}, { replySubject: "Automatic reply: Quick question", text: "Thanks for your email." }), ["skipped", "auto_reply", null]);
});

test("never for an unsubscribe, in words or by label", async () => {
  assert.deepEqual(await outcomeOf(() => {}, { text: "Interested in nothing — please remove me from your list." }), ["skipped", "unsubscribe", null]);
  assert.deepEqual(await outcomeOf((t) => label(L.unsubscribe, t.id)), ["skipped", "stop_label", "Unsubscribe"]);
});

test("never for anyone on that brokerage's Do Not Contact list — by address, company domain or name", async () => {
  assert.deepEqual(await outcomeOf(() => add("client_dnc_entries", [{ client_id: P.jeff, kind: "agent", name: "J", email: "Jordan@Coastal.test" }])), ["skipped", "dnc", "by email"]);
  assert.deepEqual(await outcomeOf(() => add("client_dnc_entries", [{ client_id: P.jeff, kind: "company", name: "Coastal", domain: "coastal.test" }])), ["skipped", "dnc", "by domain"]);
  assert.deepEqual(await outcomeOf(() => add("client_dnc_entries", [{ client_id: P.jeff, kind: "agent", name: "Jordan Ellis", email: null }])), ["skipped", "dnc", "by name"]);
  // Another brokerage's list is not this brokerage's.
  assert.deepEqual(await outcomeOf(() => add("client_dnc_entries", [{ client_id: P.wag, kind: "agent", name: "Jordan Ellis", email: "jordan@coastal.test" }])), ["practice", null, null]);
});

test("never for an agent the brokerage moved to its DNC List from the new portal's Market — by the address kept apart (0044)", async () => {
  // The entry is by name only ("Someone Else" — a name that would not match); its address is in os_market_dnc_emails.
  assert.deepEqual(await outcomeOf(() => {
    const [e] = add("client_dnc_entries", [{ client_id: P.jeff, kind: "agent", name: "Someone Else", email: null, notes: "From Market" }]);
    add("os_market_dnc_emails", [{ entry_id: e.id, client_id: P.jeff, email: "jordan@coastal.test" }]);
  }), ["skipped", "dnc", "by email"]);
  // Another brokerage's kept address is not this brokerage's.
  assert.deepEqual(await outcomeOf(() => {
    const [e] = add("client_dnc_entries", [{ client_id: P.wag, kind: "agent", name: "Someone Else", email: null, notes: "From Market" }]);
    add("os_market_dnc_emails", [{ entry_id: e.id, client_id: P.wag, email: "jordan@coastal.test" }]);
  }), ["practice", null, null]);
  // Before migration 0044 the table is not there: the list is read as before (nothing held for it).
  assert.deepEqual(await outcomeOf(() => db.missingTables.add("os_market_dnc_emails")), ["practice", null, null]);
  // Any other failure reading it holds the hand-off, as the list's own does — a refused permission naming the table too.
  const out = await outcomeOf(() => { db.failWhen = ({ table }) => table === "os_market_dnc_emails"; });
  db.failWhen = null;
  assert.equal(out[0], "held");
  assert.equal(out[1], "read_error");
  const denied = await outcomeOf(() => { db.failWhen = ({ table }) => (table === "os_market_dnc_emails" ? { code: "42501", message: "permission denied for table os_market_dnc_emails", status: 403 } : false); });
  db.failWhen = null;
  assert.equal(denied[0], "held");
  // Every page of it (28 Oct audit: one read stopped at the database's 1,000-row page): the address on the last page still holds.
  const paged = await outcomeOf(() => {
    db.pageLimit = 2;
    const entries = add("client_dnc_entries", [1, 2, 3].map((i) => ({ client_id: P.jeff, kind: "agent", name: `Market Person ${i}`, email: null, notes: "From Market" })));
    add("os_market_dnc_emails", entries.map((e, i) => ({ entry_id: e.id, client_id: P.jeff, email: i === 2 ? "jordan@coastal.test" : `other${i}@x.test` })));
  });
  db.pageLimit = null;
  assert.deepEqual(paged, ["skipped", "dnc", "by email"]);
});

test("not for an agent the brokerage already has, or one the team already introduced", async () => {
  assert.deepEqual(await outcomeOf(() => add("client_agents", [{ client_id: P.jeff, name: "Jordan Ellis", email: "jordan@coastal.test" }])), ["skipped", "their_agent", null]);
  // On My Agents under another address, or none — matched by first and last name (21 Oct review).
  assert.deepEqual(await outcomeOf(() => add("client_agents", [{ client_id: P.jeff, name: "Jordan A. Ellis", email: "jellis@old.test" }])), ["skipped", "their_agent", "by name"]);
  assert.deepEqual(await outcomeOf(() => add("client_agents", [{ client_id: P.jeff, name: "Jordan Ellis", email: null }])), ["skipped", "their_agent", "by name"]);
  // Another Ellis, or a Jordan on another brokerage's roster: not a match.
  assert.equal((await outcomeOf(() => add("client_agents", [{ client_id: P.jeff, name: "Sam Ellis", email: null }, { client_id: P.wag, name: "Jordan Ellis", email: null }])))[0], "practice", "handed off (practice)");
  // The brokerage's own team member.
  assert.deepEqual(await outcomeOf(() => add("client_team_members", [{ client_id: P.jeff, name: "Jordan Ellis", email: "JORDAN@coastal.test" }])), ["skipped", "their_staff", null]);
  assert.deepEqual(await outcomeOf((t) => label(L.introduction, t.id)), ["skipped", "already_introduced", "Introduction label"]);
  assert.deepEqual(await outcomeOf(() => add("client_pipeline_entries", [{ client_id: P.jeff, lead_email: "jordan@coastal.test", stage: "Introduction" }])), ["skipped", "already_introduced", "in their pipeline"]);
});

test("a DNC list that cannot be read holds — never 'assume fine'", async () => {
  const out = await outcomeOf(() => db.missingTables.add("client_dnc_entries"));
  assert.equal(out[0], "held");
  assert.equal(out[1], "read_error");
});

test("nobody with an address for that market: held until a contact is added", async () => {
  seed();
  db.seed("os_clients", db.rows("os_clients").map((r) => (r.id === C.wag ? { ...r, contact_email: null } : r)));
  const { thread } = conversation({ portal: P.wag, campaign: "Wagner Realty - Miami" });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(recordFor(thread.id).reason, "no_recipients");
  db.seed("os_clients", db.rows("os_clients").map((r) => (r.id === C.wag ? { ...r, contact_email: "wendy@wagner.test" } : r)));
  // A held one is looked at again every five minutes, not every minute.
  assert.equal((await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 60_000), deps())).rechecked, 0);
  const r = await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 6 * 60_000), deps());
  assert.equal(r.rechecked, 1);
  assert.equal(recordFor(thread.id).status, "practice");
});

test("one address of the brokerage's own, when it has chosen that", async () => {
  seed({}, { recipients: "address", address: "recruiting@jeffcook.test" });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.deepEqual(recordFor(thread.id).recipients, [{ name: null, email: "recruiting@jeffcook.test" }]);
});

test("Meetings Booked counts; Not Interested never does", async () => {
  seed();
  const a = conversation({ portal: P.jeff, campaign: CHARLESTON });
  const b = conversation({ portal: P.wag, campaign: "Wagner Realty - Miami", email: "sam@x.test", name: "Sam Lee" });
  label(L.meetings, a.thread.id);
  label(L.notInterested, b.thread.id);
  const r = await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(r.seen, 1);
  assert.equal(recordFor(a.thread.id).trigger, "Meetings Booked");
  assert.equal(records().length, 1);
});

test("no backfill: labels from before the switch went on, or older than the window, are never handed off", async () => {
  seed({ enabled_since: at(-10) });
  const a = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, a.thread.id, at(-20));
  const r = await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(r.seen, 0);
  seed();
  const b = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, b.thread.id, at(-45));
  assert.equal((await relay.sweepBrokerageRelay(NOW, deps())).seen, 0);
  assert.equal(records().length, 0);
});

test("the hourly cap per brokerage: the third in an hour waits, and goes the next hour", async () => {
  seed({ hourly_cap: 2 });
  const convs = ["a@x.test", "b@x.test", "c@x.test"].map((email, i) => conversation({ portal: P.jeff, campaign: CHARLESTON, email, name: `Agent ${"ABC"[i]} Person` }));
  convs.forEach((c, i) => label(L.interested, c.thread.id, at(-3 + i)));
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.deepEqual(convs.map((c) => recordFor(c.thread.id).status), ["practice", "practice", "held"]);
  assert.equal(recordFor(convs[2].thread.id).reason, "hourly_cap");
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 61 * 60_000), deps());
  assert.equal(recordFor(convs[2].thread.id).status, "practice");
});

test("the client's pipeline-entry setting is recorded on the hand-off — and nothing is written to the portal", async () => {
  seed();
  db.seed("os_clients", db.rows("os_clients").map((r) => (r.id === C.jeff ? { ...r, pipeline_entry: "interested" } : r)));
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(recordFor(thread.id).pipeline_action, "enter_at_interested");
  assert.equal(db.rows("client_pipeline_entries").length, 0);
  assertContained();
});

test("a client without the 0036 column reads as today's behaviour", async () => {
  seed();
  db.seed("os_clients", db.rows("os_clients").map(({ pipeline_entry: _drop, ...r }) => r));
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(recordFor(thread.id).pipeline_action, "label_introduction");
});

/* ============================================================ later replies */

test("later replies: off by default; when switched on, relayed once each to the same people", async () => {
  seed();
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  add("messages", [{ thread_id: thread.id, direction: "inbound", sender: "jordan@coastal.test", sender_name: "Jordan Ellis", subject: "Re: Quick question, Jordan", body_text: "Also free Thursday.", sent_at: at(5) }]);
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 10 * 60_000), deps());
  assert.equal(records().length, 1, "off: nothing for the later reply");

  db.seed("os_relay_settings", db.rows("os_relay_settings").map((r) => ({ ...r, forward_later_replies: true })));
  const r = await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 11 * 60_000), deps());
  assert.equal(r.followUps, 1);
  const f = records().find((x) => x.kind === "follow_up")!;
  assert.equal(f.status, "practice", "a practised hand-off's later reply is practice too");
  assert.deepEqual((f.recipients as Row[]).map((x) => x.email), ["lance@jeffcook.test", "stan@jeffcook.test"]);
  assert.ok(String(f.text_body).startsWith("Also free Thursday."), String(f.text_body));
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 12 * 60_000), deps());
  assert.equal(records().filter((x) => x.kind === "follow_up").length, 1);
  assertContained();
});

test("a later reply to a hand-off that was only PRACTISED never goes live, even once the pilot is on", async () => {
  seed({ forward_later_replies: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(recordFor(thread.id).status, "practice");
  // The pilot starts for this brokerage; the agent writes again.
  db.seed("os_relay_settings", db.rows("os_relay_settings").map((r) => ({ ...r, practice_mode: false })));
  db.seed("os_clients", db.rows("os_clients").map((r) => (r.id === C.jeff ? { ...r, relay_settings: { enabled: true, live: true } } : r)));
  add("messages", [{ thread_id: thread.id, direction: "inbound", sender: "jordan@coastal.test", sender_name: "Jordan Ellis", subject: "Re: Quick question, Jordan", body_text: "Any news?", sent_at: at(5) }]);
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 10 * 60_000), deps(LIVE));
  const f = records().find((x) => x.kind === "follow_up")!;
  assert.equal(f.status, "practice", "the brokerage never received the first one");
  assert.equal(handed.length, 0);
});

/* ============================================================ bounces + the record */

test("a bounce marks the hand-off and rings the OS bell", async () => {
  seed();
  add("os_brokerage_relays", [{ workspace_id: WS, dedupe_key: "handoff:t9", kind: "handoff", thread_id: "t9", status: "sent", practice: false, provider_message_id: "pm-9", sent_at: at(-60), brokerage_name: "Jeff Cook Real Estate", agent_name: "Jordan Ellis", os_client_id: null, recipients: [] }]);
  const r = await relay.sweepBrokerageRelay(NOW, {
    ...deps(),
    bounces: async () => ({ ok: true as const, bounces: [{ ID: 5, Type: "HardBounce", MessageID: "pm-9", Email: "angela@jeffcook.test", Description: "Mailbox does not exist" }] }),
  });
  assert.equal(r.bounced, 1);
  const rec = records()[0];
  assert.equal(rec.status, "bounced");
  assert.match(String(rec.error), /HardBounce — angela@jeffcook\.test: Mailbox does not exist/);
  const [n] = db.rows("os_notifications");
  assert.equal(n.kind, "relay_bounce");
  assert.equal(n.ref, "relay_bounce:5");
  assertContained();
});

test("the conversation's record: what reached whom, read without writing", async () => {
  seed();
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  const before = db.calls.length;
  const { available, records: recs } = await relay.threadRelays(thread.id);
  assert.equal(available, true);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].status, "practice");
  assert.deepEqual(recs[0].recipients.map((x) => x.name), ["Lance Overstreet", "Stan Taylor"]);
  assert.ok(db.calls.slice(before).every((c) => c.method === "GET"));
  db.missingTables.add("os_brokerage_relays");
  assert.deepEqual(await relay.threadRelays(thread.id), { available: false, records: [] });
});

test("a tab opened earlier cannot undo a newer change: the save says which version it saw, and is refused if it moved (21 Oct review)", async () => {
  seed();
  db.seed("os_relay_settings", []);
  const first = await relay.saveGlobalSettings({ enabled: true, ifUpdatedAt: null }, "eddy@brokerstaffer.com", { ws: WS }, NOW);
  const seenByTabA = first.updatedAt;
  // Admin B leaves practice and then hits the kill switch.
  const later = new Date(NOW.getTime() + 60_000);
  const b1 = await relay.saveGlobalSettings({ practiceMode: false, ifUpdatedAt: seenByTabA }, "amy@brokerstaffer.com", { ws: WS }, later);
  await relay.saveGlobalSettings({ enabled: false, ifUpdatedAt: b1.updatedAt }, "amy@brokerstaffer.com", { ws: WS }, new Date(later.getTime() + 60_000));
  // Admin A, on the tab opened before, changes only the cap: refused, and the kill switch stays.
  await assert.rejects(relay.saveGlobalSettings({ hourlyCap: 9, ifUpdatedAt: seenByTabA }, "admin@outreachify.io", { ws: WS }, new Date(later.getTime() + 120_000)), (e: Error & { status?: number }) => e.status === 409 && /changed by someone else/.test(e.message));
  const stored = db.rows("os_relay_settings")[0];
  assert.deepEqual([stored.enabled, stored.hourly_cap], [false, 5]);

  // One brokerage: the same, by the settings the page loaded.
  const loaded = (await relay.saveBrokerageSettings(C.jeff, { enabled: false }, { ws: WS })).relay;
  await relay.saveBrokerageSettings(C.jeff, { ifRelay: loaded, enabled: true }, { ws: WS });
  await assert.rejects(relay.saveBrokerageSettings(C.jeff, { ifRelay: loaded, hourlyCap: 3 }, { ws: WS }), (e: Error & { status?: number }) => e.status === 409);
  const row = db.rows("os_clients").find((r) => r.id === C.jeff)!;
  const kept = row.relay_settings as Row;
  assert.deepEqual([kept.enabled, kept.hourly_cap], [true, null], "the newer switch stands; the stale cap was not written");
  assertContained();
});

test("settings: saving the switches and a brokerage's settings writes only os tables, and switching on stamps the go-live", async () => {
  seed();
  db.seed("os_relay_settings", []);
  const g = await relay.saveGlobalSettings({ enabled: true }, "eddy@brokerstaffer.com", { ws: WS }, NOW);
  assert.equal(g.enabled, true);
  assert.equal(g.practiceMode, true, "on means practice until someone says otherwise");
  assert.equal(g.enabledSince, NOW.toISOString());
  await assert.rejects(relay.saveGlobalSettings({ hourlyCap: 0 }, "x", { ws: WS }, NOW), /hourlyCap/);
  const b = await relay.saveBrokerageSettings(C.jeff, { enabled: true, pipelineEntry: "interested" }, { ws: WS });
  assert.equal(b.relay.enabled, true);
  assert.equal(b.pipelineEntry, "interested");
  const row = db.rows("os_clients").find((r) => r.id === C.jeff)!;
  assert.deepEqual(row.relay_settings, { enabled: true, mode: null, recipients: "intro_contacts", address: null, hourly_cap: null });
  assert.equal(row.pipeline_entry, "interested");
  assertContained();
});

/* ============================================================ review fixes (17 Oct) */

/** A transport that takes a moment, so two evaluations overlap the way two requests would. */
function slowTransport(ms = 5): Transport {
  return {
    async send(email) {
      await new Promise((r) => setTimeout(r, ms));
      handed.push(email);
      return answer;
    },
  };
}

test("ONE SEND under a double press: two presses on the same hand-off at once send it once (review fix: send lock)", async () => {
  seed({ mode: "one_click", practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  const id = String(recordFor(thread.id).id);
  const d = { ws: WS, introduce: fakeIntroduce, alertSettled: async () => alertDone, transport: slowTransport(), env: LIVE };
  // Two tabs, or two people, press at the same moment. Both pass the agent-slot claim (it is this record's own).
  const results = await Promise.allSettled([
    relay.sendToBrokerage(id, thread.id, "amy@brokerstaffer.com", d, NOW),
    relay.sendToBrokerage(id, thread.id, "eddy@brokerstaffer.com", d, NOW),
  ]);
  assert.equal(handed.length, 1, "Postmark is handed the email once");
  assert.ok(results.some((r) => r.status === "fulfilled" && r.value.status === "sent"), JSON.stringify(results.map((r) => r.status)));
  for (const r of results) if (r.status === "rejected") assert.match(String(r.reason), /already (sending|sent)/);
  assert.equal(recordFor(thread.id).status, "sent");
  assert.equal(recordFor(thread.id).attempts, 1);
  assertContained();
});

test("ONE SEND when two sweeps re-check the same interrupted hand-off at once (review fix: send lock)", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id, at(-40)); // outside the window: only the re-check reaches it
  const [rec] = add("os_brokerage_relays", [{
    workspace_id: WS, dedupe_key: `handoff:${thread.id}`, kind: "handoff", thread_id: thread.id, trigger: "Interested", triggered_at: at(-40),
    status: "held", reason: "evaluating", practice: true, created_at: at(-40), updated_at: at(-40), attempts: 0, recipients: [],
  }]);
  // Two OS replicas (or a slow sweep overlapping the next) pick it up together.
  const d = { ws: WS, introduce: fakeIntroduce, alertSettled: async () => alertDone, transport: slowTransport(), env: LIVE };
  await Promise.all([relay.sweepBrokerageRelay(NOW, d), relay.sweepBrokerageRelay(NOW, d)]);
  assert.equal(handed.length, 1);
  assert.equal(db.rows("os_brokerage_relays").find((r) => r.id === rec.id)!.status, "sent");
  assertContained();
});

test("a press sends only in the mode it showed: prepared in practice, now live → prepared again, nothing sent (review fix)", async () => {
  seed({ mode: "one_click" }, { enabled: true }); // practice: the button reads "Send to brokerage (practice)"
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  assert.equal(recordFor(thread.id).practice, true);
  // Practice is switched off before anyone presses the practice button.
  db.seed("os_relay_settings", db.rows("os_relay_settings").map((r) => ({ ...r, practice_mode: false })));
  const v = await relay.sendToBrokerage(String(recordFor(thread.id).id), thread.id, "amy@brokerstaffer.com", deps(LIVE), NOW);
  assert.equal(handed.length, 0, "the practice button never sends a real email");
  assert.equal(v.status, "ready");
  assert.equal(v.practice, false, "now offered as a real send");
  assert.match(String(v.notice), /now live — nothing was sent/);
  // A second, deliberate press sends.
  const again = await relay.sendToBrokerage(String(recordFor(thread.id).id), thread.id, "amy@brokerstaffer.com", deps(LIVE), NOW);
  assert.equal(again.status, "sent");
  assert.equal(again.notice, null);
  assert.equal(handed.length, 1);
  assertContained();
});

test("'Check again' on a held hand-off never sends in one-click mode — it prepares it (review fix)", async () => {
  seed({ mode: "one_click", practice_mode: false }, { enabled: true });
  db.seed("os_clients", db.rows("os_clients").map((r) => (r.id === C.jeff ? { ...r, contact2_email: null, contact3_email: null } : r)));
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  assert.equal(recordFor(thread.id).reason, "no_recipients", "Charleston's people have no address yet");
  db.seed("os_clients", db.rows("os_clients").map((r) => (r.id === C.jeff ? { ...r, contact2_email: "lance@jeffcook.test" } : r)));
  const v = await relay.sendToBrokerage(String(recordFor(thread.id).id), thread.id, "amy@brokerstaffer.com", deps(LIVE), NOW);
  assert.equal(v.status, "ready", "the button said Check again, not Send");
  assert.equal(handed.length, 0);

  // In practice too: Check again prepares (as the sweep would); it does not record a practice send nobody pressed.
  seed({ mode: "one_click" });
  db.seed("os_clients", db.rows("os_clients").map((r) => (r.id === C.jeff ? { ...r, contact2_email: null, contact3_email: null } : r)));
  const p = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, p.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  db.seed("os_clients", db.rows("os_clients").map((r) => (r.id === C.jeff ? { ...r, contact2_email: "lance@jeffcook.test" } : r)));
  const pv = await relay.sendToBrokerage(String(recordFor(p.thread.id).id), p.thread.id, "amy@brokerstaffer.com", deps(), NOW);
  assert.equal(pv.status, "ready");
  assert.equal(db.rows("os_brokerage_relay_agents").length, 0, "nothing claimed by a check");
  assertContained();
});

test("DNC is matched on the brokerage's WHOLE list, the DNC tool's way (review fix)", async () => {
  // A suffix on the lead's name, accents on the entry: the old last-word query looked for "Jr." / "Núñez".
  assert.deepEqual(await outcomeOf(() => add("client_dnc_entries", [{ client_id: P.jeff, kind: "agent", name: "Jordan Ellis", email: null }]), { name: "Jordan Ellis Jr." }), ["skipped", "dnc", "by name"]);
  assert.deepEqual(await outcomeOf(() => add("client_dnc_entries", [{ client_id: P.jeff, kind: "agent", name: "José Núñez", email: null }]), { name: "Jose Nunez", email: "jose@coastal.test" }), ["skipped", "dnc", "by name"]);
  // A company domain typed as a link: the old exact-string query never matched it.
  assert.deepEqual(await outcomeOf(() => add("client_dnc_entries", [{ client_id: P.jeff, kind: "company", name: "Coastal", domain: "https://www.Coastal.test/team" }])), ["skipped", "dnc", "by domain"]);
  // An AGENT entry's domain is not a block (the DNC tool blocks an agent by address): another agent there still goes.
  assert.deepEqual(await outcomeOf(() => add("client_dnc_entries", [{ client_id: P.jeff, kind: "agent", name: "Pat Other", email: "pat@coastal.test", domain: "coastal.test" }])), ["practice", null, null]);
  // The match is past the old 200-row cap, and past a server page limit smaller than ours.
  assert.deepEqual(
    await outcomeOf(() => {
      db.pageLimit = 7;
      add("client_dnc_entries", Array.from({ length: 260 }, (_, i) => ({ client_id: P.jeff, kind: "agent", name: `Someone${i} Ellis`, email: null })));
      add("client_dnc_entries", [{ client_id: P.jeff, kind: "agent", name: "Jordan Ellis", email: null }]);
    }),
    ["skipped", "dnc", "by name"],
  );
});

test("a DNC list that does not arrive in full holds — never 'assume fine' (review fix)", async () => {
  const out = await outcomeOf(() => {
    add("client_dnc_entries", Array.from({ length: 3 }, (_, i) => ({ client_id: P.jeff, kind: "agent", name: `X${i} Y`, email: `x${i}@y.test` })));
    db.pageLimit = 1;
    db.claimedTotals.set("client_dnc_entries", 999_999); // the server promises rows that never come
  });
  assert.deepEqual(out.slice(0, 2), ["held", "read_error"]);
  assert.match(String(out[2]), /client_dnc_entries: 3 of 999999 rows read/);
});

test("an old conversation labelled again is not handed off — the reply must be recent at the label (review fix)", async () => {
  assert.deepEqual(await outcomeOf(() => {}, { replyAt: at(-20 * 24 * 60) }), ["skipped", "stale_reply", `replied ${at(-20 * 24 * 60).slice(0, 10)}`]);
  assert.deepEqual(await outcomeOf(() => {}, { replyAt: at(-3 * 24 * 60) }), ["practice", null, null], "three days is not old");
});

test("EmailBison's own 'automatic reply' flag skips it, whatever the words say (review fix)", async () => {
  const out = await outcomeOf((t) => {
    db.seed("messages", db.rows("messages").map((m) => (m.thread_id === t.id && m.direction === "inbound" ? { ...m, raw_payload: { data: { reply: { id: 1, raw_message_id: "<a@b.test>", automated_reply: true } } } } : m)));
  }, { text: "Thanks for reaching out, sounds good." });
  assert.deepEqual(out, ["skipped", "auto_reply", null]);
});

test("a short reply's quote header (Outlook's From:/Sent:) is not passed on as the agent's words (review fix)", async () => {
  seed();
  const { thread } = conversation({
    portal: P.jeff,
    campaign: CHARLESTON,
    text: "Yes, interested.\n\nFrom: Nicole Collins <nicole.c@brokerstaffer.com>\nSent: Monday, October 5, 2026 10:00 AM\nTo: Jordan Ellis\nSubject: Quick question, Jordan\n\nHi Jordan, I came across your listings",
  });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  const rec = recordFor(thread.id);
  assert.ok(String(rec.text_body).startsWith("Yes, interested.\n\nOn "), String(rec.text_body));
  assert.doesNotMatch(String(rec.text_body), /nicole\.c@brokerstaffer\.com|^From:/m, "our sender inbox never appears in the brokerage's copy");
  assert.doesNotMatch(String(rec.html_body), /nicole\.c@brokerstaffer\.com/);
});

test("the sweep reads EVERY label in the window, works a burst through a slice a minute, and writes nothing when nothing is new (review fix)", async () => {
  seed();
  const convs = Array.from({ length: 120 }, (_, i) => conversation({ portal: P.jeff, campaign: CHARLESTON, email: `agent${i}@x.test`, name: `Agent${i} Person` }));
  for (const c of convs) label(L.interested, c.thread.id);
  db.pageLimit = 50; // a server page limit smaller than the window
  const first = await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(first.seen, 120, "every label, not a first page");
  assert.equal(first.claimed, 100);
  assert.match(first.errors.join(" "), /20 new label\(s\) left for the next sweep/);
  const second = await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 60_000), deps());
  assert.equal(second.claimed, 20);
  assert.equal(records().length, 120);
  const before = db.calls.length;
  const third = await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 2 * 60_000), deps());
  assert.equal(third.claimed, 0);
  assert.deepEqual(db.calls.slice(before).filter((c) => c.method !== "GET" && c.method !== "HEAD").map((c) => `${c.method} ${c.table}`), [], "nothing new: no writes at all");
  assertContained();
});

test("held hand-offs are re-checked least-recently-checked first — a pile that stays held cannot starve the rest (review fix)", async () => {
  seed();
  db.seed("os_clients", db.rows("os_clients").map((r) => (r.id === C.wag ? { ...r, contact_email: null } : r)));
  const convs = Array.from({ length: 30 }, (_, i) => conversation({ portal: P.wag, campaign: "Wagner Realty - Miami", email: `w${i}@x.test`, name: `Wag${i} Agent` }));
  for (const c of convs) label(L.interested, c.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.ok(convs.every((c) => recordFor(c.thread.id).reason === "no_recipients"));
  const r1 = await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 6 * 60_000), deps());
  const r2 = await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 12 * 60_000), deps());
  assert.equal(r1.rechecked, 25);
  assert.equal(r2.rechecked, 25);
  const checkedAfterFirst = convs.filter((c) => String(recordFor(c.thread.id).updated_at) > NOW.toISOString()).length;
  assert.equal(checkedAfterFirst, 30, "all thirty were looked at again, not the same twenty-five twice");
});

test("bounces: an out-of-office is not one; a spam report says so; each failed address is recorded once (review fix)", async () => {
  seed();
  const base = { workspace_id: WS, kind: "handoff", status: "sent", practice: false, sent_at: at(-60), brokerage_name: "Jeff Cook Real Estate", agent_name: "Jordan Ellis", os_client_id: null };
  add("os_brokerage_relays", [
    { ...base, dedupe_key: "handoff:t7", thread_id: "t7", provider_message_id: "pm-7", recipients: [{ name: "A", email: "a@jc.test" }, { name: "B", email: "b@jc.test" }] },
    { ...base, dedupe_key: "handoff:t8", thread_id: "t8", provider_message_id: "pm-8", recipients: [{ name: "C", email: "c@jc.test" }] },
    { ...base, dedupe_key: "handoff:t9", thread_id: "t9", provider_message_id: "pm-9", recipients: [{ name: "D", email: "d@jc.test" }] },
  ]);
  const bounces = [
    { ID: 1, Type: "HardBounce", MessageID: "pm-7", Email: "a@jc.test" },
    { ID: 2, Type: "HardBounce", MessageID: "pm-7", Email: "b@jc.test" },
    { ID: 3, Type: "SpamComplaint", MessageID: "pm-8", Email: "c@jc.test" },
    { ID: 4, Type: "AutoResponder", MessageID: "pm-9", Email: "d@jc.test", Description: "Out of office" },
    { ID: 5, Type: "Transient", MessageID: "pm-9", Email: "d@jc.test" },
  ];
  const r = await relay.sweepBrokerageRelay(NOW, { ...deps(), bounces: async () => ({ ok: true as const, bounces }) });
  assert.equal(r.bounced, 3);
  const byPm = (pm: string) => records().find((x) => x.provider_message_id === pm)!;
  assert.equal(byPm("pm-9").status, "sent", "an out-of-office means it arrived");
  assert.equal(byPm("pm-8").status, "bounced");
  assert.match(String(byPm("pm-7").error), /a@jc\.test.*; HardBounce — b@jc\.test/);
  const notes = db.rows("os_notifications");
  assert.equal(notes.length, 3);
  assert.ok(notes.some((n) => /reported as spam/.test(String(n.title))));
  // The next poll adds nothing.
  const again = await relay.sweepBrokerageRelay(NOW, { ...deps(), bounces: async () => ({ ok: true as const, bounces }) });
  assert.equal(again.bounced, 0);
  assertContained();
});

test("a campaign answer re-checks 50 at once and hands the rest to the sweep — none is left on the held list (review fix)", async () => {
  seed();
  const convs = Array.from({ length: 53 }, (_, i) => conversation({ portal: P.unknown, campaign: "Template Zillow Flex", campaignId: "900", email: `z${i}@x.test`, name: `Zed${i} Agent` }));
  for (const c of convs) label(L.interested, c.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(records().filter((x) => x.reason === "unknown_campaign").length, 53);
  const res = await relay.assignCampaign({ platform: "emailbison", campaignId: "900", campaignName: "Template Zillow Flex", osClientId: C.wag, ignore: false }, "amy@brokerstaffer.com", deps(), NOW);
  assert.equal(res.rechecked, 50);
  assert.equal(res.queued, 3);
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 60_000), deps());
  assert.equal(records().filter((x) => x.status === "held" && ["unknown_campaign", "evaluating"].includes(String(x.reason))).length, 0);
  assert.ok(records().every((x) => x.os_client_id === C.wag));
  assertContained();
});

test("later replies: found past a server page limit, and only conversations with something new are loaded (review fix)", async () => {
  seed({ forward_later_replies: true });
  const convs = ["a", "b", "c", "d"].map((x) => conversation({ portal: P.jeff, campaign: CHARLESTON, email: `${x}@x.test`, name: `${x.toUpperCase()}ndy Agent` }));
  for (const c of convs) label(L.interested, c.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  assert.equal(records().filter((r) => r.status === "practice").length, 4);
  // Three of the four write again; the fourth does not.
  for (const c of convs.slice(0, 3)) {
    const lead = db.rows("leads").find((l) => l.id === c.lead.id)!;
    add("messages", [{ thread_id: c.thread.id, direction: "inbound", sender: lead.email, sender_name: lead.full_name, subject: "Re: Quick question, Jordan", body_text: "Also free Thursday.", sent_at: at(5) }]);
  }
  db.pageLimit = 2; // four hand-offs, two to a page
  const before = db.calls.length;
  const r = await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 10 * 60_000), deps());
  assert.equal(r.followUps, 3, "every hand-off read, not the first page");
  const loaded = new Set(db.calls.slice(before).filter((c) => c.table === "threads" && c.method === "GET").map((c) => c.query.get("id")));
  assert.equal(loaded.has(`eq.${convs[3].thread.id}`), false, "the quiet conversation is never loaded");
  assert.equal(loaded.size, 3);
  assertContained();
});

test("the campaign → portal routes are read in full: a route past the first page still decides the brokerage (review fix)", async () => {
  seed();
  db.seed("os_campaign_portals", [
    ...Array.from({ length: 5 }, (_, i) => ({ platform: "emailbison", campaign_id: `00${i}`, os_client_id: C.jeff, mi_client_id: P.jeff })),
    { platform: "emailbison", campaign_id: "900", os_client_id: C.wag, mi_client_id: P.wag },
  ]);
  db.pageLimit = 2;
  const { thread } = conversation({ portal: P.unknown, campaign: "Template Zillow Flex", campaignId: "900" });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  const rec = recordFor(thread.id);
  assert.deepEqual([rec.status, rec.resolved_by, rec.os_client_id], ["practice", "campaign_portal", C.wag]);
  assertContained();
});

test("a safety list that cannot be read stops the sweep before anything is decided — never read as empty (21 Oct review)", async () => {
  for (const table of ["os_portal_blocks", "os_relay_campaigns", "os_campaign_portals", "os_clients"]) {
    seed({ practice_mode: false }, { enabled: true });
    const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
    label(L.interested, thread.id);
    db.missingTables.add(table);
    const r = await relay.sweepBrokerageRelay(NOW, deps(LIVE));
    db.missingTables.clear();
    assert.ok(r.errors.some((e) => e.includes(table)), `${table}: the failure is reported`);
    assert.equal(r.claimed, 0, `${table}: nothing claimed, so the next sweep decides it`);
    assert.equal(handed.length, 0, `${table}: nothing sent`);
    const again = await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 60_000), deps(LIVE));
    assert.equal(again.claimed, 1, `${table}: decided once the read works`);
  }
  assertContained();
});

test("a later reply whose hand-off cannot be read right now is held and tried again — not skipped as 'gone' (review fix)", async () => {
  seed({ forward_later_replies: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  const parentId = String(recordFor(thread.id).id);
  add("messages", [{ thread_id: thread.id, direction: "inbound", sender: "jordan@coastal.test", sender_name: "Jordan Ellis", subject: "Re: Quick question, Jordan", body_text: "Also free Thursday.", sent_at: at(5) }]);
  db.failWhen = (c) => c.table === "os_brokerage_relays" && c.method === "GET" && c.query.get("id") === `eq.${parentId}`;
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 10 * 60_000), deps());
  const f = () => records().find((x) => x.kind === "follow_up")!;
  assert.deepEqual([f().status, f().reason], ["held", "read_error"]);
  db.failWhen = null;
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 16 * 60_000), deps());
  assert.equal(f().status, "practice", "checked again once the read works");
  assertContained();
});

test("a brokerage's switch saves with 0035 run and 0036 not yet; asking for the pipeline entry then says to run 0036 (review fix)", async () => {
  seed();
  db.seed("os_clients", db.rows("os_clients").map(({ pipeline_entry: _drop, ...r }) => r));
  // Without 0036 the column does not exist: PostgREST refuses a write that names it.
  db.failWhen = (c) => c.table === "os_clients" && c.method === "PATCH" && JSON.stringify(db.calls[db.calls.length - 1].body ?? {}).includes("pipeline_entry");
  const b = await relay.saveBrokerageSettings(C.jeff, { enabled: true }, { ws: WS });
  assert.equal(b.relay.enabled, true);
  assert.equal(b.pipelineEntry, "introduction");
  await assert.rejects(relay.saveBrokerageSettings(C.jeff, { pipelineEntry: "interested" }, { ws: WS }));
  assertContained();
});

/* ---------------------------------------------------------- 22 Oct audit --- */

test("the reply's stored payload can't be read: held (it would go without threading or the provider's auto-reply check)", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync("src/lib/tools/master-inbox/relay/relay.ts", "utf8");
  const at = src.indexOf('select("raw_payload")');
  assert.match(src.slice(at, at + 400), /if \(error\) return stop\("held", "read_error"/);
  assert.match(src.slice(at, at + 700), /catch \(e\) \{\n    return stop\("held", "read_error"/);
});

test("no portal found for the brokerage: held — its DNC and agent lists could not be checked", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync("src/lib/tools/master-inbox/relay/relay.ts", "utf8");
  const held = src.indexOf('if (!portals.length) return stop("held", "no_portal", agent);');
  assert.ok(held > 0 && held < src.indexOf("const dnc = await loadDnc(ctx.mi, portals);"), "before any list is read");
  assert.match(src, /const RECHECK_REASONS = \[[^\]]*"no_portal"/, "looked at again on the next sweep");
  assert.match(fs.readFileSync("src/lib/tools/master-inbox/relay/wording.ts", "utf8"), /no_portal: "No client portal is linked/);
});

test("a raw_payload read error in the database holds the hand-off (fake database)", async () => {
  seed();
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  // Break only the payload read.
  const real = db.fetch;
  const broken = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).includes("/messages?") && String(url).includes("raw_payload")) return new Response(JSON.stringify({ message: "statement timeout", code: "57014" }), { status: 500, headers: { "content-type": "application/json" } });
    return real(url as never, init);
  }) as typeof fetch;
  const prev = globalThis.fetch;
  globalThis.fetch = broken;
  try {
    await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  } finally {
    globalThis.fetch = prev;
  }
  assert.equal(handed.length, 0, "nothing went");
  const r = recordFor(thread.id);
  assert.deepEqual([r.status, r.reason], ["held", "read_error"]);
  assert.match(String(r.detail), /stored payload/);
});

/* ============================================ the test address, set on the page (23 Oct) */

test("test address: saved within the limits, the switches and their version untouched; one test email per address; checked again at send", async () => {
  seed({ mode: "one_click" });
  db.seed("os_users", [
    { email: "eddy@brokerstaffer.com", is_active: true },
    { email: "teammate@gmail.com", is_active: true },
  ]);
  const before = db.rows("os_relay_settings")[0];
  // A brokerage contact is refused, whatever else is on the list.
  await assert.rejects(relay.saveTestRecipients("admin@outreachify.io, angela@jeffcook.test", "admin@outreachify.io", { ws: WS }), /angela@jeffcook\.test is on a brokerage's contact list/);
  await assert.rejects(relay.saveTestRecipients("someone@gmail.com", "admin@outreachify.io", { ws: WS }), /not one of ours/);
  assert.deepEqual(await relay.saveTestRecipients("Eddy@BrokerStaffer.com, teammate@gmail.com", "admin@outreachify.io", { ws: WS }), ["eddy@brokerstaffer.com", "teammate@gmail.com"]);
  const after = db.rows("os_relay_settings")[0];
  assert.deepEqual(after.test_recipients, ["eddy@brokerstaffer.com", "teammate@gmail.com"]);
  for (const k of ["enabled", "practice_mode", "mode", "hourly_cap", "enabled_since", "updated_at", "updated_by"]) assert.deepEqual(after[k], before[k], `${k} untouched`);
  assert.deepEqual((await relay.relayOverview({ ws: WS, env: {} }, NOW)).tests, { recipients: ["eddy@brokerstaffer.com", "teammate@gmail.com"], ready: true });

  // A copy of a prepared hand-off: one email to each saved address, each to that address alone.
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, deps());
  const sentTo: Array<Record<string, unknown>> = [];
  const testFetch = (async (_u: string, init: RequestInit) => {
    sentTo.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ ErrorCode: 0, MessageID: `pm-${sentTo.length}` }), { status: 200 });
  }) as unknown as typeof fetch;
  const TOKEN = { POSTMARK_SERVER_TOKEN: "pm-test" };
  const r = await relay.sendRelayTest(String(recordFor(thread.id).id), "admin@outreachify.io", { ws: WS, env: TOKEN, testFetch });
  assert.equal(r.to, "eddy@brokerstaffer.com, teammate@gmail.com");
  assert.deepEqual(sentTo.map((m) => [m.To, m.ReplyTo]), [["eddy@brokerstaffer.com", "eddy@brokerstaffer.com"], ["teammate@gmail.com", "teammate@gmail.com"]]);
  assert.ok(sentTo.every((m) => String(m.Subject).startsWith("[TEST] ") && /In live use this goes to: Lance Overstreet <lance@jeffcook\.test>/.test(String(m.TextBody))), "the brokerage is named, never addressed");
  assert.equal(handed.length, 0, "the relay's own transport never used");

  // Someone leaves Team access: at the next send they are skipped; with nobody left, nothing goes.
  db.seed("os_users", [{ email: "eddy@brokerstaffer.com", is_active: true }, { email: "teammate@gmail.com", is_active: false }]);
  sentTo.length = 0;
  assert.equal((await relay.sendRelayTest(null, "admin@outreachify.io", { ws: WS, env: TOKEN, testFetch })).to, "eddy@brokerstaffer.com", "our own domain still counts");
  assert.deepEqual(sentTo.map((m) => m.To), ["eddy@brokerstaffer.com"]);
  db.rows("os_relay_settings")[0].test_recipients = ["teammate@gmail.com"];
  sentTo.length = 0;
  await assert.rejects(relay.sendRelayTest(null, "admin@outreachify.io", { ws: WS, env: TOKEN, testFetch }), /None of the test addresses can be used now/);
  assert.equal(sentTo.length, 0);
  assertContained();
});

test("test address with nothing saved: admin@outreachify.io, as before", async () => {
  seed();
  assert.deepEqual((await relay.relayOverview({ ws: WS, env: {} }, NOW)).tests, { recipients: ["admin@outreachify.io"], ready: true });
  db.rows("os_relay_settings")[0].test_recipients = [];
  assert.deepEqual((await relay.relayOverview({ ws: WS, env: {} }, NOW)).tests.recipients, ["admin@outreachify.io"]);
});

/* ============================================================ the new model: into the client's Pipeline too (4 Nov, Eddy) */

const onNewModel = () => { (db.rows("os_clients").find((c) => c.id === C.jeff) as Row).pipeline_entry = "interested"; };
const entries = () => db.rows("client_pipeline_entries");
const fubCalls: Array<[string, string]> = [];
const liveDeps = (extra: Partial<Parameters<typeof relay.sweepBrokerageRelay>[1]> = {}) => ({ ...deps(LIVE), pushFub: async (p: string, e: string) => { fubCalls.push([p, e]); }, ...extra });
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);

test("a client with an Interested column (pay per lead): the hand-off's agent shows there; hidden or none, under Introduction", async () => {
  for (const [column, expected] of [
    [{ hidden: false }, "custom_interested"],
    [{ hidden: true }, undefined],
    [null, undefined],
  ] as Array<[Row | null, string | undefined]>) {
    seed({ practice_mode: false }, { enabled: true });
    onNewModel();
    if (column) add("client_pipeline_stages", [{ client_id: P.jeff, key: "custom_interested", label: "Interested", kind: "custom", sort_order: 0, ...column }]);
    add("client_pipeline_stages", [{ client_id: P.wag, key: "custom_interested", label: "Interested", kind: "custom", sort_order: 0, hidden: false }]);
    const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
    label(L.interested, thread.id);
    const r = await relay.sweepBrokerageRelay(NOW, liveDeps());
    assert.deepEqual(r.outcomes, { sent: 1 }, JSON.stringify(r));
    assert.equal(entries().length, 1);
    assert.equal(entries()[0].custom_stage_key, expected, JSON.stringify(column));
    assert.equal(entries()[0].stage, "introduction");
  }
});

test("the Interested column can't be read: the email has gone, the entry waits for the next sweep, and then lands right", async () => {
  seed({ practice_mode: false }, { enabled: true });
  onNewModel();
  add("client_pipeline_stages", [{ client_id: P.jeff, key: "custom_interested", label: "Interested", kind: "custom", sort_order: 0, hidden: false }]);
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  db.failWhen = (c) => c.table === "client_pipeline_stages" && c.method === "GET";
  const r = await relay.sweepBrokerageRelay(NOW, liveDeps());
  db.failWhen = null;
  assert.deepEqual(r.outcomes, { sent: 1 }, JSON.stringify(r));
  assert.equal(handed.length, 1);
  assert.equal(entries().length, 0);
  await relay.sweepBrokerageRelay(later(1), liveDeps());
  assert.equal(handed.length, 1, "never a second email");
  assert.equal(entries().length, 1);
  assert.equal(entries()[0].custom_stage_key, "custom_interested");
});

test("new model, live: the email goes, and the agent is in the client's Pipeline once, with the fields the label's trigger writes — no label applied, no announcement", async () => {
  seed({ practice_mode: false }, { enabled: true });
  onNewModel();
  fubCalls.length = 0;
  const { thread, lead } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  (lead as Row).custom_fields = { preferred_email: "chosen@coastal.test", phone: "555-000-1111", preferred_phone: "555-222-3333", companyName: "Coastal Realty", company: "Old Name", "Agent Profile": "https://profile.test/jordan", website: "https://ignored.test" };
  label(L.interested, thread.id);
  const labelsBefore = db.rows("label_assignments").length;
  const r = await relay.sweepBrokerageRelay(NOW, liveDeps());
  assert.deepEqual(r.outcomes, { sent: 1 }, JSON.stringify(r));
  assert.equal(handed.length, 1);
  assert.equal(entries().length, 1);
  const e = entries()[0];
  assert.deepEqual(
    [e.client_id, e.thread_id, e.lead_id, e.stage, e.lead_name, e.lead_email, e.lead_phone, e.current_brokerage, e.agent_profile_url],
    [P.jeff, thread.id, lead.id, "introduction", "Jordan Ellis", "chosen@coastal.test", "555-222-3333", "Coastal Realty", "https://profile.test/jordan"],
  );
  assert.equal(e.introduced_at, NOW.toISOString());
  assert.equal(db.rows("label_assignments").length, labelsBefore, "no label: the Introduction label would announce it, and wipe Interested");
  assert.deepEqual(fubCalls, [[P.jeff, e.id]], "Follow Up Boss hears once, for the new entry");
  const rec = recordFor(thread.id);
  assert.deepEqual([rec.status, rec.detail, rec.pipeline_action], ["sent", null, "enter_at_interested"]);
  const miWrites = db.calls.filter((c) => !["GET", "HEAD"].includes(c.method) && !c.table.startsWith("os_")).map((c) => `${c.method} ${c.table}`);
  assert.deepEqual(miWrites, ["POST client_pipeline_entries"], "that one row is all that's written outside the OS's own tables");
  // The next minutes: nothing more.
  await relay.sweepBrokerageRelay(later(1), liveDeps());
  assert.equal(handed.length, 1);
  assert.equal(entries().length, 1);
  assert.equal(fubCalls.length, 1);
  assert.deepEqual(db.blocked, [], "nothing reached any other service");
});

test("Introduction model: a live hand-off that went labels the conversation Introduction, once, and the relay itself writes nothing else", async () => {
  seed({ practice_mode: false }, { enabled: true });
  fubCalls.length = 0; introduced.length = 0; alertDone = true; introduceFails = null;
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, liveDeps());
  assert.equal(handed.length, 1);
  assert.deepEqual(introduced, [thread.id], "labelled Introduction (the label's own trigger makes the Pipeline entry and the alerts)");
  assert.equal(entries().length, 0, "no entry written by the hand-off itself: that's the label's trigger, so it can't be made twice");
  assert.equal(fubCalls.length, 0, "Follow Up Boss hears through the label's own announcement, not from here");
  assert.equal(recordFor(thread.id).detail, null);
  assert.equal(recordFor(thread.id).pipeline_action, "label_introduction");
  await relay.sweepBrokerageRelay(later(1), liveDeps());
  await relay.sweepBrokerageRelay(later(2), liveDeps());
  assert.equal(handed.length, 1, "never a second email");
  assert.deepEqual(introduced, [thread.id], "never labelled twice");
});

test("Introduction model: the label waits for the Interested Slack alert, at most 10 minutes", async () => {
  seed({ practice_mode: false }, { enabled: true });
  introduced.length = 0; introduceFails = null; alertDone = false;
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, liveDeps());
  assert.equal(handed.length, 1);
  assert.deepEqual(introduced, [], "the alert hasn't had its turn: Introduction would replace Interested and stop it");
  assert.equal(recordFor(thread.id).detail, relay.INTRO_PENDING);
  alertDone = true;
  await relay.sweepBrokerageRelay(later(1), liveDeps());
  assert.deepEqual(introduced, [thread.id], "labelled at the next sweep once the alert went");
  assert.equal(recordFor(thread.id).detail, null);
  // The alert never comes (switched off, or stuck): labelled anyway after 10 minutes.
  seed({ practice_mode: false }, { enabled: true });
  introduced.length = 0; alertDone = false;
  const two = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, two.thread.id);
  const sentAt = new Date();
  await relay.sweepBrokerageRelay(NOW, liveDeps());
  assert.deepEqual(introduced, []);
  // Measured from when it was sent, on the sweep's clock.
  recordFor(two.thread.id).sent_at = NOW.toISOString();
  void sentAt;
  await relay.sweepBrokerageRelay(later(9), liveDeps());
  assert.deepEqual(introduced, [], "9 minutes: still waiting");
  await relay.sweepBrokerageRelay(later(11), liveDeps());
  assert.deepEqual(introduced, [two.thread.id], "11 minutes: labelled without it");
  alertDone = true;
});

test("Introduction model: a conversation a person relabelled after the email went is left alone, and one already introduced isn't announced again", async () => {
  for (const [which, want] of [["notInterested", "relabelled Not Interested"], ["introduction", null]] as Array<["notInterested" | "introduction", string | null]>) {
    seed({ practice_mode: false }, { enabled: true });
    const relabel = L[which];
    handed.length = 0;
    introduced.length = 0; introduceFails = null; alertDone = false;
    const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
    label(L.interested, thread.id);
    await relay.sweepBrokerageRelay(NOW, liveDeps());
    assert.equal(handed.length, 1);
    // A person, before the label went on.
    db.seed("label_assignments", [...db.rows("label_assignments").filter((r) => r.target_id !== thread.id), { workspace_id: WS, label_id: relabel, target_type: "thread", target_id: thread.id, assigned_at: new Date().toISOString() }]);
    alertDone = true;
    await relay.sweepBrokerageRelay(later(1), liveDeps());
    assert.deepEqual(introduced, [], "never labelled over a person's choice, never announced twice");
    const d = recordFor(thread.id).detail;
    if (want) assert.match(String(d), new RegExp(want)); else assert.equal(d, null);
    await relay.sweepBrokerageRelay(later(2), liveDeps());
    assert.deepEqual(introduced, [], "and not tried again");
  }
});

test("Introduction model: the label fails — the bell rings once, it's tried every minute, then done; never a second email", async () => {
  seed({ practice_mode: false }, { enabled: true });
  introduced.length = 0; alertDone = true; introduceFails = "labels: the database is down";
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, liveDeps());
  await relay.sweepBrokerageRelay(later(1), liveDeps());
  assert.equal(handed.length, 1);
  assert.deepEqual(introduced, []);
  assert.equal(recordFor(thread.id).detail, relay.INTRO_PENDING);
  const bells = db.rows("os_notifications").filter((n) => String(n.ref).startsWith("relay_introduction:"));
  assert.equal(bells.length, 1, "one bell, not one a minute");
  assert.match(String(bells[0].title), /isn't labelled Introduction yet/);
  introduceFails = null;
  await relay.sweepBrokerageRelay(later(2), liveDeps());
  assert.deepEqual(introduced, [thread.id]);
  assert.equal(recordFor(thread.id).detail, null);
  assert.equal(handed.length, 1);
});

test("Introduction model: nothing really sent, nothing labelled (practice, Postmark refusing)", async () => {
  seed({}, { enabled: true });
  introduced.length = 0; introduceFails = null; alertDone = true;
  const a = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, a.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  assert.equal(recordFor(a.thread.id).practice, true);
  assert.deepEqual(introduced, [], "practice: nothing labelled");
});

test("new model, but nothing really sent: no Pipeline entry — practice, the fence, or Postmark refusing", async () => {
  // Practice.
  seed({}, { enabled: true });
  onNewModel();
  let c = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, c.thread.id);
  await relay.sweepBrokerageRelay(NOW, liveDeps());
  assert.equal(handed.length, 0);
  assert.equal(entries().length, 0);
  // The fence: this client's domain isn't allowed yet.
  seed({ practice_mode: false }, { enabled: true });
  onNewModel();
  c = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, c.thread.id);
  await relay.sweepBrokerageRelay(NOW, { ...liveDeps(), env: { ...LIVE, OS_BROKERAGE_RELAY_LIVE_ONLY: "brokerstaffer.com" } });
  assert.equal(handed.length, 0);
  assert.equal(recordFor(c.thread.id).practice, true);
  assert.equal(entries().length, 0);
  // Postmark refuses.
  seed({ practice_mode: false }, { enabled: true });
  onNewModel();
  c = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, c.thread.id);
  answer = { ok: false, definite: true, partial: false, error: "422 refused" } as unknown as SendResult;
  await relay.sweepBrokerageRelay(NOW, liveDeps());
  answer = { ok: true, messageId: "pm-1", submittedAt: null };
  assert.equal(recordFor(c.thread.id).status, "failed");
  assert.equal(entries().length, 0);
});

test("the entry can't be written: the email stands and is never sent twice, the team's bell rings once, and the next sweep finishes it", async () => {
  seed({ practice_mode: false }, { enabled: true });
  onNewModel();
  fubCalls.length = 0;
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  // The hand-off's own check reads the table too: only the write fails.
  const realFetch = globalThis.fetch;
  let broken = true;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (broken && String(input).includes("client_pipeline_entries") && init?.method === "POST") return new Response(JSON.stringify({ message: "boom", code: "XX000" }), { status: 500, headers: { "Content-Type": "application/json" } });
    return realFetch(input, init);
  }) as typeof fetch;
  try {
    const r = await relay.sweepBrokerageRelay(NOW, liveDeps());
    assert.deepEqual(r.outcomes, { sent: 1 }, "the email went: still sent");
    assert.equal(handed.length, 1);
    assert.equal(entries().length, 0);
    assert.equal(recordFor(thread.id).detail, relay.PIPELINE_PENDING);
    assert.equal(db.rows("os_notifications").filter((n) => n.kind === "relay_pipeline").length, 1);
    // Still failing a minute on: one bell, no second email.
    await relay.sweepBrokerageRelay(later(1), liveDeps());
    assert.equal(db.rows("os_notifications").filter((n) => n.kind === "relay_pipeline").length, 1);
    assert.equal(handed.length, 1);
    // Fixed: finished by the sweep.
    broken = false;
    await relay.sweepBrokerageRelay(later(2), liveDeps());
    assert.equal(entries().length, 1);
    assert.equal(recordFor(thread.id).detail, null);
    assert.equal(handed.length, 1, "never a second email");
    assert.equal(fubCalls.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("an entry the client has since removed is never put back; one already there isn't doubled or pushed again; Follow Up Boss failing changes nothing", async () => {
  seed({ practice_mode: false }, { enabled: true });
  onNewModel();
  fubCalls.length = 0;
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const r = await relay.sweepBrokerageRelay(NOW, liveDeps({ pushFub: async () => { throw new Error("FUB down"); } }));
  assert.deepEqual(r.outcomes, { sent: 1 });
  assert.equal(recordFor(thread.id).detail, null, "Follow Up Boss's trouble isn't the Pipeline's");
  assert.equal(entries().length, 1);
  db.seed("client_pipeline_entries", []);
  await relay.sweepBrokerageRelay(later(1), liveDeps());
  assert.equal(entries().length, 0, "removed by the client: stays removed");
  // A sweep finishing a marked hand-off whose entry already exists (the run died after writing it).
  const rec = recordFor(thread.id) as Row;
  rec.detail = relay.PIPELINE_PENDING;
  add("client_pipeline_entries", [{ client_id: P.jeff, thread_id: thread.id, lead_email: "jordan@coastal.test", stage: "introduction" }]);
  fubCalls.length = 0;
  await relay.sweepBrokerageRelay(later(2), liveDeps());
  assert.equal(entries().length, 1);
  assert.equal(rec.detail, null);
  assert.equal(fubCalls.length, 0, "not a new entry: not pushed again");
});

test("the agent's next conversation with this client: already in their Pipeline, so no second email and no second entry", async () => {
  seed({ practice_mode: false }, { enabled: true });
  onNewModel();
  const first = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, first.thread.id);
  await relay.sweepBrokerageRelay(NOW, liveDeps());
  const second = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, second.thread.id);
  await relay.sweepBrokerageRelay(later(1), liveDeps());
  assert.equal(handed.length, 1);
  assert.equal(entries().length, 1);
  assert.deepEqual([recordFor(second.thread.id).status, recordFor(second.thread.id).reason], ["skipped", "already_introduced"]);
});

test("a later reply on a sent hand-off still goes to the brokerage: its own Pipeline entry doesn't stop it, and adds no second one", async () => {
  seed({ practice_mode: false, forward_later_replies: true }, { enabled: true });
  onNewModel();
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, liveDeps());
  assert.equal(handed.length, 1);
  add("messages", [{ thread_id: thread.id, direction: "inbound", sender: "jordan@coastal.test", sender_name: "Jordan Ellis", subject: "Re: Quick question, Jordan", body_text: "Also, Thursday works for me.", sent_at: at(5) }]);
  await relay.sweepBrokerageRelay(later(10), liveDeps());
  assert.equal(handed.length, 2, "the later reply was forwarded");
  assert.equal(entries().length, 1);
});

test("replies prepared in practice, once this client goes live (John Kaye and Ram Ethirajan): the first press prepares it for real and sends nothing, the second sends it and adds it to the Pipeline, a third does nothing", async () => {
  seed({ practice_mode: false, mode: "one_click" }, {});
  onNewModel();
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, liveDeps());
  const rec = recordFor(thread.id);
  assert.deepEqual([rec.status, rec.practice, handed.length, entries().length], ["ready", true, 0, 0], "practice: prepared, nothing out");
  // The client goes live (switched on and set to Live, since 18 Nov), in automatic mode.
  (db.rows("os_clients").find((c) => c.id === C.jeff) as Row).relay_settings = { enabled: true, mode: "automatic", recipients: "intro_contacts", live: true };
  // The sweep alone never sends what was prepared in practice.
  await relay.sweepBrokerageRelay(later(1), liveDeps());
  assert.equal(handed.length, 0);
  assert.deepEqual([recordFor(thread.id).status, recordFor(thread.id).practice], ["ready", true]);
  const one = await relay.sendToBrokerage(String(rec.id), thread.id, "amy@brokerstaffer.com", liveDeps(), later(2));
  assert.match(String(one.notice), /nothing was sent. Press Send to brokerage again/);
  assert.equal(handed.length, 0);
  assert.equal(entries().length, 0);
  const two = await relay.sendToBrokerage(String(rec.id), thread.id, "amy@brokerstaffer.com", liveDeps(), later(3));
  assert.equal(two.status, "sent");
  assert.equal(handed.length, 1);
  assert.equal(entries().length, 1);
  await assert.rejects(relay.sendToBrokerage(String(rec.id), thread.id, "amy@brokerstaffer.com", liveDeps(), later(4)), /already sent/);
  assert.equal(handed.length, 1);
  assert.equal(entries().length, 1);
});

test("a bounce doesn't strand it, and after a week the sweep stops trying: the bell has said", async () => {
  seed({ practice_mode: false }, { enabled: true });
  onNewModel();
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, liveDeps());
  const rec = recordFor(thread.id) as Row;
  db.seed("client_pipeline_entries", []);
  rec.detail = relay.PIPELINE_PENDING;
  rec.status = "bounced";
  rec.sent_at = NOW.toISOString();
  await relay.sweepBrokerageRelay(later(1), liveDeps());
  assert.equal(entries().length, 1, "bounced, still finished");
  assert.equal(rec.detail, null);
  db.seed("client_pipeline_entries", []);
  rec.detail = relay.PIPELINE_PENDING;
  rec.sent_at = new Date(NOW.getTime() - 8 * 24 * 60 * 60 * 1000).toISOString();
  await relay.sweepBrokerageRelay(later(2), liveDeps());
  assert.equal(entries().length, 0, "too old: left alone");
});

test("Follow Up Boss hears before the mark is cleared: a failure clearing it never loses the push, or repeats it", async () => {
  seed({ practice_mode: false }, { enabled: true });
  onNewModel();
  fubCalls.length = 0;
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const realFetch = globalThis.fetch;
  let breakClear = true;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (breakClear && String(input).includes("os_brokerage_relays") && init?.method === "PATCH" && Object.keys(JSON.parse(String(init.body))).sort().join() === "detail,updated_at") return new Response(JSON.stringify({ message: "boom", code: "XX000" }), { status: 500, headers: { "Content-Type": "application/json" } });
    return realFetch(input, init);
  }) as typeof fetch;
  try {
    await relay.sweepBrokerageRelay(NOW, liveDeps());
    assert.equal(fubCalls.length, 1);
    assert.equal(recordFor(thread.id).detail, relay.PIPELINE_PENDING);
    breakClear = false;
    await relay.sweepBrokerageRelay(later(1), liveDeps());
    assert.equal(recordFor(thread.id).detail, null);
    assert.equal(fubCalls.length, 1, "not pushed twice");
    assert.equal(entries().length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("Introduce is off only with both: the new model AND the client's own switch on — a setting alone never leaves a lead reaching nobody", async () => {
  const { directHandoffReason } = await import("./settings.ts");
  assert.match(String(directHandoffReason({ pipeline_entry: "interested", relay_settings: { enabled: true } }, "Homebase")), /^Homebase gets interested replies directly by email/);
  assert.equal(directHandoffReason({ pipeline_entry: "interested", relay_settings: { enabled: false } }, "X"), null);
  assert.equal(directHandoffReason({ pipeline_entry: "interested", relay_settings: {} }, "X"), null);
  assert.equal(directHandoffReason({ pipeline_entry: "introduction", relay_settings: { enabled: true } }, "X"), null);
  assert.equal(directHandoffReason({}, "X"), null);
});


/* ============================================================ lead and spend caps (5 Nov) */

const over = { cap: 2, used: 3, window: { start: "2026-10-28", end: "2026-11-25" } };
function capStub(o: { overCap?: () => Promise<typeof over | null>; hold?: () => Promise<void>; room?: string | null } = {}) {
  const log: string[] = [];
  return {
    log,
    hook: {
      overCap: o.overCap ?? (async () => over),
      hold: async (p: { threadId: string }) => { log.push(`hold ${p.threadId}`); await o.hold?.(); },
      roomFor: async () => o.room ?? null,
      backToInterested: async (p: { threadId: string }) => {
        log.push(`interested ${p.threadId}`);
        label(L.interested, p.threadId);
      },
      markReleased: async (p: { threadId: string; who: string }) => { log.push(`released ${p.threadId} by ${p.who}`); },
    },
  };
}

test("over the cap: held, nothing sent, the agent's once-only slot not taken", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const caps = capStub();
  const r = await relay.sweepBrokerageRelay(NOW, { ws: WS, introduce: fakeIntroduce, alertSettled: async () => alertDone, transport, env: LIVE, caps: caps.hook });
  assert.deepEqual(r.outcomes, { held: 1 }, JSON.stringify(r));
  assert.equal(handed.length, 0);
  const rec = recordFor(thread.id);
  assert.equal(rec.status, "held");
  assert.equal(rec.reason, "over_cap");
  assert.equal(rec.detail, "cap of 2 this window");
  assert.deepEqual(caps.log, [`hold ${thread.id}`]);
  assert.deepEqual(db.rows("os_brokerage_relay_agents"), []);
});

test("over the cap in one-click mode: held, not offered as a button to send", async () => {
  seed({ mode: "one_click", practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: capStub().hook });
  assert.equal(recordFor(thread.id).status, "held");
  assert.equal(recordFor(thread.id).reason, "over_cap");
});

test("under the cap: goes exactly as without one", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const caps = capStub({ overCap: async () => null });
  const r = await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: caps.hook });
  assert.deepEqual(r.outcomes, { sent: 1 });
  assert.equal(handed.length, 1);
  assert.deepEqual(caps.log, []);
});

test("caps on, holding off: pause and resume only, so the hand-off doesn't read them either", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const r = await relay.sweepBrokerageRelay(NOW, deps({ ...LIVE, OS_LEAD_CAPS: "1" }));
  assert.deepEqual(r.outcomes, { sent: 1 });
  // The pay-per-lead list is read (30 Nov: who the hand-off can go live for) — the caps' own settings are not.
  assert.equal(db.calls.some((c) => c.table.startsWith("os_cap") || (c.table === "os_usage_billing_settings" && c.query.get("select") !== "os_client_id")), false);
});

test("caps off (no switch): nothing about them is read, and the hand-off is as ever", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const r = await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  assert.deepEqual(r.outcomes, { sent: 1 });
  // The pay-per-lead list is read (30 Nov: who the hand-off can go live for) — the caps' own settings are not.
  assert.equal(db.calls.some((c) => c.table.startsWith("os_cap") || (c.table === "os_usage_billing_settings" && c.query.get("select") !== "os_client_id")), false);
});

test("a cap that can't be read: held and checked again, never sent", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, { ws: WS, introduce: fakeIntroduce, alertSettled: async () => alertDone, transport, env: LIVE, caps: capStub({ overCap: async () => { throw new Error("Client Health is down"); } }).hook });
  assert.equal(handed.length, 0);
  assert.equal(recordFor(thread.id).status, "held");
  assert.equal(recordFor(thread.id).reason, "read_error");
  assert.match(String(recordFor(thread.id).detail), /cap: Client Health is down/);
});

test("a hold that can't be finished: the record is what holds it, so it is never sent and the run finishes the rest", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  await relay.sweepBrokerageRelay(NOW, { ws: WS, introduce: fakeIntroduce, alertSettled: async () => alertDone, transport, env: LIVE, caps: capStub({ hold: async () => { throw new Error("no table"); } }).hook });
  assert.equal(handed.length, 0);
  assert.deepEqual([recordFor(thread.id).status, recordFor(thread.id).reason], ["held", "over_cap"]);
});

test("nothing goes on to hold unless it won the record: a reply already on its way is never also put in Keep Warm", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const caps = capStub();
  // Another process takes the record for sending between this one's read and its write.
  db.failWhen = ({ method, table }) => {
    if (method === "PATCH" && table === "os_brokerage_relays") recordFor(thread.id).status = "sending";
    return false;
  };
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: caps.hook });
  db.failWhen = null;
  assert.deepEqual(caps.log, [], "no hold, no label, no bell");
  assert.equal(recordFor(thread.id).status, "sending");
});

test("a race the other way: a process past the cap check reaches the send lock after another held it. The lock refuses, nothing goes", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  // The last read before the lock is the switches; by then another process has held this reply over the cap.
  db.failWhen = ({ method, table, query }) => {
    if (method === "GET" && table === "os_clients" && query.get("select") === "relay_settings") recordFor(thread.id).reason = "over_cap";
    return false;
  };
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: capStub({ overCap: async () => null }).hook });
  db.failWhen = null;
  assert.equal(handed.length, 0);
  assert.deepEqual([recordFor(thread.id).status, recordFor(thread.id).reason], ["held", "over_cap"]);
});

test("over the cap with something else wrong: held all the same. Billing counts it whatever becomes of the hand-off, and every check runs again if it is sent", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON, text: "Please remove me from your list" });
  label(L.interested, thread.id);
  const caps = capStub();
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: caps.hook });
  assert.equal(recordFor(thread.id).reason, "over_cap");
  assert.deepEqual(caps.log, [`hold ${thread.id}`]);
});

test("a stop label comes before the cap: a decline isn't a lead, so it is skipped, not held", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  label(L.notInterested, thread.id);
  const caps = capStub();
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: caps.hook });
  assert.deepEqual([recordFor(thread.id).status, recordFor(thread.id).reason], ["skipped", "stop_label"]);
  assert.deepEqual(caps.log, []);
});

test("the cap is asked about a Meetings Booked reply too: what it answers goes by whether billing would charge it", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.meetings, thread.id);
  const caps = capStub();
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: caps.hook });
  assert.deepEqual([recordFor(thread.id).status, recordFor(thread.id).reason], ["held", "over_cap"]);
  assert.equal(handed.length, 0);
});

test("the press tells the cap it is the press; a later re-check doesn't", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const asked: boolean[] = [];
  let over = true;
  const caps = capStub({ overCap: async () => (over ? { cap: 2, used: 3, window: { start: "2026-10-28", end: "2026-11-25" } } : null) });
  const hook = { ...caps.hook, overCap: async (p: { pressed: boolean }) => { asked.push(p.pressed); return caps.hook.overCap(); } };
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: hook as never });
  over = false;
  await relay.sendToBrokerage(String(recordFor(thread.id).id), thread.id, "amy@brokerstaffer.com", { ...deps(LIVE), caps: hook as never }, NOW);
  assert.deepEqual(asked, [false, true]);
  assert.equal(handed.length, 1);
});

test("held over the cap: later sweeps leave it, even with its label moved to Keep Warm", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const caps = capStub();
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: caps.hook });
  db.seed("label_assignments", []);
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 10 * 60_000), { ...deps(LIVE), caps: caps.hook });
  assert.equal(handed.length, 0);
  assert.equal(recordFor(thread.id).status, "held");
  assert.equal(recordFor(thread.id).reason, "over_cap");
});

test("pressing the button at the cap: refused in words, nothing changes, nothing sent", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const caps = capStub({ room: "Jeff Cook is at its cap (2 of 2) until Nov 25, so this wasn't sent." });
  const d = { ws: WS, introduce: fakeIntroduce, alertSettled: async () => alertDone, transport, env: LIVE, caps: caps.hook };
  await relay.sweepBrokerageRelay(NOW, d);
  db.seed("label_assignments", []);
  const rec = recordFor(thread.id);
  await assert.rejects(relay.sendToBrokerage(String(rec.id), thread.id, "amy@brokerstaffer.com", d, NOW), /at its cap \(2 of 2\) until Nov 25/);
  assert.equal(handed.length, 0);
  assert.equal(recordFor(thread.id).reason, "over_cap");
  assert.deepEqual(caps.log, [`hold ${thread.id}`]);
});

test("pressing the button with room, weeks later: back to Interested, released, and really sent", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  let room = false;
  const caps = capStub();
  const hook = { ...caps.hook, overCap: async () => (room ? null : over) };
  const d = { ws: WS, introduce: fakeIntroduce, alertSettled: async () => alertDone, transport, env: LIVE, caps: hook };
  await relay.sweepBrokerageRelay(NOW, d);
  db.seed("label_assignments", []);
  room = true;
  const later = new Date(NOW.getTime() + 21 * 24 * 60 * 60_000);
  const rec = recordFor(thread.id);
  const view = await relay.sendToBrokerage(String(rec.id), thread.id, "amy@brokerstaffer.com", d, later);
  assert.deepEqual(caps.log.slice(1), [`interested ${thread.id}`, `released ${thread.id} by amy@brokerstaffer.com`]);
  assert.equal(view.status, "sent");
  assert.equal(handed.length, 1, "really sent, past the seven-day limit on undecided hand-offs");
  assert.equal(recordFor(thread.id).reason, null);
});

test("the label can't be moved back: nothing is released or sent", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const caps = capStub();
  const hook = { ...caps.hook, backToInterested: async () => { throw new Error("label write failed"); } };
  const d = { ws: WS, introduce: fakeIntroduce, alertSettled: async () => alertDone, transport, env: LIVE, caps: hook };
  await relay.sweepBrokerageRelay(NOW, d);
  const rec = recordFor(thread.id);
  await assert.rejects(relay.sendToBrokerage(String(rec.id), thread.id, "amy@brokerstaffer.com", d, NOW), /couldn't be moved back to Interested/);
  assert.equal(handed.length, 0);
  assert.equal(recordFor(thread.id).reason, "over_cap");
  assert.deepEqual(caps.log, [`hold ${thread.id}`]);
});

test("a race: a stale re-check reaching a reply just held over the cap leaves it held, and doesn't send it", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  add("os_brokerage_relays", [{
    workspace_id: WS, dedupe_key: `handoff:${thread.id}`, kind: "handoff", thread_id: thread.id, status: "held", reason: "read_error", practice: false,
    attempts: 0, recipients: [], os_client_id: C.jeff, created_at: at(-60), updated_at: at(-60),
  }]);
  const row = recordFor(thread.id);
  // The sweep has listed it for a re-check; before it looks again, another process holds it over the cap.
  db.failWhen = ({ method, table, query }) => {
    if (method === "GET" && table === "os_brokerage_relays" && query.get("id")) row.reason = "over_cap";
    return false;
  };
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: capStub({ overCap: async () => null }).hook });
  db.failWhen = null;
  assert.equal(handed.length, 0);
  assert.deepEqual([recordFor(thread.id).status, recordFor(thread.id).reason], ["held", "over_cap"]);
});

test("the button, when the cap can't be read or the release can't be recorded: says nothing was sent, and nothing is", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const caps = capStub();
  const d = { ...deps(LIVE), caps: caps.hook };
  await relay.sweepBrokerageRelay(NOW, d);
  const id = String(recordFor(thread.id).id);
  await assert.rejects(
    relay.sendToBrokerage(id, thread.id, "amy@brokerstaffer.com", { ...d, caps: { ...caps.hook, roomFor: async () => { throw new Error("Client Health is down"); } } }, NOW),
    (e: Error & { status?: number }) => e.status === 502 && /couldn't be read, so nothing was sent/.test(e.message),
  );
  await assert.rejects(
    relay.sendToBrokerage(id, thread.id, "amy@brokerstaffer.com", { ...d, caps: { ...caps.hook, markReleased: async () => { throw new Error("no write"); } } }, NOW),
    (e: Error & { status?: number }) => e.status === 502 && /couldn't be recorded, so nothing was sent/.test(e.message),
  );
  assert.equal(handed.length, 0);
  assert.equal(recordFor(thread.id).reason, "over_cap");
});

test("the switch turned off with a reply still held: it can still be sent, nothing is stranded", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const caps = capStub();
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: caps.hook });
  // deps.caps null is "off" for the sweep; a person's press still has to release it. Same hook by another route.
  const view = await relay.sendToBrokerage(String(recordFor(thread.id).id), thread.id, "amy@brokerstaffer.com", { ...deps(LIVE), caps: { ...caps.hook, overCap: async () => null } }, NOW);
  assert.equal(view.status, "sent");
  assert.equal(handed.length, 1);
});

test("a race: a process deciding something else about a reply just held over the cap can't write over it", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON, text: "Please remove me from your list" });
  label(L.interested, thread.id);
  // Past the check at the top and the cap check; then another process holds it, and this one goes on to skip it.
  db.failWhen = ({ method, table, query }) => {
    if (method === "GET" && table === "messages" && query.get("select") === "raw_payload") recordFor(thread.id).reason = "over_cap";
    return false;
  };
  await relay.sweepBrokerageRelay(NOW, { ...deps(LIVE), caps: capStub({ overCap: async () => null }).hook });
  db.failWhen = null;
  assert.deepEqual([recordFor(thread.id).status, recordFor(thread.id).reason], ["held", "over_cap"]);
});

/* ============================================================ introductions from Nicole (1 Dec) */
/*
 * The client, 30 Nov: "All introductions for clients who are not on the Pay Per Lead model must always be sent from
 * Nicole"; 1 Dec: "We need automatic introductions for all non-Pay Per Lead clients to always be sent from Nicole.
 * Homebase should remain as it is." Pay per lead (a row in os_usage_billing_settings, test or live) gets the hand-off;
 * every other client gets the Introduce button's email from Nicole's mailbox, through EmailBison (introduction.ts).
 */
const notPerLead = (osClientId: string) => db.seed("os_usage_billing_settings", db.rows("os_usage_billing_settings").filter((r) => r.os_client_id !== osClientId));
const onPerLead = (osClientId: string) => add("os_usage_billing_settings", [{ os_client_id: osClientId, test_only: true }]);
const relayOfClient = (id: string) => db.rows("os_clients").find((c) => c.id === id) as Row;

type IntroSendT = import("./intro-transport.ts").IntroSend;
type IntroResultT = import("./intro-transport.ts").IntroSendResult;
type IntroSenderT = import("../inbox/intro-sender.ts").IntroSender;
const NICOLE: IntroSenderT = { email: "nicole.c@brokerstaffer.com", channelId: "chan-nicole", name: "Nicole Collins", problem: null };
const introSent: IntroSendT[] = [];
let introAnswer: IntroResultT = { ok: true, messageId: "9001" };
let senderAnswer: IntroSenderT = NICOLE;
let onSenderLookup: (() => void) | null = null;
const introTransport = { async send(i: IntroSendT) { introSent.push(i); return introAnswer; } };
const INTRO_LIVE = { ...LIVE, OS_AUTO_INTRO_LIVE_SEND: "1" };
const introDeps = (env: Env = {}) => ({
  ...deps(env),
  introTransport,
  introSender: async () => {
    onSenderLookup?.();
    return senderAnswer;
  },
});
/** Jeff on pay per lead (the hand-off); Wagner not, switched on and Live (Nicole's introduction). */
const NICOLE_CHANNEL = { id: "chan-nicole", workspace_id: WS, provider: "emailbison", status: "connected", display_name: "Nicole Collins", external_account_id: "nicole.c@brokerstaffer.com", emailbison_sender_email_id: "1873", emailbison_team_id: 2 };
function seedIntro(settings: Row = {}, wagRelay: Row = { enabled: true, live: true }) {
  seed({ practice_mode: false, ...settings }, { enabled: true });
  relayOfClient(C.wag).relay_settings = wagRelay;
  notPerLead(C.wag);
  db.seed("channels", [{ ...NICOLE_CHANNEL }]);
  introSent.length = 0;
  introAnswer = { ok: true, messageId: "9001" };
  senderAnswer = NICOLE;
  onSenderLookup = null;
}
const WAGNER = "Wagner Realty + Charleston";
const wagConversation = (c: Partial<Conv> = {}) => conversation({ portal: P.wag, campaign: WAGNER, campaignId: "202", email: "sam@agent.test", name: "Sam Agent", ...c });

test("INTRODUCTION: a client not on pay per lead gets Nicole's introduction — the Introduce button's email, To the agent, Cc Nicole and the client; labelled Introduction after. Pay per lead still gets the hand-off", async () => {
  seedIntro();
  const jeff = conversation({ portal: P.jeff, campaign: CHARLESTON });
  const wag = wagConversation({ text: "Yes, happy to talk. Call me on 555-0100." });
  add("leads", []);
  (db.rows("leads").find((l) => l.id === wag.lead.id) as Row).custom_fields = { phone: "(843) 555-0199", company: "Coastal Homes" };
  label(L.interested, jeff.thread.id);
  label(L.interested, wag.thread.id);

  const r = await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.deepEqual(r.outcomes, { sent: 2 }, JSON.stringify(r));
  // Pay per lead: the hand-off, through Postmark, as ever.
  assert.equal(handed.length, 1);
  assert.deepEqual(handed[0].to.map((x) => x.email), ["lance@jeffcook.test", "stan@jeffcook.test"]);
  // Everyone else: Nicole's introduction, through EmailBison, never Postmark.
  assert.equal(introSent.length, 1);
  const sent = introSent[0];
  assert.equal(sent.senderChannelId, "chan-nicole", "from Nicole's mailbox, never the campaign's");
  assert.equal(sent.threadId, wag.thread.id);
  assert.deepEqual(sent.to, { name: "Sam Agent", email: "sam@agent.test" });
  assert.deepEqual(sent.cc.map((c) => c.email), ["nicole.c@brokerstaffer.com", "wendy@wagner.test"], "the standing copy, then the client's people");
  assert.equal(sent.subject, "Intro: Sam & Wagner Realty");
  const w = recordFor(wag.thread.id);
  assert.equal(w.status, "sent");
  assert.equal(w.from_address, "nicole.c@brokerstaffer.com");
  assert.equal(w.from_name, "Nicole Collins");
  assert.equal(w.reply_to, null);
  assert.equal(w.provider_message_id, "9001");
  assert.equal(w.pipeline_action, "label_introduction");
  const text = String(w.text_body);
  assert.ok(text.startsWith("Hey Sam,\n\nI'd like to introduce you to Wendy Wagner"), text);
  assert.match(text, /who can be reached directly at \(843\) 555-0199 and is currently with Coastal Homes\./, "the lead's own values, read as the Introduce button reads them");
  assert.ok(text.endsWith("Best,\nNicole Collins\nTalent Acquisition | Wagner Realty"), "signed by who it goes from");
  assert.equal(sent.html, w.html_body);
  assert.match(String(w.html_body), /^<p>Hey Sam,<\/p>/);
  // Labelled Introduction once it went, as a press of Introduce is.
  assert.ok(introduced.includes(wag.thread.id));
  assert.equal(recordFor(wag.thread.id).detail, null, "labelled: nothing pending");
  // How it reads.
  const { recordView, relayLine } = await import("./wording.ts");
  const v = recordView(recordFor(wag.thread.id));
  assert.equal(v.delivery, "introduction");
  assert.deepEqual(v.to, { name: "Sam Agent", email: "sam@agent.test" });
  assert.deepEqual(v.recipients.map((x) => x.email), ["wendy@wagner.test"], "the client's people — not the agent, not our own copy");
  assert.match(relayLine(v, NOW.toISOString()).text, /^Introduction sent from Nicole to Wendy at /);
  assert.equal(recordView(recordFor(jeff.thread.id)).delivery, "handoff");
  assertContained();
});

test("INTRODUCTION: the server's own switch — OS_AUTO_INTRO_LIVE_SEND unset: practised and says why, nothing sent (the hand-off's switch doesn't open it)", async () => {
  seedIntro();
  const wag = wagConversation();
  label(L.interested, wag.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(LIVE));
  assert.equal(introSent.length, 0);
  const w = recordFor(wag.thread.id);
  assert.deepEqual([w.status, w.practice], ["practice", true]);
  assert.equal(w.detail, "practised: introductions from Nicole aren't switched on on the server yet (OS_AUTO_INTRO_LIVE_SEND)");
  assert.equal(introduced.includes(wag.thread.id), false, "practice never labels");
  // And "1" only: anything else is off.
  seedIntro();
  const w2 = wagConversation();
  label(L.interested, w2.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps({ ...LIVE, OS_AUTO_INTRO_LIVE_SEND: "true" }));
  assert.equal(introSent.length, 0);
  assert.equal(recordFor(w2.thread.id).status, "practice");
});

test("INTRODUCTION: set to Practice on the page — recorded with the exact email, nothing sent; View email shows From Nicole, To the agent and the Cc; no Postmark test copy", async () => {
  seedIntro({}, { enabled: true, live: false });
  const wag = wagConversation();
  label(L.interested, wag.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.equal(introSent.length, 0);
  const w = recordFor(wag.thread.id);
  assert.deepEqual([w.status, w.detail], ["practice", "practised: this brokerage is set to Practice"]);
  const view = await relay.relayEmailView(String(w.id), { ws: WS, env: INTRO_LIVE });
  assert.equal(view.delivery, "introduction");
  assert.equal(view.prepared, true);
  assert.equal(view.email!.from, '"Nicole Collins" <nicole.c@brokerstaffer.com>');
  assert.deepEqual(view.email!.to.map((t) => t.header), ['"Sam Agent" <sam@agent.test>']);
  assert.deepEqual(view.email!.cc.map((t) => t.email), ["nicole.c@brokerstaffer.com", "wendy@wagner.test"]);
  assert.equal(view.email!.replyTo, null);
  assert.equal(view.server.introLiveSendAllowed, true);
  await assert.rejects(relay.sendRelayTest(String(w.id), "admin@outreachify.io", { ws: WS, env: { POSTMARK_SERVER_TOKEN: "t" } }), /introduction from Nicole, which goes through EmailBison/);
  // Switched off: practised as every switched-off client is, with Nicole's email recorded for review.
  seedIntro({}, {});
  const w2 = wagConversation();
  label(L.interested, w2.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.equal(introSent.length, 0);
  assert.deepEqual([recordFor(w2.thread.id).status, recordFor(w2.thread.id).from_address], ["practice", "nicole.c@brokerstaffer.com"]);
  assertContained();
});

test("INTRODUCTION: only ever from Nicole — no usable mailbox on this platform: held and says why, nothing sent (never from the campaign mailbox)", async () => {
  seedIntro();
  senderAnswer = { email: "nicole.c@brokerstaffer.com", channelId: null, name: null, problem: "nicole.c@brokerstaffer.com is disconnected in EmailBison" };
  const wag = wagConversation();
  label(L.interested, wag.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.equal(introSent.length, 0);
  assert.equal(handed.length, 0, "never the hand-off instead");
  const w = recordFor(wag.thread.id);
  assert.deepEqual([w.status, w.reason, w.detail], ["held", "no_intro_sender", "nicole.c@brokerstaffer.com is disconnected in EmailBison"]);
  // The real lookup, with no mailbox of hers in the workspace: the same.
  seedIntro();
  db.seed("channels", []);
  const w2 = wagConversation();
  label(L.interested, w2.thread.id);
  await relay.sweepBrokerageRelay(NOW, { ...deps(INTRO_LIVE), introTransport });
  assert.equal(introSent.length, 0);
  assert.deepEqual([recordFor(w2.thread.id).status, recordFor(w2.thread.id).reason], ["held", "no_intro_sender"]);
  // A lookup that fails: held and checked again.
  seedIntro();
  const w3 = wagConversation();
  label(L.interested, w3.thread.id);
  await relay.sweepBrokerageRelay(NOW, { ...introDeps(INTRO_LIVE), introSender: async () => { throw new Error("channels: timeout"); } });
  assert.deepEqual([recordFor(w3.thread.id).status, recordFor(w3.thread.id).reason], ["held", "read_error"]);
  assert.equal(introSent.length, 0);
});

test("INTRODUCTION: a gap a person would have fixed — held for a person, never sent with the hole", async () => {
  // No name anywhere: "Hey ," — held.
  seedIntro();
  const noName = wagConversation({ name: "", email: "jo@agent.test" });
  (db.rows("messages").find((m) => m.thread_id === noName.thread.id && m.direction === "inbound") as Row).sender_name = null;
  label(L.interested, noName.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  const n = recordFor(noName.thread.id);
  assert.deepEqual([n.status, n.reason], ["held", "intro_incomplete"]);
  assert.match(String(n.detail), /first name/i);
  // A {{field}} that would go out as braces.
  seedIntro();
  relayOfClient(C.wag).intro_override = "Hi {{lead.first_name}}, meet {{client.owner}}.\n\nBest,\n{{sender.name}}";
  const braces = wagConversation();
  label(L.interested, braces.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.deepEqual([recordFor(braces.thread.id).status, recordFor(braces.thread.id).reason], ["held", "intro_incomplete"]);
  assert.match(String(recordFor(braces.thread.id).detail), /\{\{client\.owner\}\}/);
  // Nobody at the client with an address.
  seedIntro();
  relayOfClient(C.wag).contact_email = null;
  const nobody = wagConversation();
  label(L.interested, nobody.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.deepEqual([recordFor(nobody.thread.id).status, recordFor(nobody.thread.id).reason], ["held", "no_recipients"]);
  // No introduction set up at all.
  seedIntro();
  relayOfClient(C.wag).contact_role = null;
  const none = wagConversation();
  label(L.interested, none.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.deepEqual([recordFor(none.thread.id).status, recordFor(none.thread.id).reason], ["held", "no_intro_details"]);
  assert.equal(introSent.length, 0);
});

test("INTRODUCTION: someone already answered the agent, or does in the last seconds before it goes — left to the team, nothing sent", async () => {
  seedIntro();
  const answered = wagConversation();
  add("messages", [{ thread_id: answered.thread.id, direction: "outbound", sender: "lydia@campaign.test", subject: "Re: Quick question, Jordan", body_text: "Great — when suits you?", sent_at: at(-1) }]);
  label(L.interested, answered.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.deepEqual([recordFor(answered.thread.id).status, recordFor(answered.thread.id).reason], ["skipped", "team_replied"]);
  assert.equal(introSent.length, 0);

  // The last look, right before the send: a person pressed Introduce (labelled) meanwhile.
  seedIntro();
  const raced = wagConversation();
  label(L.interested, raced.thread.id);
  onSenderLookup = () => {
    const keep = db.rows("label_assignments").filter((r) => r.target_id !== raced.thread.id);
    db.seed("label_assignments", [...keep, { workspace_id: WS, label_id: L.introduction, target_type: "thread", target_id: raced.thread.id, assigned_at: at(0) }]);
  };
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.equal(introSent.length, 0);
  assert.deepEqual([recordFor(raced.thread.id).status, recordFor(raced.thread.id).reason], ["skipped", "already_introduced"]);

  // Or answered the agent meanwhile.
  seedIntro();
  const raced2 = wagConversation();
  label(L.interested, raced2.thread.id);
  onSenderLookup = () => void add("messages", [{ thread_id: raced2.thread.id, direction: "outbound", sender: "nicole.c@brokerstaffer.com", subject: "Intro: Sam & Wagner Realty", body_text: "Hey Sam…", sent_at: at(0) }]);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.equal(introSent.length, 0);
  assert.deepEqual([recordFor(raced2.thread.id).status, recordFor(raced2.thread.id).reason], ["skipped", "team_replied"]);
});

test("INTRODUCTION: one click — prepared, Send introduction sends it; a press after the client moved onto pay per lead prepares it again as a hand-off and sends nothing", async () => {
  seedIntro({ mode: "one_click" });
  const wag = wagConversation();
  label(L.interested, wag.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  const rec = recordFor(wag.thread.id);
  assert.deepEqual([rec.status, rec.practice, rec.from_address], ["ready", false, "nicole.c@brokerstaffer.com"]);
  assert.equal(introSent.length, 0, "one click: nothing until a press");
  const pressed = await relay.sendToBrokerage(String(rec.id), wag.thread.id, "gabriel@brokerstaffer.com", introDeps(INTRO_LIVE), new Date(NOW.getTime() + 60_000));
  assert.equal(pressed.status, "sent");
  assert.equal(introSent.length, 1);
  assert.equal(handed.length, 0);

  seedIntro({ mode: "one_click" });
  const w2 = wagConversation();
  label(L.interested, w2.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  onPerLead(C.wag);
  const v = await relay.sendToBrokerage(String(recordFor(w2.thread.id).id), w2.thread.id, "gabriel@brokerstaffer.com", introDeps(INTRO_LIVE), new Date(NOW.getTime() + 60_000));
  assert.equal(introSent.length, 0);
  assert.equal(handed.length, 0, "the button said introduction: the press sends neither");
  assert.equal(v.status, "ready");
  assert.equal(v.delivery, "handoff");
  assert.match(String(v.notice), /billing changed since this was prepared, so it has been prepared again as a hand-off — nothing was sent/);
});

test("INTRODUCTION: EmailBison refuses it — failed, nothing sent, the agent's slot freed for Try again; no answer — never sent again by itself", async () => {
  seedIntro();
  introAnswer = { ok: false, gated: null, error: "EmailBison 422: sender_email_id is invalid", definite: true };
  const wag = wagConversation();
  label(L.interested, wag.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  const w = recordFor(wag.thread.id);
  assert.deepEqual([w.status, w.reason], ["failed", "send_failed"]);
  assert.equal(db.rows("os_brokerage_relay_agents").length, 0, "slot freed");
  assert.equal(introduced.includes(wag.thread.id), false);
  const { recordView, relayLine } = await import("./wording.ts");
  assert.equal(relayLine(recordView(w)).text, "Not sent — EmailBison 422: sender_email_id is invalid");
  // Try again, now that EmailBison takes it.
  introAnswer = { ok: true, messageId: "9002" };
  const again = await relay.sendToBrokerage(String(w.id), wag.thread.id, "gabriel@brokerstaffer.com", introDeps(INTRO_LIVE), new Date(NOW.getTime() + 60_000));
  assert.equal(again.status, "sent");

  seedIntro();
  introAnswer = { ok: false, gated: null, error: "socket hang up", definite: false };
  const w2 = wagConversation();
  label(L.interested, w2.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.deepEqual([recordFor(w2.thread.id).status, recordFor(w2.thread.id).reason], ["failed", "send_unknown"]);
  await assert.rejects(relay.sendToBrokerage(String(recordFor(w2.thread.id).id), w2.thread.id, "gabriel@brokerstaffer.com", introDeps(INTRO_LIVE), NOW), /EmailBison may have sent this one/);
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 10 * 60_000), introDeps(INTRO_LIVE));
  assert.equal(introSent.length, 1, "tried once, never again by itself");
});

test("INTRODUCTION: a later reply is never forwarded for a client introduced by Nicole — the client is on the conversation", async () => {
  seedIntro({ forward_later_replies: true });
  const wag = wagConversation();
  label(L.interested, wag.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.equal(recordFor(wag.thread.id).status, "sent");
  add("messages", [{ thread_id: wag.thread.id, direction: "inbound", sender: "sam@agent.test", sender_name: "Sam Agent", subject: "Re: Intro", body_text: "Thanks Nicole, speak soon.", sent_at: at(5) }]);
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 10 * 60_000), introDeps(INTRO_LIVE));
  const later = records().find((r) => r.kind === "follow_up");
  assert.ok(later, "looked at");
  assert.deepEqual([later!.status, later!.reason], ["skipped", "later_reply_intro"]);
  assert.equal(introSent.length, 1);
  assert.equal(handed.length, 0);
});

test("INTRODUCTION: Nicole's mailbox as the send will use it — no EmailBison sender or team on file, disconnected, or gone: held, never sent (the send would fall back to the campaign mailbox)", async () => {
  for (const [what, patch, detail] of [
    ["no sender id", { emailbison_sender_email_id: null }, /no sender or team on file/],
    ["no team", { emailbison_team_id: null }, /no sender or team on file/],
    ["disconnected", { status: "disconnected" }, /disconnected/],
  ] as const) {
    seedIntro();
    db.seed("channels", [{ ...NICOLE_CHANNEL, ...patch }]);
    const wag = wagConversation();
    label(L.interested, wag.thread.id);
    await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
    const w = recordFor(wag.thread.id);
    assert.deepEqual([w.status, w.reason], ["held", "no_intro_sender"], what);
    assert.match(String(w.detail), detail, what);
  }
  seedIntro();
  db.seed("channels", []);
  const gone = wagConversation();
  label(L.interested, gone.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.match(String(recordFor(gone.thread.id).detail), /no longer in the workspace/);
  assert.equal(introSent.length, 0);
});

test("INTRODUCTION: Nicole's mailbox can't be read — held read_error and checked again (not 'not connected'), then it goes", async () => {
  seedIntro();
  const wag = wagConversation();
  label(L.interested, wag.thread.id);
  // The real lookup (no introSender given), its read failing.
  db.failWhen = ({ table }) => table === "channels";
  await relay.sweepBrokerageRelay(NOW, { ...deps(INTRO_LIVE), introTransport });
  db.failWhen = null;
  const held = recordFor(wag.thread.id);
  assert.deepEqual([held.status, held.reason], ["held", "read_error"]);
  assert.equal(introSent.length, 0);
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 6 * 60_000), { ...deps(INTRO_LIVE), introTransport });
  assert.equal(recordFor(wag.thread.id).status, "sent");
  assert.equal(introSent.length, 1);
  assert.equal(introSent[0].senderChannelId, "chan-nicole", "found by the real lookup");
});

test("INTRODUCTION: only while the agent is waiting — one held more than two days (a contact added later) is left for a person", async () => {
  seedIntro();
  relayOfClient(C.wag).contact_email = null;
  const wag = wagConversation();
  label(L.interested, wag.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  assert.deepEqual([recordFor(wag.thread.id).status, recordFor(wag.thread.id).reason], ["held", "no_recipients"]);
  relayOfClient(C.wag).contact_email = "wendy@wagner.test";
  // Within two days, it goes once the contact is there; past them, it doesn't.
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 49 * 60 * 60_000), introDeps(INTRO_LIVE));
  assert.deepEqual([recordFor(wag.thread.id).status, recordFor(wag.thread.id).reason], ["skipped", "intro_too_old"]);
  assert.equal(introSent.length, 0);
  seedIntro();
  relayOfClient(C.wag).contact_email = null;
  const w2 = wagConversation();
  label(L.interested, w2.thread.id);
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  relayOfClient(C.wag).contact_email = "wendy@wagner.test";
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 6 * 60_000), introDeps(INTRO_LIVE));
  assert.equal(recordFor(w2.thread.id).status, "sent");
});

test("PAY PER LEAD: BrokerStaffer's own record (a test row) still goes live to its own sales team", async () => {
  seed({ practice_mode: false });
  const bs = seedBrokerStaffer();
  const ours = conversation({ portal: bs.portal, campaign: "BrokerStaffer - Dallas recruiting", email: "taylor@agent.test", name: "Taylor Agent" });
  label(L.interested, ours.thread.id);
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  assert.equal(recordFor(ours.thread.id).status, "sent");
  assert.equal(handed.length, 1);
  assert.equal(handed[0].toHeader, '"Ryan" <ryan.j@brokerstaffer.com>, "Eddy" <eddy@brokerstaffer.com>');
});

test("PAY PER LEAD: the list can't be read — which of the two can't be known: held and checked again, never sent; once it reads, it goes", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  db.failWhen = ({ table }) => table === "os_usage_billing_settings";
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  assert.equal(handed.length, 0, "never live on a guess");
  const held = recordFor(thread.id);
  assert.deepEqual([held.status, held.reason], ["held", "read_error"]);
  assert.match(String(held.detail), /^pay per lead: os_usage_billing_settings: injected failure/);
  db.failWhen = null;
  await relay.sweepBrokerageRelay(new Date(NOW.getTime() + 6 * 60_000), deps(LIVE));
  assert.equal(recordFor(thread.id).status, "sent", "a pay-per-lead client's reply isn't lost to a blip");
  assert.equal(handed.length, 1);
});

test("PAY PER LEAD: the re-check right before the send reads it afresh — taken off between the decision and the send, nothing goes", async () => {
  seed({ practice_mode: false }, { enabled: true });
  introSent.length = 0;
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  let reads = 0;
  db.failWhen = ({ method, table }) => {
    if (method === "GET" && table === "os_usage_billing_settings" && ++reads === 2) notPerLead(C.jeff);
    return false;
  };
  await relay.sweepBrokerageRelay(NOW, introDeps(INTRO_LIVE));
  db.failWhen = null;
  assert.equal(reads, 2, "read at the decision and again before the send");
  assert.equal(handed.length, 0);
  assert.equal(introSent.length, 0, "nor an introduction in its place");
  const rec = recordFor(thread.id);
  assert.deepEqual([rec.status, rec.practice], ["ready", true]);
  assert.match(String(rec.detail), /pay per lead changed since/);

  // And when that last read fails: held, nothing sent.
  seed({ practice_mode: false }, { enabled: true });
  const c2 = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, c2.thread.id);
  reads = 0;
  db.failWhen = ({ method, table }) => method === "GET" && table === "os_usage_billing_settings" && ++reads === 2;
  await relay.sweepBrokerageRelay(NOW, deps(LIVE));
  db.failWhen = null;
  assert.equal(handed.length, 0);
  assert.deepEqual([recordFor(c2.thread.id).status, recordFor(c2.thread.id).reason], ["held", "read_error"]);
});

test("PAY PER LEAD: a reply held over the cap can't be released for a client no longer on pay per lead", async () => {
  seed({ practice_mode: false }, { enabled: true });
  const { thread } = conversation({ portal: P.jeff, campaign: CHARLESTON });
  label(L.interested, thread.id);
  const caps = capStub();
  const hook = { ...caps.hook, overCap: async () => over };
  const d = { ws: WS, introduce: fakeIntroduce, alertSettled: async () => alertDone, transport, env: LIVE, caps: hook };
  await relay.sweepBrokerageRelay(NOW, d);
  db.seed("label_assignments", []);
  notPerLead(C.jeff);
  await assert.rejects(relay.sendToBrokerage(String(recordFor(thread.id).id), thread.id, "amy@brokerstaffer.com", d, NOW), /isn't on pay per lead any more, so its introductions go from Nicole\. Nothing was sent/);
  assert.equal(handed.length, 0);
  assert.deepEqual(caps.log, [`hold ${thread.id}`], "not moved back to Interested, not released");
});

test("SAVE (1 Dec): any client can be switched on and set Live — what it gets follows its billing; the page is told who is on pay per lead and the server's switches", async () => {
  seed({}, {});
  notPerLead(C.wag);
  const saved = await relay.saveBrokerageSettings(C.wag, { enabled: true, live: true, mode: "automatic" }, deps({}));
  assert.deepEqual([saved.relay.enabled, saved.relay.live, saved.relay.mode], [true, true, "automatic"]);
  const off = await relay.saveBrokerageSettings(C.wag, { enabled: false }, deps({}));
  assert.equal(off.relay.enabled, false);
  const v = await relay.relayOverview(deps({ OS_AUTO_INTRO_LIVE_SEND: "1" }), NOW);
  const by = Object.fromEntries(v.brokerages.map((b) => [b.name, b.perLead]));
  assert.deepEqual([by["Jeff Cook Real Estate"], by["Wagner Realty"]], [true, false]);
  assert.deepEqual([v.server.introLiveSendAllowed, v.server.introFrom, v.server.liveSendAllowed], [true, "nicole.c@brokerstaffer.com", false]);
  db.failWhen = ({ table }) => table === "os_usage_billing_settings";
  const v2 = await relay.relayOverview(deps({}), NOW);
  db.failWhen = null;
  assert.ok(v2.brokerages.every((b) => b.perLead === null));
  assertContained();
});
