/*
 * The AI labeller never applies Introduction (audit, 30 Nov): it announces the lead to the client, and only a person's
 * Introduce (or a delivered hand-off) labels it. The model and the AI settings are stand-ins; the database is fake.
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { configureFakeEnvironment, FakePostgrest } from "../test/fake-postgrest.ts";

configureFakeEnvironment("MASTER_INBOX_");
const db = new FakePostgrest();
globalThis.fetch = db.fetch as typeof fetch;
for (const m of ["log", "warn", "error", "info"] as const) mock.method(console, m, () => {});

let categorySet: string[] = [];
let answer = "Introduction";
const offered: string[][] = [];
mock.module("@/lib/tools/master-inbox/ai/config", {
  namedExports: {
    loadAiConfigWithKey: async () => ({ enabled: true, api_key: "k", provider: "openai", model: "m", relabel_ongoing: false, category_set: categorySet, use_custom_prompt: false, custom_prompt: null }),
  },
});
mock.module("@/lib/tools/master-inbox/ai/label", {
  namedExports: {
    DEFAULT_SYSTEM_PROMPT: "x",
    classifyReply: async (input: { candidateLabels: string[] }) => { offered.push(input.candidateLabels); return answer; },
  },
});

const { labelInboundMessage } = await import("./run.ts");

const WS = "00000000-0000-4000-8000-000000000001";

function seed() {
  db.reset();
  offered.length = 0;
  const [t] = db.seed("threads", [{ workspace_id: WS, status: "open" }]);
  db.seed("labels", [
    { workspace_id: WS, name: "Interested", sort_order: 1 },
    { workspace_id: WS, name: "Introduction", sort_order: 2 },
    { workspace_id: WS, name: "Unable to Categorize", sort_order: 3 },
  ]);
  db.seed("label_assignments", []);
  return t.id;
}
const run = (threadId: string) => labelInboundMessage({ workspaceId: WS, threadId, messageId: "m1", subject: "Re: hi", bodyText: "Sure, send me the intro", bodyHtml: null });

for (const set of [[], ["Interested", "Introduction"]]) {
  test(`Introduction is never offered nor applied (category_set ${JSON.stringify(set)})`, async () => {
    categorySet = set;
    answer = "Introduction";
    const t = seed();
    const r = await run(t);
    assert.ok(!offered[0].includes("Introduction"), `offered: ${offered[0].join(", ")}`);
    assert.deepEqual(r, { status: "labeled", label: "Unable to Categorize" }, "an answer naming it is no match");
    const intro = db.rows("labels").find((l) => l.name === "Introduction")!;
    assert.ok(!db.rows("label_assignments").some((a) => a.label_id === intro.id));
  });
}

test("every other label is still offered and applied", async () => {
  categorySet = [];
  answer = "Interested";
  const t = seed();
  assert.deepEqual(await run(t), { status: "labeled", label: "Interested" });
  assert.deepEqual(offered[0], ["Interested", "Unable to Categorize"]);
});
