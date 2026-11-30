/*
 * The tickets tool's counts (30 Nov audit): since Tickets › Others (24 Nov) every email from anyone who isn't a client
 * starts as an "open" ticket with no client. The Tickets screen counts Open / Waiting / Done over client tickets only;
 * the assistant (and Claude) counted every ticket, so "how many clients are waiting on us?" included newsletters.
 * os_tickets is an in-memory fake (fake-db.test-helper.ts).
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { FakeDb, type Row } from "./fake-db.test-helper.ts";

const os = new FakeDb();
mock.module("@/lib/clients/os-db", { namedExports: { osTable: (t: string) => os.client().from(t) } });
mock.module("@/lib/tools/tickets/directory", { namedExports: { clientDirectory: async () => ({ clients: [{ id: "c1", name: "Homebase", internal: false }] }) } });
mock.module("@/lib/tools/tickets/gmail-message", { namedExports: { htmlToText: (h: string) => h } });
mock.module("@/lib/tools/tickets/reply-service", { namedExports: { replyContext: async () => ({ blocked: "n/a" }) } });
mock.module("@/lib/tools/tickets/service", { namedExports: { ticketDetail: async () => null } });

const { ticketsTool } = await import("./tools-tickets.ts");

let n = 0;
const ticket = (o: Partial<Row>): Row => ({ id: `t${++n}`, number: n, subject: "s", status: "open", os_client_id: "c1", last_activity_at: `2026-11-${String(10 + (n % 15)).padStart(2, "0")}`, ...o });

test("Open / Waiting / Done count client tickets only, as the screen; Others is counted apart", async () => {
  os.seed("os_ticket_mailboxes", []);
  os.seed("os_tickets", [
    ticket({}), ticket({}), ticket({ status: "waiting" }), ticket({ status: "done" }),
    // Others: newsletters and strangers, no client — four "open", one done, one ignored (not a ticket).
    ticket({ os_client_id: null }), ticket({ os_client_id: null }), ticket({ os_client_id: null }), ticket({ os_client_id: null }),
    ticket({ os_client_id: null, status: "done" }), ticket({ os_client_id: null, status: "ignored" }),
  ]);
  const r = await ticketsTool({});
  assert.ok(r.ready);
  assert.equal(r.counts?.open, 2, "two clients are waiting on us, not six");
  assert.equal(r.counts?.waiting, 1);
  assert.equal(r.counts?.done, 1);
  assert.equal(r.counts?.others, 5);
});
