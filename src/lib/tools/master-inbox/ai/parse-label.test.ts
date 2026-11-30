/*
 * The AI labeller's reading of the model's answer (audit, 30 Nov): a decline must never read as "Interested".
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { parseLabel } from "./label.ts";

// The order labels.sort_order / category_set can give: "Interested" before "Not Interested".
const CANDIDATES = ["Interested", "Information Request", "Meetings Booked", "Not Interested", "Not Right Now", "Wrong Person", "Do Not Contact", "Cold-Leads", "Unable to Categorize"];

test("a decline in any dress is Not Interested, never Interested", () => {
  for (const raw of ["Not Interested.", "**Not Interested**", "Label: Not Interested", "Not interested - asked to stop", "`Not Interested`", "\"Not Interested\"!", "not-interested"]) {
    assert.equal(parseLabel(raw, CANDIDATES), "Not Interested", raw);
  }
});

test("exact and dressed answers still map; NONE and empty are null; a word inside another word is no match", () => {
  assert.equal(parseLabel("Interested", CANDIDATES), "Interested");
  assert.equal(parseLabel("Interested.", CANDIDATES), "Interested");
  assert.equal(parseLabel("**Meetings Booked**", CANDIDATES), "Meetings Booked");
  assert.equal(parseLabel("Do Not Contact.", CANDIDATES), "Do Not Contact");
  assert.equal(parseLabel("Cold-Leads", CANDIDATES), "Cold-Leads");
  assert.equal(parseLabel("cold leads", CANDIDATES), "Cold-Leads");
  assert.equal(parseLabel("NONE", CANDIDATES), null);
  assert.equal(parseLabel("None.", CANDIDATES), null);
  assert.equal(parseLabel("", CANDIDATES), null);
  assert.equal(parseLabel(undefined, CANDIDATES), null);
  assert.equal(parseLabel("Uninterested", CANDIDATES), null);
});
