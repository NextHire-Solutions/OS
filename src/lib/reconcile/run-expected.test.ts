/*
 * The daily drift check counts only the status differences to act on (audit 23 Nov, Roster M1). An onboarding client
 * a tool holds as active, or Master Inbox's mirror lagging alone, is "expected" (status-conflicts.ts) and alert.ts says
 * those never alert — but run.ts counted every conflict, so one onboarding client made Home say "Client data needs
 * attention" every day (and Slack, once switched on).
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

let conflicts: Array<{ client: string; severity: "act" | "expected" }> = [];
type Run = typeof import("./run.ts");
let run: Run | null = null;
if (canMock) {
  mock.module("@/lib/reconcile/status-readers", {
    namedExports: {
      gatherStatusReport: async () => ({ conflicts, unreadable: [] }),
      gatherCoverageReport: async () => ({ withGaps: 0, rows: [], unreadable: [] }),
      gatherLinkReport: async () => ({ findings: [] }),
      gatherDuplicateReport: async () => ({ findings: [], clients: 54, checked: 55 }),
      gatherAliasDriftReport: async () => ({ findings: [] }),
    },
  });
  mock.module("@/lib/reconcile/last-result", { namedExports: { recordLastCheck: () => {} } });
  run = (await import("./run.ts")) as Run;
}

test("expected status differences are not counted, and alone raise nothing", { skip }, async () => {
  conflicts = [{ client: "New Co", severity: "expected" }, { client: "Mirror Lag Co", severity: "expected" }];
  const r = await run!.runReconcileCheck({ send: false, always: false });
  assert.equal(r.input.statusConflicts, 0);
  assert.equal(r.alert.actionable, false);
});

test("a status difference to act on still alerts", { skip }, async () => {
  conflicts = [{ client: "New Co", severity: "expected" }, { client: "Paused Co", severity: "act" }];
  const r = await run!.runReconcileCheck({ send: false, always: false });
  assert.equal(r.input.statusConflicts, 1);
  assert.equal(r.alert.actionable, true);
});
