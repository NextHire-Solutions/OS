import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate } from "./derive.ts";

test("all up: the line does not repeat itself", () => {
  const r = aggregate(["up", "up", "up", "up"]);
  assert.equal(r.headline, "All systems operational");
  assert.equal(r.breakdown, "4 tools");
});

test("up with an unknown keeps the breakdown", () => {
  const r = aggregate(["up", "up", "unknown"]);
  assert.equal(r.headline, "All systems operational");
  assert.equal(r.breakdown, "2 operational · 1 unknown");
});

test("one down leads", () => {
  const r = aggregate(["up", "down", "up"]);
  assert.equal(r.headline, "1 tool is down");
  assert.equal(r.breakdown, "2 operational · 1 down");
});
