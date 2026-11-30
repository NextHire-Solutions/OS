/*
 * The master list's status history read (audit 23 Nov, Roster L1): `.limit(10000)` oldest first, under the server's
 * 1,000-rows-a-request cap — past 1,000 rows the NEWEST changes were the ones dropped (statusSince, pause / churn /
 * reactivation dates, Performance's pause months).
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "../tools/master-inbox/test/fake-postgrest.ts";

const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

configureFakeEnvironment("MASTER_INBOX_");
const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;

type Mod = typeof import("./master-list.ts");
const mod: Mod | null = canMock ? ((await import("./master-list.ts")) as Mod) : null;

test("past the server's 1,000 rows, the newest change is still read", { skip }, async () => {
  db.reset();
  db.pageLimit = 1000;
  const rows = [];
  // 1,200 old rows for other clients, then the one client's latest change.
  for (let i = 0; i < 1200; i++) rows.push({ id: i + 1, os_client_id: `c${i % 50}`, from_status: "active", to_status: "paused", changed_at: new Date(Date.UTC(2026, 8, 1, 0, i)).toISOString() });
  rows.push({ id: 5000, os_client_id: "acme", from_status: "active", to_status: "churned", changed_at: "2026-11-20T15:00:00.000Z" });
  db.seed("os_client_status_history", rows);
  const history = await mod!.readHistory();
  assert.deepEqual(history.get("acme"), [{ from: "active", to: "churned", at: "2026-11-20T15:00:00.000Z" }]);
  assert.equal([...history.values()].reduce((n, l) => n + l.length, 0), 1201, "every row, once");
});
