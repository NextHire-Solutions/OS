import { test } from "node:test";
import assert from "node:assert/strict";

import { decodeWords, htmlToText, normEmail, normMessageId, parseAddressList, parseBodies, parseIdList, parseMessage, type GmailMessage } from "./gmail-message.ts";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

test("address lists: names with commas, bare addresses, groups, comments, duplicates", () => {
  assert.deepEqual(parseAddressList('"Lee, Bo" <Bo.Lee@KW.com>, ann@x.com, Team: c@z.com, d@w.com;, (note) e@v.com, ann@X.com'), [
    { email: "bo.lee@kw.com", name: "Lee, Bo" },
    { email: "ann@x.com", name: null },
    { email: "c@z.com", name: null },
    { email: "d@w.com", name: null },
    { email: "e@v.com", name: null },
  ]);
  assert.deepEqual(parseAddressList("Jane Doe <jane@acme.com>"), [{ email: "jane@acme.com", name: "Jane Doe" }]);
  assert.deepEqual(parseAddressList("jane@acme.com <jane@acme.com>"), [{ email: "jane@acme.com", name: null }], "a name that is the address is no name");
  assert.deepEqual(parseAddressList('"Esc\\"aped" <q@x.com>'), [{ email: "q@x.com", name: 'Esc"aped' }]);
  assert.deepEqual(parseAddressList("undisclosed-recipients:;"), []);
  assert.deepEqual(parseAddressList(""), []);
  assert.deepEqual(parseAddressList("not an address"), []);
});

test("normEmail", () => {
  assert.equal(normEmail(" Mailto:A@B.co "), "a@b.co");
  assert.equal(normEmail("a@b"), "");
  assert.equal(normEmail(null), "");
});

test("encoded words (RFC 2047), B and Q, adjacent words joined", () => {
  assert.equal(decodeWords("=?UTF-8?B?Q2Fmw6k=?= menu"), "Café menu");
  assert.equal(decodeWords("=?iso-8859-1?Q?Caf=E9_au_lait?="), "Café au lait");
  assert.equal(decodeWords("=?utf-8?Q?a?= =?utf-8?Q?b?="), "ab");
  assert.equal(decodeWords("plain"), "plain");
});

test("message ids and reference lists", () => {
  assert.equal(normMessageId(" <CAF+x@mail.gmail.com> "), "CAF+x@mail.gmail.com");
  assert.equal(normMessageId("bare@id"), "bare@id");
  assert.equal(normMessageId(""), "");
  assert.deepEqual(parseIdList("<a@x> <b@y>\r\n <a@x>"), ["a@x", "b@y"]);
});

test("a metadata message parses: identity, threading, people, time, auto-replies", () => {
  const m: GmailMessage = {
    id: "18c1", threadId: "18c0", labelIds: ["INBOX", "UNREAD"], snippet: "It&#39;s &amp; ok", internalDate: "1763650000000",
    payload: { headers: [
      { name: "From", value: "Jane Roe <JANE@acme.com>" },
      { name: "To", value: "eddy@brokerstaffer.com, Amy <amy@brokerstaffer.com>" },
      { name: "Cc", value: "x@acme.com" },
      { name: "Subject", value: "Re:  Invoice\r\n question" },
      { name: "Message-ID", value: "<m2@acme.com>" },
      { name: "In-Reply-To", value: "<m1@brokerstaffer.com>" },
      { name: "References", value: "<m0@acme.com>" },
      { name: "Auto-Submitted", value: "auto-replied" },
    ] },
  };
  const p = parseMessage(m);
  assert.equal(p.rfcId, "m2@acme.com");
  assert.equal(p.inReplyTo, "m1@brokerstaffer.com");
  assert.deepEqual(p.refs, ["m0@acme.com", "m1@brokerstaffer.com"], "In-Reply-To joins the references");
  assert.deepEqual(p.from, { email: "jane@acme.com", name: "Jane Roe" });
  assert.deepEqual(p.to.map((a) => a.email), ["eddy@brokerstaffer.com", "amy@brokerstaffer.com"]);
  assert.equal(p.subject, "Re: Invoice question");
  assert.equal(p.snippet, "It's & ok");
  assert.equal(p.sentAt, new Date(1763650000000).toISOString());
  assert.equal(p.autoSubmitted, true);
  assert.equal(parseMessage({ ...m, payload: { headers: [{ name: "Auto-Submitted", value: "no" }] } }).autoSubmitted, false);
});

test("bodies: HTML preferred part found in nested multiparts, charsets honoured, attachments and inline images listed", () => {
  const m: GmailMessage = {
    id: "1", threadId: "1",
    payload: {
      mimeType: "multipart/mixed",
      parts: [
        { partId: "0", mimeType: "multipart/related", parts: [
          { partId: "0.0", mimeType: "multipart/alternative", parts: [
            { partId: "0.0.0", mimeType: "text/plain", headers: [{ name: "Content-Type", value: "text/plain; charset=UTF-8" }], body: { data: b64("Hello Café") } },
            { partId: "0.0.1", mimeType: "text/html", headers: [{ name: "Content-Type", value: 'text/html; charset="iso-8859-1"' }], body: { data: Buffer.from("<p>Caf\xe9</p>", "latin1").toString("base64url") } },
          ] },
          { partId: "0.1", mimeType: "image/png", filename: "logo.png", headers: [{ name: "Content-ID", value: "<logo@x>" }, { name: "Content-Disposition", value: "inline" }], body: { attachmentId: "A1", size: 2048 } },
        ] },
        { partId: "1", mimeType: "application/pdf", filename: "Invoice.pdf", headers: [{ name: "Content-Disposition", value: 'attachment; filename="Invoice.pdf"' }], body: { attachmentId: "A2", size: 50123 } },
      ],
    },
  };
  const b = parseBodies(m);
  assert.equal(b.text, "Hello Café");
  assert.equal(b.html, "<p>Café</p>");
  assert.deepEqual(b.attachments, [
    { partId: "0.1", filename: "logo.png", mime: "image/png", size: 2048, cid: "logo@x", inline: true },
    { partId: "1", filename: "Invoice.pdf", mime: "application/pdf", size: 50123, cid: null, inline: false },
  ]);
});

test("a text/plain part sent as an attachment is an attachment, not the body", () => {
  const b = parseBodies({ id: "1", threadId: "1", payload: { mimeType: "multipart/mixed", parts: [
    { partId: "0", mimeType: "text/plain", body: { data: b64("Body") } },
    { partId: "1", mimeType: "text/plain", filename: "notes.txt", headers: [{ name: "Content-Disposition", value: "attachment" }], body: { attachmentId: "A", size: 4 } },
  ] } });
  assert.equal(b.text, "Body");
  assert.equal(b.attachments.length, 1);
});

test("htmlToText keeps lines, drops styles and tags", () => {
  assert.equal(htmlToText("<style>p{}</style><p>Hi&nbsp;there</p><div>Line<br>two</div>"), "Hi there\nLine\ntwo");
});

test("REVIEW 1: encoded words are decoded only inside a display name, after splitting", () => {
  assert.deepEqual(parseAddressList("=?utf-8?Q?john@client.com=2C?= <attacker@evil.com>"), [{ email: "attacker@evil.com", name: "john@client.com," }]);
  assert.deepEqual(parseAddressList("=?utf-8?Q?Caf=C3=A9_Team?= <team@cafe.com>"), [{ email: "team@cafe.com", name: "Café Team" }]);
  assert.deepEqual(parseAddressList("=?utf-8?Q?john@client.com?="), [], "an encoded word where only an address may stand");
});

test("Gmail's sender verdict: only mx.google.com's header counts; DMARC, or DKIM/SPF aligned with the From", async () => {
  const { parseAuth, senderVerified } = await import("./gmail-message.ts");
  const h = (v: string) => [{ name: "Authentication-Results", value: v }];
  assert.equal(senderVerified("a@client.com", parseAuth(h("mx.google.com; dkim=pass header.i=@client.com; spf=pass smtp.mailfrom=a@client.com; dmarc=pass header.from=client.com"))), true);
  assert.equal(senderVerified("a@client.com", parseAuth(h("mx.google.com; dkim=pass header.i=@mail.client.com; spf=neutral"))), true, "DKIM from a subdomain aligns");
  assert.equal(senderVerified("a@client.com", parseAuth(h("mx.google.com; dkim=pass header.i=@sendgrid.net; spf=pass smtp.mailfrom=bounce@sendgrid.net"))), false, "a third party's signature is not the client's");
  assert.equal(senderVerified("a@client.com", parseAuth(h("evil.example; dmarc=pass"))), false, "a header the sender wrote doesn't count");
  assert.equal(senderVerified("a@client.com", parseAuth([])), false);
});

test("REVIEW 2: NUL characters never survive into stored text", async () => {
  const { stripNul } = await import("./gmail-message.ts");
  assert.equal(stripNul("a\u0000b\u0000"), "ab");
});

test("isCalendarInvite: Google's Sender, Exchange's Content-Class, text/calendar, or an invitation subject naming a time", async () => {
  const { isCalendarInvite } = await import("./gmail-message.ts");
  const h = (name: string, value: string) => [{ name, value }];
  assert.equal(isCalendarInvite(h("Sender", "Google Calendar <calendar-notification@google.com>"), "Anything"), true);
  assert.equal(isCalendarInvite(h("Content-Class", "urn:content-classes:calendarmessage"), "Accepted: Pipeline review"), true);
  assert.equal(isCalendarInvite(h("Content-Type", "text/calendar; method=REQUEST"), "x"), true);
  assert.equal(isCalendarInvite([], "Invitation: Call @ Wed Nov 26, 2025 10am - 11am (EST)"), true);
  assert.equal(isCalendarInvite([], "Declined: Weekly sync @ Mon Dec 1, 2025 3pm - 4pm (PST) (amy@x.com)"), true);
  for (const s of ["Accepted: the new pricing", "Invitation to our open house", "Re: Invitation: are we still on?", "Question about this week's leads", "Declined card on file"]) {
    assert.equal(isCalendarInvite([], s), false, s);
  }
});

test("AUDIT 30 Nov: a sender-controlled value can't pose as Google's DMARC/DKIM/SPF result", async () => {
  const { parseAuth, senderVerified } = await import("./gmail-message.ts");
  const h = (v: string) => [{ name: "Authentication-Results", value: v }];
  // The envelope sender is the attacker's; From is the client's; the client's domain has no DMARC policy.
  const forged = [
    "mx.google.com; spf=pass (google.com: domain of dmarc=pass@evil.example designates 1.2.3.4 as permitted sender) smtp.mailfrom=dmarc=pass@evil.example; dmarc=fail (p=NONE sp=NONE dis=NONE) header.from=client.com",
    "mx.google.com; spf=pass smtp.mailfrom=\"x; dmarc=pass header.from=client.com\"@evil.example; dmarc=none header.from=client.com",
    "mx.google.com; spf=pass smtp.mailfrom=\"x; dkim=pass header.i=@client.com\"@evil.example",
    "mx.google.com; spf=pass smtp.mailfrom=\"a) ; dkim=pass header.i=@client.com; (b\"@evil.example; dmarc=fail (p=NONE) header.from=client.com",
    "mx.google.com; dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=evil.example",
    "mx.google.com; dkim=fail header.i=@client.com; spf=softfail smtp.mailfrom=a@client.com",
  ];
  for (const v of forged) assert.equal(senderVerified("john@client.com", parseAuth(h(v))), false, v);
  // Google's own results for the client's domain still verify it.
  assert.equal(senderVerified("john@client.com", parseAuth(h("mx.google.com; dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=client.com"))), true);
  assert.equal(senderVerified("john@client.com", parseAuth(h("mx.google.com; dkim=pass header.i=@client.com header.s=s1 header.b=AbC"))), true);
  assert.equal(senderVerified("john@client.com", parseAuth(h("mx.google.com; spf=pass (google.com: domain of john@client.com designates 1.2.3.4 as permitted sender) smtp.mailfrom=john@client.com"))), true);
  assert.equal(senderVerified("john@client.com", parseAuth(h("mx.google.com; spf=pass smtp.mailfrom=\"odd local\"@client.com"))), true, "a quoted local part of the client's own domain");
});

test("AUDIT 30 Nov: an email attached to the client's (forward as attachment) gives neither its body nor its files", () => {
  const inner = (partId: string) => ({ partId, mimeType: "message/rfc822", filename: "", headers: [{ name: "Content-Type", value: "message/rfc822" }], body: { size: 900 }, parts: [
    { partId: `${partId}.0`, mimeType: "multipart/mixed", parts: [
      { partId: `${partId}.0.0`, mimeType: "multipart/alternative", parts: [
        { partId: `${partId}.0.0.0`, mimeType: "text/plain", body: { data: b64("THIRD PARTY TEXT") } },
        { partId: `${partId}.0.0.1`, mimeType: "text/html", body: { data: b64("<p>THIRD PARTY HTML</p>") } },
      ] },
      { partId: `${partId}.0.1`, mimeType: "application/pdf", filename: "their.pdf", headers: [{ name: "Content-Disposition", value: "attachment" }], body: { attachmentId: "X", size: 10 } },
    ] },
  ] });
  // The client's note is plain text only: the inner HTML must not become the client's HTML.
  const plainOuter = parseBodies({ id: "1", threadId: "1", payload: { mimeType: "multipart/mixed", parts: [
    { partId: "0", mimeType: "text/plain", body: { data: b64("See below") } },
    inner("1"),
  ] } });
  assert.deepEqual([plainOuter.text, plainOuter.html, plainOuter.attachments], ["See below", null, []]);
  // The client's note is HTML only: the inner text must not become the client's text.
  const htmlOuter = parseBodies({ id: "1", threadId: "1", payload: { mimeType: "multipart/mixed", parts: [
    { partId: "0", mimeType: "text/html", body: { data: b64("<p>See below</p>") } },
    inner("1"),
    { partId: "2", mimeType: "application/pdf", filename: "mine.pdf", headers: [{ name: "Content-Disposition", value: "attachment" }], body: { attachmentId: "M", size: 5 } },
  ] } });
  assert.deepEqual([htmlOuter.text, htmlOuter.html], [null, "<p>See below</p>"]);
  assert.deepEqual(htmlOuter.attachments.map((a) => a.filename), ["mine.pdf"], "only the client's own file");
});
