/*
 * recent_replies for one client with a label (audit 23 Nov M5, re-checked 30 Nov): the client's own labelled replies,
 * however old — not the client's share of the business's newest 400 labels (about six days of them), which answered
 * "No replies match that label" for a client whose last Interested reply was a week old. Master Inbox is an in-memory
 * fake (fake-db.test-helper.ts).
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { FakeDb } from "./fake-db.test-helper.ts";

const mi = new FakeDb();
const none = new FakeDb();
mock.module("@/lib/supabase/admin", { namedExports: { createAdminSupabase: () => mi.client() } });
mock.module("@/lib/tools/analytics/supabase", { namedExports: { getAnalyticsSupabase: () => none.client(), analyticsTeamId: () => 2 } });
mock.module("@/lib/tools/client-health/supabase", { namedExports: { getSupabase: () => none.client() } });
mock.module("@/lib/tools/analytics/instantly-switch", { namedExports: { instantlyRead: async () => ({ data: [], error: null }) } });
mock.module("./identity.ts", { namedExports: { findClient: async (q: string) => ({ match: q === "Homebase" ? { id: "c-home", name: "Homebase" } : null, candidates: [] }) } });

const { recentRepliesTool } = await import("./tools-phase4.ts");

test("a client's Interested reply from a week ago is found, though 500 newer Interested labels belong to others", async () => {
  mi.seed("threads", [
    { id: "home-1", client_id: "c-home", updated_at: "2026-11-22T10:00:00Z" },
    { id: "home-2", client_id: "c-home", updated_at: "2026-11-21T10:00:00Z" },
    ...Array.from({ length: 500 }, (_, i) => ({ id: `other-${i}`, client_id: "c-other", updated_at: "2026-11-29T10:00:00Z" })),
  ]);
  mi.seed("v_reply_labels", [
    { thread_id: "home-1", label_name: "Interested", labelled_at: "2026-11-22T10:00:00Z" },
    { thread_id: "home-2", label_name: "Not Interested", labelled_at: "2026-11-21T10:00:00Z" },
    ...Array.from({ length: 500 }, (_, i) => ({ thread_id: `other-${i}`, label_name: "Interested", labelled_at: `2026-11-29T${String(i % 24).padStart(2, "0")}:00:00Z` })),
  ]);
  mi.seed("messages", [
    { thread_id: "home-1", direction: "inbound", sender: "lead@x.com", subject: "Re: hi", body_text: "Yes, call me", sent_at: "2026-11-22T09:00:00Z" },
    { thread_id: "home-2", direction: "inbound", sender: "no@x.com", subject: "Re: hi", body_text: "No thanks", sent_at: "2026-11-21T09:00:00Z" },
  ]);
  const r = await recentRepliesTool({ client: "Homebase", label: "Interested" });
  assert.ok("replies" in r && r.replies?.length === 1, JSON.stringify(r));
  if (!("replies" in r) || !r.replies) return;
  assert.equal(r.replies[0].thread_id, "home-1");
});

test("Master Inbox unreadable: said so, never 'this client has no threads'", async () => {
  mi.failing.add("threads");
  const r = await recentRepliesTool({ client: "Homebase" });
  mi.failing.delete("threads");
  assert.ok("error" in r && /could not be read/.test(String(r.error)), JSON.stringify(r));
});
