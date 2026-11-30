/*
 * A long chat (audit 23 Nov L10, re-checked 30 Nov): past 400 messages, reopening it must show — and the next question
 * must be answered with — its NEWEST messages, oldest first. Read ascending with a limit, it showed the first 400 and
 * never the latest question. os_assistant_* are in-memory fakes (fake-db.test-helper.ts).
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

import { FakeDb } from "./fake-db.test-helper.ts";

const os = new FakeDb();
mock.module("@/lib/clients/os-db", { namedExports: { osTable: (t: string) => os.client().from(t) } });
const { getChat } = await import("./store.ts");

test("a 450-message chat opens on its newest 400, in order, ending with the last answer", async () => {
  os.seed("os_assistant_chats", [{ id: "chat-1", user_email: "me@x.com", title: "Long", updated_at: "2026-11-30", deleted_at: null }]);
  os.seed("os_assistant_messages", Array.from({ length: 450 }, (_, i) => ({
    id: i + 1, chat_id: "chat-1", role: i % 2 ? "assistant" : "user", content: `m${i + 1}`, tool_calls: [], error: null,
    created_at: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString(),
  })));
  const c = await getChat("me@x.com", "chat-1");
  assert.ok(c);
  assert.equal(c.messages.length, 400);
  assert.equal(c.messages[0].content, "m51");
  assert.equal(c.messages.at(-1)?.content, "m450");
  assert.equal(await getChat("someone@else.com", "chat-1"), null, "still only the owner's");
});
