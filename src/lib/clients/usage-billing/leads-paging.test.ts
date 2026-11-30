/*
 * Pay per lead's lead count against a database that answers at most a few rows at once (PostgREST's max-rows, 1,000
 * live): every read it bills from must be whole (audit 30 Nov).
 *
 *   - a lead a person corrected to a 'no' label is never billed, however many labels every workspace has between them
 *     (the labels read was one unpaged request: a 'no' label past the first page read as no correction);
 *   - a campaign route past the first page still decides whose portal is whose (os_campaign_portals was unpaged).
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "../../tools/master-inbox/test/fake-postgrest.ts";

configureFakeEnvironment("MASTER_INBOX_");
const db = new FakePostgrest();
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => db.fetch(input as never, init as never)) as typeof fetch;
for (const m of ["log", "warn", "error", "info"] as const) mock.method(console, m, () => {});

const { interestedLeads, portalsOf } = await import("./leads.ts");

const ACME = "20000000-0000-4000-8000-000000000001";
const OTHER = "20000000-0000-4000-8000-000000000002";
const BOSTON = "10000000-0000-4000-8000-000000000001";
const SHARED = "10000000-0000-4000-8000-000000000002";
const WEEK = { start: "2026-10-05", end: "2026-10-12" };

function seed() {
  db.reset();
  db.seed("os_clients", [{ id: ACME, name: "Acme Realty", aliases: [], status: "active", mi_client_id: BOSTON }]);
  db.seed("clients", [{ id: BOSTON, name: "Acme Boston", slug: "acme-boston", aliases: [] }]);
  db.seed("os_campaign_portals", []);
  db.seed("os_cap_held_leads", []);
  db.seed("os_brokerage_relays", []);
  // Other workspaces' labels first: the 'no' label is the last of five.
  db.seed("labels", [
    { id: "lab-int", name: "Interested" },
    { id: "lab-x1", name: "Follow Up" },
    { id: "lab-x2", name: "Out of Office" },
    { id: "lab-x3", name: "Introduction" },
    { id: "lab-no", name: "Not Interested" },
  ]);
  db.seed("leads", [
    { id: "l1", email: "corrected@x.test", full_name: "Corrected Lead" },
    { id: "l2", email: "real@x.test", full_name: "Real Lead" },
  ]);
  db.seed("threads", [
    { id: "t1", client_id: BOSTON, lead_id: "l1", status: "open" },
    { id: "t2", client_id: BOSTON, lead_id: "l2", status: "open" },
  ]);
  // Both marked Interested in the week; t1 then corrected by a person to "Not Interested" (its label now).
  db.seed("label_assignments", [
    { label_id: "lab-no", target_type: "thread", target_id: "t1", assigned_at: "2026-10-07T16:00:00.000Z" },
    { label_id: "lab-int", target_type: "thread", target_id: "t2", assigned_at: "2026-10-08T15:00:00.000Z" },
  ]);
  db.seed("label_history", [
    { id: 1, thread_id: "t1", label_id: "lab-int", label_name: "Interested", assigned_at: "2026-10-06T15:00:00.000Z", client_id: BOSTON, lead_id: "l1" },
    { id: 2, thread_id: "t1", label_id: "lab-no", label_name: "Not Interested", assigned_at: "2026-10-07T16:00:00.000Z", client_id: BOSTON, lead_id: "l1" },
    { id: 3, thread_id: "t2", label_id: "lab-int", label_name: "Interested", assigned_at: "2026-10-08T15:00:00.000Z", client_id: BOSTON, lead_id: "l2" },
  ]);
}

test("a lead corrected to a 'no' label is not billed, even when the labels run past one page", async () => {
  seed();
  db.pageLimit = 3;
  const leads = await interestedLeads(ACME, WEEK.start, WEEK.end);
  assert.deepEqual(leads.map((l) => l.key), ["real@x.test"], "only the lead nobody corrected");
});

test("control: with no page limit the corrected lead is left out too", async () => {
  seed();
  const leads = await interestedLeads(ACME, WEEK.start, WEEK.end);
  assert.deepEqual(leads.map((l) => l.key), ["real@x.test"]);
});

test("a campaign route past the first page still decides whose portal it is", async () => {
  seed();
  // SHARED has no linked client; Acme reaches it only through a campaign route, the third route of three.
  db.seed("os_clients", [
    { id: ACME, name: "Acme Realty", aliases: [], status: "active", mi_client_id: BOSTON },
    { id: OTHER, name: "Other Co", aliases: [], status: "active", mi_client_id: null },
  ]);
  db.seed("clients", [
    { id: BOSTON, name: "Acme Boston", slug: "acme-boston", aliases: [] },
    { id: SHARED, name: "Shared Desk", slug: "shared-desk", aliases: [] },
  ]);
  // A thousand routes of Other Co's first (as PostgREST's 1,000-row answer would hold), then Acme's to the shared desk.
  db.seed("os_campaign_portals", [
    ...Array.from({ length: 1000 }, (_, i) => ({ platform: "bison", campaign_id: String(i).padStart(4, "0"), os_client_id: OTHER, mi_client_id: BOSTON })),
    { platform: "bison", campaign_id: "9999", os_client_id: ACME, mi_client_id: SHARED },
  ]);
  db.pageLimit = 1000;
  assert.deepEqual((await portalsOf(ACME)).sort(), [BOSTON, SHARED].sort());
});
