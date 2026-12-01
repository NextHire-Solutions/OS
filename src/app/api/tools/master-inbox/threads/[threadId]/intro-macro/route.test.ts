import { test, mock } from "node:test";
import assert from "node:assert/strict";

// What the composer's Introduce button is told, through the real route and the
// real roster read, against an in-memory database.
const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

const WS = "ws1";
const ROW: Record<string, unknown> = {
  id: "c1", name: "FAST Real Estate", brokerage: "FAST Real Estate", mi_client_id: "mi1",
  contact_name: "Elias Astuto", contact_role: "Director of Sales", contact_email: "e@example.com",
  intro_subject: "Connecting you with #TEAMFAST | {{lead.name}}", relay_settings: null, pipeline_entry: null,
};
let columnExists = true;
const selected: string[] = [];
/** os_brokerage_relays on this conversation (1 Dec: an automatic introduction from Nicole blocks a second one). */
let relays: Array<Record<string, unknown>> | Error = [];

function from(table: string) {
  let asked = "";
  const answer = async () => {
    if (table === "threads") return { data: { id: "t1", workspace_id: WS, client_id: "mi1", source_provider: "emailbison", campaign_name: "FAST + East Bay" }, error: null };
    if (table === "clients") return { data: { id: "mi1", name: "FAST Real Estate" }, error: null };
    if (table === "labels") return { data: { id: "l1" }, error: null };
    if (table === "os_clients") {
      selected.push(asked);
      if (!columnExists && asked.includes("intro_subject")) return { data: null, error: { message: "column os_clients.intro_subject does not exist" } };
      return { data: columnExists ? ROW : { ...ROW, intro_subject: undefined }, error: null };
    }
    return { data: null, error: null };
  };
  const b = {
    select: (c?: string) => { asked = c ?? ""; return b; },
    eq: () => b, ilike: () => b, limit: () => b, in: () => b,
    maybeSingle: answer,
    // Awaited as a list: only the hand-off records are read that way here.
    then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
      if (table !== "os_brokerage_relays") return Promise.resolve({ data: null, error: null }).then(ok, bad);
      return (relays instanceof Error ? Promise.reject(relays) : Promise.resolve({ data: relays, error: null })).then(ok, bad);
    },
  };
  return b;
}

let GET: (r: Request, c: { params: Promise<{ threadId: string }> }) => Promise<Response>;
const ask = async () => (await (await GET(new Request("http://x/"), { params: Promise.resolve({ threadId: "t1" }) })).json()) as Record<string, unknown>;

test("setup", { skip }, async () => {
  const up = "../../../../../../../lib";
  mock.module(`${up}/auth/workspace`, { namedExports: { requireSession: async () => ({ activeWorkspace: { id: WS } }) } });
  mock.module(`${up}/supabase/admin`, { namedExports: { createAdminSupabase: () => ({ from }) } });
  mock.module(`${up}/clients/os-db`, { namedExports: { osTable: from } });
  mock.module(`${up}/tools/master-inbox/inbox/intro-sender`, { namedExports: { introSenderFor: async () => ({ email: "n@example.com", channelId: "ch1", problem: null }) } });
  mock.module(`${up}/tools/master-inbox/relay/settings`, { namedExports: { directHandoffReason: () => null } });
  ({ GET } = await import("./route"));
});

test("the button is told the client's own subject", { skip }, async () => {
  selected.length = 0;
  const body = await ask();
  assert.equal(body.available, true);
  assert.equal(body.subject, "Connecting you with #TEAMFAST | {{lead.name}}");
  assert.equal(body.brokerage, "FAST Real Estate");
  assert.ok(selected[0].includes("intro_subject"));
});

test("no subject of its own: told null, so it builds the standard one", { skip }, async () => {
  const saved = ROW.intro_subject;
  ROW.intro_subject = null;
  try {
    const body = await ask();
    assert.equal(body.available, true);
    assert.equal(body.subject, null);
  } finally {
    ROW.intro_subject = saved;
  }
});

test("the column not existing yet: the button still works, with the standard subject", { skip }, async () => {
  columnExists = false;
  try {
    const body = await ask();
    assert.equal(body.available, true);
    assert.equal(body.subject, null);
  } finally {
    columnExists = true;
  }
});

test("1 Dec: Nicole's automatic introduction already went on this conversation — the button says so instead of sending a second", { skip }, async () => {
  relays = [{ status: "sent", from_address: "nicole.c@brokerstaffer.com", sent_at: "2026-12-01T15:42:00.000Z", decided_at: "2026-12-01T15:41:00.000Z" }];
  const went = await ask();
  assert.equal(went.available, false);
  assert.match(String(went.reason), /^Nicole's automatic introduction already went on this conversation at /);
  assert.equal(went.autoIntroduced, true, "the composer refuses a second at Send on this flag");
  relays = [{ status: "sending", from_address: "nicole.c@brokerstaffer.com", sent_at: null, decided_at: new Date(Date.now() - 60_000).toISOString() }];
  assert.equal((await ask()).reason, "Nicole's automatic introduction is being sent on this conversation right now.");
  // No answer for over ten minutes: never finished by itself, so it no longer keeps the button off.
  relays = [{ status: "sending", from_address: "nicole.c@brokerstaffer.com", sent_at: null, decided_at: new Date(Date.now() - 11 * 60_000).toISOString() }];
  assert.equal((await ask()).available, true);
  // A hand-off (Postmark, pay per lead) is not an introduction from Nicole: the button is as ever.
  relays = [{ status: "sent", from_address: "agents@leads.brokerstaffer.com", sent_at: "2026-12-01T15:42:00.000Z" }];
  assert.equal((await ask()).available, true);
  // Nothing went, or the records can't be read: the button works.
  relays = [];
  assert.equal((await ask()).available, true);
  relays = new Error("os_brokerage_relays: timeout");
  assert.equal((await ask()).available, true);
  relays = [];
});
