/*
 * client_rankings' "not covered by Client Health" list follows the counting rules (audit 23 Nov L3, re-checked 30 Nov):
 * Demo Portal and BrokerStaffer are never counted, and several portals are ONE client — a second portal of a client
 * Client Health tracks is not "a client not tracked". The roster and Client Health are in-memory fakes.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { FakeDb } from "./fake-db.test-helper.ts";

const ch = new FakeDb();
const none = new FakeDb();
mock.module("@/lib/tools/client-health/supabase", { namedExports: { getSupabase: () => ch.client() } });
mock.module("@/lib/tools/analytics/supabase", { namedExports: { getAnalyticsSupabase: () => none.client(), analyticsTeamId: () => 2 } });
mock.module("@/lib/tools/corofy/supabase", { namedExports: { getCorofySupabase: () => none.client() } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminSupabase: () => none.client() } });
mock.module("@/lib/tools/analytics/instantly-switch", { namedExports: { instantlyRead: async () => ({ data: [], error: null, count: 0 }) } });
const portal = (id: string, name: string, clientHealthId: string | null) => ({ id, name, analyticsClientId: null, clientHealthId, agentSearchClientId: null, missing: [] });
mock.module("./identity.ts", {
  namedExports: {
    findClient: async () => ({ match: null, candidates: [] }),
    normaliseName: (s: string) => s.toLowerCase(),
    resolveAll: async () => [
      portal("p-boston", "Properties & Estates", "h-pe"),
      portal("p-florida", "Properties & Estates Florida", null),
      portal("p-demo", "Demo Portal", null),
      portal("p-bs", "BrokerStaffer", null),
      portal("p-new", "Acme Realty", null),
    ],
  },
});
const master = (id: string, name: string, portals: Array<[string, string]>) => ({ id, name, portal: { links: portals.map(([pid, pname]) => ({ id: pid, name: pname })) } });
mock.module("@/lib/clients/master-list", {
  namedExports: {
    getMasterClientList: async () => ({
      clients: [
        master("m-pe", "Properties & Estates", [["p-boston", "Properties & Estates"], ["p-florida", "Properties & Estates Florida"]]),
        master("m-acme", "Acme Realty", [["p-new", "Acme Realty"]]),
      ],
    }),
  },
});
mock.module("./tools-phase7.ts", { namedExports: { matchMasterClient: async () => ({ match: null, candidates: [] }) } });
mock.module("@/lib/tools/client-health/per-lead", { namedExports: { leadSnapshot: () => null } });
mock.module("@/lib/tools/client-health/per-lead-load", { namedExports: { perLeadByHealthId: async () => new Map() } });

const { clientRankingsTool } = await import("./tools.ts");

test("not covered: never Demo Portal or BrokerStaffer, and never a second portal of a client Client Health tracks", async () => {
  ch.seed("clients", [{ id: "h-pe", name: "Properties & Estates", monthly_target: 4, intros_this_month: 2 }]);
  const r = await clientRankingsTool({});
  assert.ok(!("error" in r), JSON.stringify(r));
  if ("error" in r) return;
  assert.deepEqual(r.notCovered, ["Acme Realty"]);
  assert.deepEqual(r.clients.map((c) => c.name), ["Properties & Estates"]);
});
