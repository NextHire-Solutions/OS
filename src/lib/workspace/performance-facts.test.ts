/*
 * Performance's RANGE tiles (Signed / Added / Churned) count clients only (audit, 30 Nov; 23 Nov J3): BrokerStaffer's
 * own record and the Demo Portal are never counted — the rule the month table below them already applies — so the
 * tiles and the table can't disagree about who was added this month.
 *
 * The client list and Stripe are mocked; nothing is read.
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

const client = (name: string, status: string, onboardingDate: string) => ({
  id: name, name, status, plan: "production", weeklyTarget: 3, onboardingDate, signupDate: null, churnDate: null,
  health: {}, markets: null,
});

mock.module("../clients/master-list", {
  namedExports: {
    getMasterClientList: async () => ({
      clients: [
        client("Acme Realty", "active", "2026-11-03"),
        client("BrokerStaffer", "active", "2026-11-05"),
        client("Demo Portal", "onboarding", "2026-11-06"),
      ],
      unavailable: [],
    }),
  },
});
mock.module("../clients/billing-account", { namedExports: { getAccountBilling: async () => { throw new Error("Stripe not in this test"); } } });

const { getPerformance } = await import("./performance.ts");
const { rangeTiles } = await import("./performance-range.ts");

test("the range tiles and the month table count the same clients: no BrokerStaffer, no Demo Portal", async () => {
  const p = await getPerformance();
  assert.deepEqual(p.facts.clients.map((c) => c.name), ["Acme Realty"]);
  assert.equal(p.facts.signedBy.onboarding, 1);
  const nov = { from: "2026-11-01", to: "2026-11-30" };
  const tiles = rangeTiles(p.facts.clients, null, nov, { from: "2026-10-01", to: "2026-10-31" }, null);
  assert.deepEqual(tiles.addedNames, ["Acme Realty"]);
  assert.equal(tiles.signed, 1);
  const month = p.months.find((m) => m.month === "2026-11");
  assert.equal(month?.added, tiles.added);
});
