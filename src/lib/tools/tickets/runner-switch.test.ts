/*
 * The Tickets off switches hold for every run, not only the minute sweep (audit, 30 Nov): "Check now" and a new
 * connection call runTicketsSync directly. The store is a stand-in; nothing reaches Gmail or a database.
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";

let listed = 0;
mock.module("server-only", { namedExports: {} });
mock.module("@/lib/tools/tickets/store-db", {
  namedExports: { dbTicketStore: { listMailboxes: async () => { listed++; return []; }, snoozeDue: async () => [] } },
});
mock.module("@/lib/clients/os-db", { namedExports: { osTable: () => { throw new Error("no database in this test"); } } });

const { runTicketsSync } = await import("./runner.ts");

test("OS_TICKETS_SYNC=0: Check now / a new connection reads nothing", async () => {
  listed = 0;
  process.env.OS_TICKETS_SYNC = "0";
  delete process.env.OS_BACKGROUND_DISABLED;
  assert.deepEqual(await runTicketsSync(), { ready: true, mailboxes: 0, synced: [], woke: 0 });
  assert.equal(listed, 0);
});

test("OS_BACKGROUND_DISABLED=1 (a local server pointed at production): reads nothing", async () => {
  listed = 0;
  delete process.env.OS_TICKETS_SYNC;
  process.env.OS_BACKGROUND_DISABLED = "1";
  await runTicketsSync();
  assert.equal(listed, 0);
});

test("switched on: the run goes ahead", async () => {
  listed = 0;
  delete process.env.OS_TICKETS_SYNC;
  delete process.env.OS_BACKGROUND_DISABLED;
  await runTicketsSync();
  assert.equal(listed, 1);
});
