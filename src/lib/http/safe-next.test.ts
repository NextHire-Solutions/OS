/*
 * Where to land after signing in: only a path on the OS itself (30 Nov audit; w2-security L2). The check was
 * "starts with / but not // or /\", and the browser removes tabs and newlines from a URL before reading it, so
 * /login?next=%2F%09%2Fexample.org went to example.org after a real sign-in — a phishing step.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { safeNext } from "./safe-next.ts";

test("a path on the OS is followed as it is", () => {
  for (const p of ["/", "/inbox/all-email", "/roster?client=abc&view=health", "/portals#x", "/account?first=1"]) assert.equal(safeNext(p), p);
});

test("anything that would leave the OS lands on Home", () => {
  for (const p of ["//example.org", "/\\example.org", "/\t/example.org", "/\n/example.org", "/\r\n/example.org", "\t//example.org",
    "https://example.org", "javascript:alert(1)", "example.org", "", null, undefined, "/\\/example.org", "/ /example.org/".replace(" ", "\t")]) {
    assert.equal(safeNext(p as string), "/", JSON.stringify(p));
  }
});

test("what is returned is what the browser will read: resolving it again stays on the OS", () => {
  for (const p of ["/a\tb", "/x/../y", "/%2F%2Fexample.org"]) {
    const out = safeNext(p);
    assert.equal(new URL(out, "https://os.brokerstaffer.com").origin, "https://os.brokerstaffer.com", p);
  }
});
