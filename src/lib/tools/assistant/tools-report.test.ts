/*
 * client_report's introduction setup (audit 23 Nov L4, re-checked 30 Nov): "byTerritory" read a field
 * client_introduction never returns, so a client that introduces by territory (Jeff Cook) was always reported as not
 * doing so. Every source the report reads is a stub here.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

const MASTER = { id: "m1", name: "Jeff Cook Real Estate", status: "active", accountManager: "Amy", salesperson: null, plan: "Growth", onboardingDate: null, signupDate: null };
let territories: Array<{ person: string; covers: string[] }> = [];
mock.module("./tools-phase7.ts", {
  namedExports: {
    matchMasterClient: async () => ({ match: MASTER, candidates: [] }),
    clientRecordTool: async () => ({ status: "active", people: {} }),
    clientBillingTool: async () => null,
    clientIntroductionTool: async () => ({ whatIsSent: "the standard introduction", territories }),
  },
});
mock.module("./tools-phase2.ts", { namedExports: { campaignsForClientTool: async () => ({ campaigns: [] }), scrapeActivityTool: async () => ({ batches: [] }) } });
mock.module("./tools-phase5.ts", { namedExports: { sendingVolumeTool: async () => ({ weeks: [] }) } });
mock.module("./tools-phase8.ts", { namedExports: { campaignKpisTool: async () => ({}), clientSuccessTool: async () => ({ clients: [] }) } });
mock.module("@/lib/clients/campaign-portals", { namedExports: { campaignPortalView: async () => ({ portals: [] }) } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminSupabase: () => ({}) } });

const { clientReportTool } = await import("./tools-report.ts");

test("a client whose contacts cover places introduces by territory; one whose don't, doesn't", async () => {
  territories = [{ person: "Jeff", covers: ["Greenville"] }, { person: "Ann", covers: [] }];
  const by = await clientReportTool("Jeff Cook");
  assert.equal((by as { introductionSetup?: { byTerritory?: boolean } }).introductionSetup?.byTerritory, true);
  territories = [{ person: "Jeff", covers: [] }];
  const plain = await clientReportTool("Jeff Cook");
  assert.equal((plain as { introductionSetup?: { byTerritory?: boolean } }).introductionSetup?.byTerritory, false);
});
