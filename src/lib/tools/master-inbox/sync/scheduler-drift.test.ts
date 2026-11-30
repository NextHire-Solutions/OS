/*
 * The in-process cron's tick under timer drift (audit, 30 Nov; 23 Nov J13). setInterval(60s) drifts later on a busy
 * event loop; a tick that jumps from :04:59.9 to :06:00.1 must still run the :05 release of held replies.
 *
 * The two jobs are mocked and the clock is mocked: nothing is read or sent.
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

let released = 0;
let synced = 0;
mock.module("../portals/external-intros", { namedExports: { syncExternalIntros: async () => { synced += 1; return {}; } } });
mock.module("../ai/release", { namedExports: { releaseHeldReplies: async () => { released += 1; return {}; } } });

const { ensureCronScheduler } = await import("./scheduler.ts");
const KEY = Symbol.for("brokerstaffer-os.master-inbox.cron");
const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

test("a tick that drifts past a five-minute mark still runs that minute's release", async () => {
  mock.method(console, "log", () => {});
  mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.parse("2026-11-30T10:03:59.900Z") });
  process.env.MASTER_INBOX_CRON_ENABLED = "1";
  try {
    assert.equal(ensureCronScheduler(), "started");
    mock.timers.tick(60_000); // 10:04:59.9 — minute :04, nothing due
    await flush();
    assert.equal(released, 0);
    // The loop stalls: the next tick lands at 10:06:00.1, past the whole of minute :05.
    mock.timers.setTime(Date.parse("2026-11-30T10:05:00.100Z"));
    mock.timers.tick(60_000);
    await flush();
    assert.equal(released, 1, "the :05 release ran");
    mock.timers.tick(60_000); // 10:07:00.1 — nothing new is due
    await flush();
    assert.equal(released, 1);
    assert.equal(synced, 0);
  } finally {
    const s = (globalThis as Record<symbol, { timer: ReturnType<typeof setInterval> } | undefined>)[KEY];
    if (s) clearInterval(s.timer);
    delete (globalThis as Record<symbol, unknown>)[KEY];
    delete process.env.MASTER_INBOX_CRON_ENABLED;
    mock.timers.reset();
  }
});
