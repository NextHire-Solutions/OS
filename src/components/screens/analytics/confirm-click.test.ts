import { test } from "node:test";
import assert from "node:assert/strict";

import { CONFIRM_SETTLE_MS, confirmsNow } from "./confirm-click.ts";

test("not armed: a click arms, never confirms", () => {
  assert.equal(confirmsNow({ armedAt: null, now: 10_000, detail: 1 }), false);
});

test("the second half of a double-click never confirms (Resume, Launch, Delete step...)", () => {
  // The browser numbers the clicks of a double-click 1 and 2 (event.detail).
  assert.equal(confirmsNow({ armedAt: 10_000, now: 10_120, detail: 2 }), false);
  assert.equal(confirmsNow({ armedAt: 10_000, now: 10_900, detail: 2 }), false, "even a slow one the OS still counts as a double");
});

test("two quick single clicks before the caption could be read: not yet", () => {
  assert.equal(confirmsNow({ armedAt: 10_000, now: 10_000 + CONFIRM_SETTLE_MS - 1, detail: 1 }), false);
});

test("a deliberate second click after the caption showed confirms", () => {
  assert.equal(confirmsNow({ armedAt: 10_000, now: 10_000 + CONFIRM_SETTLE_MS, detail: 1 }), true);
  assert.equal(confirmsNow({ armedAt: 10_000, now: 13_000, detail: 1 }), true);
});

test("a keyboard press (detail 0) after the caption showed confirms", () => {
  assert.equal(confirmsNow({ armedAt: 10_000, now: 11_000, detail: 0 }), true);
});
