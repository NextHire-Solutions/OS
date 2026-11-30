/*
 * The master list's cache keeps a slow load (audit 23 Nov, Roster M6). A cold load takes ~15 s (instrumentation.ts);
 * ttl.ts's default in-flight watchdog is 12 s, after which the entry (stale copy included) was dropped and the slow
 * load's answer never stored — the 4-minute warm-up recomputed and discarded it each time.
 */
import { mock, test } from "node:test";
import assert from "node:assert/strict";

const canMock = typeof mock.module === "function";
const skip = canMock ? false : "needs node --experimental-test-module-mocks --import ./scripts/alias-hooks.mjs";

const seen: Array<Record<string, unknown>> = [];
if (canMock) {
  mock.module("@/lib/tools/master-inbox/cache/ttl", {
    namedExports: { ttlCache: (fn: unknown, options: Record<string, unknown>) => { seen.push(options); return fn; } },
  });
  await import("./master-list.ts");
}

test("the master list's in-flight load is kept for longer than a cold load takes", { skip }, () => {
  const opts = seen.find((o) => o.shared === "master-client-list");
  assert.ok(opts, "the master list is cached");
  assert.ok(Number(opts!.inflightTimeoutMs) >= 60_000, `inflightTimeoutMs ${String(opts!.inflightTimeoutMs)}`);
});
