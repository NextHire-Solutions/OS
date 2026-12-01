/*
 * The automatic introduction from Nicole (1 Dec), without a database: it must be the Introduce button's email, word
 * for word — the same wording, subject, sign-off, Cc and HTML a person's press produces — and it must refuse, rather
 * than send, anything a person would have fixed first. The composer's own HTML conversion is read out of composer.tsx
 * and executed, so the comparison is against the shipped function, not a copy (as ai/live-send.test.ts does).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { mergeAlwaysCcString } from "../inbox/auto-cc.ts";
import { fitIntroToLead, introBrokerage, introClientFromRow, introContactEmails, introSubjectFor, introText, routeIntro } from "../inbox/intro-macro.ts";
import { substituteVariables } from "../inbox/template-variables.ts";
import { DEFAULT_FROM_ADDRESS } from "./gate.ts";
import {
  deliveryOf,
  introLeadFields,
  introLiveSendAllowed,
  introRecipientsColumn,
  planIntroduction,
  storedDelivery,
  type IntroLead,
} from "./introduction.ts";
import { recordView } from "./wording.ts";

const { stripTypeScriptTypes } = (await import("node:module")) as unknown as { stripTypeScriptTypes: (code: string) => string };
const COMPOSER = new URL("../../../../components/master-inbox/composer.tsx", import.meta.url);
function composerFn(names: string[], ret: string): (...a: string[]) => string {
  const src = readFileSync(COMPOSER, "utf8");
  const grab = (name: string) => {
    const m = src.match(new RegExp(`\\nfunction ${name}\\([\\s\\S]*?\\n}\\n`));
    if (!m) throw new Error(`composer.tsx no longer defines ${name}`);
    return m[0];
  };
  return new Function(stripTypeScriptTypes(names.map(grab).join("")) + `\nreturn ${ret};`)() as (...a: string[]) => string;
}
const composerHtml = composerFn(["escapeHtml", "plainTextToHtml"], "plainTextToHtml");
const composerMergeCc = composerFn(["mergeRecipientStrings"], "mergeRecipientStrings");

const NICOLE = { email: "nicole.c@brokerstaffer.com", name: "Nicole Collins" };
const ROW = {
  name: "Jeff Cook Real Estate",
  brokerage: "Jeff Cook Real Estate",
  contact_name: "Angela Oakes", contact_role: "Recruiter", contact_email: "angela@jeffcook.test",
  contact2_name: "Lance Overstreet", contact2_role: "Broker", contact2_email: "lance@jeffcook.test",
  contact3_name: "Stan Taylor", contact3_role: "Broker", contact3_email: "stan@jeffcook.test",
  contact_territories: { "1": ["Charlotte"], "2": ["Charleston"], "3": ["Charleston"] },
  more_contacts: [],
  intro_variants: [],
};
const LEAD: IntroLead = { name: "Jordan Ellis", email: "jordan@coastal.test", phone: "(843) 555-0142", company: "Coastal Homes", title: null };
const TO = { name: "Jordan Ellis", email: "jordan@coastal.test" };

/** What the Introduce button does, step for step (composer.tsx insertIntroduction), for the same lead. */
function pressIntroduce(row: Record<string, unknown>, campaign: string, lead: IntroLead) {
  const client = routeIntro(introClientFromRow(row, String(row.name)), campaign).client;
  const vars = {
    lead: { name: lead.name, email: TO.email, phone: lead.phone, company: lead.company, title: lead.title },
    thread: { subject: "Re: Quick question" },
    sender: NICOLE,
  };
  const body = substituteVariables(fitIntroToLead(introText(client), { phone: lead.phone, company: lead.company }), vars);
  const cc = composerMergeCc(mergeAlwaysCcString("", TO.email), introContactEmails(client).join(", "));
  return { body, html: composerHtml(body), subject: introSubjectFor(client.introSubjectOverride, introBrokerage(client), vars), cc };
}

const plan = (row: Record<string, unknown>, campaign: string, lead: IntroLead = LEAD, exclude: string[] = [TO.email]) =>
  planIntroduction({
    client: routeIntro(introClientFromRow(row, String(row.name)), campaign).client,
    lead,
    to: TO,
    threadSubject: "Quick question",
    sender: NICOLE,
    exclude,
  });

test("the Introduce button's email, word for word: body, HTML, subject and Cc, for the standard wording and a client's own", () => {
  for (const [label, row] of [
    ["standard", ROW],
    ["custom intro + own subject", { ...ROW, intro_override: "Hi {{lead.first_name}},\n\nMeet the Charleston team, reachable at {{lead.phone_number}}.\n\nBest,\n{{sender.name}}", intro_subject: "Connecting you with #TEAMFAST | {{lead.name}}" }],
  ] as const) {
    const p = plan(row, "Jeff Cook Real Estate + Charleston, SC");
    assert.ok(p.ok, label);
    if (!p.ok) continue;
    const press = pressIntroduce(row, "Jeff Cook Real Estate + Charleston, SC", LEAD);
    assert.equal(p.email.textBody, press.body.trim(), `${label}: body`);
    assert.equal(p.email.htmlBody, press.html, `${label}: the composer's own HTML`);
    assert.equal(p.email.subject, press.subject, `${label}: subject`);
    assert.equal(p.email.cc.map((c) => c.email).join(", "), press.cc, `${label}: Cc, in the composer's order`);
  }
  const p = plan(ROW, "Jeff Cook Real Estate + Charleston, SC");
  assert.ok(p.ok);
  if (!p.ok) return;
  assert.equal(p.email.subject, "Intro: Jordan & Jeff Cook Real Estate");
  assert.deepEqual(p.email.cc.map((c) => c.email), ["nicole.c@brokerstaffer.com", "lance@jeffcook.test", "stan@jeffcook.test"], "Charleston's people only");
  assert.deepEqual(p.email.people.map((c) => c.email), ["lance@jeffcook.test", "stan@jeffcook.test"]);
  assert.deepEqual([p.email.fromAddress, p.email.fromName], ["nicole.c@brokerstaffer.com", "Nicole Collins"]);
  assert.ok(p.email.textBody.endsWith("Best,\nNicole Collins\nTalent Acquisition | Jeff Cook Real Estate"));
  assert.ok(p.email.textBody.startsWith("Hey Jordan,\n\nI'd like to introduce you to Lance Overstreet, Broker, and Stan Taylor, Broker at Jeff Cook Real Estate"), p.email.textBody);
});

test("a lead with no phone or brokerage: the sentence is rewritten, as the button does — not a hole and not a hold", () => {
  const lead = { ...LEAD, phone: null, company: null };
  const p = plan(ROW, "Jeff Cook Real Estate + Charleston, SC", lead);
  assert.ok(p.ok);
  if (!p.ok) return;
  assert.equal(p.email.textBody, pressIntroduce(ROW, "Jeff Cook Real Estate + Charleston, SC", lead).body.trim());
  assert.doesNotMatch(p.email.textBody, /reached directly|currently with/);
});

test("held for a person, never sent with a hole: no name, braces, nobody to copy, no introduction set up", () => {
  const noName = plan(ROW, "x", { ...LEAD, name: null });
  assert.deepEqual(noName.ok ? null : [noName.reason, /first name/i.test(noName.detail)], ["intro_incomplete", true]);
  const braces = plan({ ...ROW, intro_override: "Hi {{lead.first_name}} — meet {{client.owner}}.\n\n{{sender.name}}" }, "x");
  assert.deepEqual(braces.ok ? null : [braces.reason, braces.detail.includes("{{client.owner}}")], ["intro_incomplete", true]);
  const stray = plan({ ...ROW, intro_override: "Hi {lead first name},\n\n{{sender.name}}" }, "x");
  assert.equal(stray.ok ? null : stray.reason, "intro_incomplete");
  const nobody = plan({ ...ROW, contact_email: null, contact2_email: null, contact3_email: null }, "x");
  assert.equal(nobody.ok ? null : nobody.reason, "no_recipients");
  const noDetails = plan({ ...ROW, contact_role: null, contact2_name: null, contact3_name: null }, "x");
  assert.equal(noDetails.ok ? null : noDetails.reason, "no_intro_details");
  // No name on Nicole's mailbox: the sign-off would be blank — held.
  const unsigned = planIntroduction({ client: introClientFromRow(ROW, "Jeff"), lead: LEAD, to: TO, threadSubject: null, sender: { email: NICOLE.email, name: null }, exclude: [] });
  assert.equal(unsigned.ok ? null : unsigned.reason, "intro_incomplete");
});

test("the agent is never copied, nor anyone twice; Nicole once, even when she is also a client contact", () => {
  const row = { ...ROW, contact_territories: {}, contact2_email: "jordan@coastal.test", contact3_email: "ANGELA@jeffcook.test" };
  const p = plan(row, "x", LEAD, ["jordan@coastal.test", "jordan.alt@coastal.test"]);
  assert.ok(p.ok);
  if (!p.ok) return;
  assert.deepEqual(p.email.cc.map((c) => c.email), ["nicole.c@brokerstaffer.com", "angela@jeffcook.test"]);
  assert.equal(p.email.to.email, "jordan@coastal.test");
  const withNicole = plan({ ...ROW, contact_territories: {}, contact3_email: "Nicole.C@brokerstaffer.com" }, "x");
  assert.ok(withNicole.ok);
  if (withNicole.ok) assert.equal(withNicole.email.cc.filter((c) => c.email === "nicole.c@brokerstaffer.com").length, 1);
});

test("the record's recipients: To, Cc, and which are the client's — read back the same way the screens read them", () => {
  const p = plan(ROW, "Jeff Cook Real Estate + Charleston, SC");
  assert.ok(p.ok);
  if (!p.ok) return;
  const column = introRecipientsColumn(p.email);
  assert.deepEqual(column.map((r) => `${r.role}:${r.email}${r.ours ? ":ours" : ""}`), [
    "to:jordan@coastal.test",
    "cc:nicole.c@brokerstaffer.com:ours",
    "cc:lance@jeffcook.test",
    "cc:stan@jeffcook.test",
  ]);
  const v = recordView({ id: "r1", status: "practice", from_address: p.email.fromAddress, recipients: column });
  assert.equal(v.delivery, "introduction");
  assert.deepEqual(v.to, { name: "Jordan Ellis", email: "jordan@coastal.test" });
  assert.deepEqual(v.recipients.map((x) => x.email), ["lance@jeffcook.test", "stan@jeffcook.test"]);
  assert.deepEqual(v.copied.map((x) => x.email), ["nicole.c@brokerstaffer.com", "lance@jeffcook.test", "stan@jeffcook.test"]);
  // A hand-off's record reads as it always did.
  const h = recordView({ id: "r2", status: "sent", from_address: DEFAULT_FROM_ADDRESS, recipients: [{ name: "Angela", email: "angela@x.test" }] });
  assert.deepEqual([h.delivery, h.to, h.copied, h.recipients.map((x) => x.email)], ["handoff", null, [], ["angela@x.test"]]);
});

test("which it is: pay per lead the hand-off, everyone else the introduction; a stored record by who it is From — the screens agree", () => {
  assert.equal(deliveryOf(true), "handoff");
  assert.equal(deliveryOf(false), "introduction");
  for (const [from, expected] of [
    [DEFAULT_FROM_ADDRESS, "handoff"],
    ["Agents@Leads.BrokerStaffer.com", "handoff"],
    ["nicole.c@brokerstaffer.com", "introduction"],
    ["someone@leads.brokerstaffer.com.evil.test", "introduction"],
    [null, null],
    ["", null],
  ] as const) {
    assert.equal(storedDelivery(from), expected, String(from));
    if (expected) assert.equal(recordView({ id: "x", from_address: from }).delivery, expected, `the screens, ${from}`);
  }
});

test("the server's switch: exactly 1", () => {
  assert.equal(introLiveSendAllowed({}), false);
  assert.equal(introLiveSendAllowed({ OS_AUTO_INTRO_LIVE_SEND: "1" }), true);
  assert.equal(introLiveSendAllowed({ OS_AUTO_INTRO_LIVE_SEND: " 1 " }), true);
  for (const v of ["true", "yes", "0", ""]) assert.equal(introLiveSendAllowed({ OS_AUTO_INTRO_LIVE_SEND: v }), false, v);
  // The hand-off's switch never opens it.
  assert.equal(introLiveSendAllowed({ OS_BROKERAGE_RELAY_LIVE_SEND: "1" }), false);
});

test("the lead's phone, company and title, read where the conversation reads them for the Introduce button", () => {
  assert.deepEqual(introLeadFields({ company: "Row Co", title: "Agent", custom_fields: { company: "CF Co", phone: "1", Phone: "2" } }), { company: "Row Co", title: "Agent", phone: "1" });
  assert.deepEqual(introLeadFields({ company: null, custom_fields: { Company: "Big Co", "phone number": "3", mobile: "4", Title: "Broker" } }), { company: "Big Co", title: "Broker", phone: "3" });
  assert.deepEqual(introLeadFields({ custom_fields: { phone_number: "5" } }), { company: null, title: null, phone: "5" });
  assert.deepEqual(introLeadFields({ custom_fields: { phone: "  " , mobile: "6" } }), { company: null, title: null, phone: "6" });
  assert.deepEqual(introLeadFields(null), { company: null, title: null, phone: null });
  // The thread view's order, read from its source: phone, Phone, "phone number", phone_number, mobile.
  const view = readFileSync(new URL("../../../../components/master-inbox/thread-view.tsx", import.meta.url), "utf8");
  const keys = [...view.matchAll(/cf\?\.(?:\["([^"]+)"\]|(\w+)) as string/g)].map((m) => m[1] ?? m[2]);
  assert.deepEqual(keys.slice(-5), ["phone", "Phone", "phone number", "phone_number", "mobile"]);
});
