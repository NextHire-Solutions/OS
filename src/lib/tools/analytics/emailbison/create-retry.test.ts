/*
 * A call that creates something is not sent twice after an answer that may
 * have come after EmailBison made it (a 5xx, a dropped connection) — a repeat
 * makes a second "Copy of …" draft or appends the emails a second time. A 429
 * is refused before anything is done, so that one is still sent again. Reads
 * keep their retries. Runs the real client against a scripted `fetch`.
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { EmailBisonClient, EmailBisonApiError } from "./client.ts";

type Answer = { status: number; body?: unknown; headers?: Record<string, string> } | "network";
const calls: string[] = [];
let script: Answer[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  calls.push(`${init?.method ?? "GET"} ${new URL(String(input)).pathname}`);
  const next = script.shift() ?? { status: 200, body: { data: {} } };
  if (next === "network") throw new TypeError("fetch failed: socket hang up");
  return new Response(JSON.stringify(next.body ?? { data: { id: 99 } }), {
    status: next.status,
    headers: { "content-type": "application/json", ...(next.headers ?? {}) },
  });
}) as typeof fetch;
mock.method(console, "warn", () => {});

const client = new EmailBisonClient({ baseUrl: "http://emailbison.test", apiKey: "k" });
const run = (answers: Answer[]) => {
  calls.length = 0;
  script = [...answers];
};

test("Duplicate after a 502: sent once, the error surfaces (no second 'Copy of …')", async () => {
  run([{ status: 502 }]);
  await assert.rejects(client.duplicateCampaign(55), (e: unknown) => e instanceof EmailBisonApiError && e.statusCode === 502);
  assert.deepEqual(calls, ["POST /api/campaigns/55/duplicate"]);
});

test("Duplicate after a dropped connection: sent once", async () => {
  run(["network"]);
  await assert.rejects(client.duplicateCampaign(55), /socket hang up/);
  assert.equal(calls.length, 1);
});

test("Appending emails after a 504: sent once (no emails appended twice)", async () => {
  run([{ status: 504 }]);
  await assert.rejects(client.createSequenceSteps(55, "Seq", [{ email_subject: "Hi", email_body: "x", wait_in_days: 1 }]));
  assert.deepEqual(calls, ["POST /api/campaigns/v1.1/55/sequence-steps"]);
});

test("createCampaign after a 500: sent once", async () => {
  run([{ status: 500 }]);
  await assert.rejects(client.createCampaign("New"));
  assert.equal(calls.length, 1);
});

test("a 429 on a create is sent again (EmailBison did nothing)", async () => {
  run([{ status: 429, headers: { "retry-after": "0" } }, { status: 200, body: { data: { id: 101 } } }]);
  const made = await client.duplicateCampaign(55);
  assert.equal(made.data?.id, 101);
  assert.equal(calls.length, 2);
});

test("retry:false still means never, even after a 429", async () => {
  run([{ status: 429, headers: { "retry-after": "0" } }]);
  await assert.rejects(client.duplicateCampaign(55, { retry: false }));
  assert.equal(calls.length, 1);
});

test("a read still retries a 502", async () => {
  run([{ status: 502, headers: { "retry-after": "0" } }, { status: 200, body: { data: { id: 55, name: "A" } } }]);
  const c = await client.getCampaign(55);
  assert.equal(c.name, "A");
  assert.equal(calls.length, 2);
});

test("Retry-After as an HTTP date is a wait, not NaN", async () => {
  run([{ status: 503, headers: { "retry-after": new Date(Date.now() - 1000).toUTCString() } }]);
  const err = await client.duplicateCampaign(55).catch((e: unknown) => e);
  assert.ok(err instanceof EmailBisonApiError);
  assert.equal(err.retryAfterMs, 0, "a date in the past waits 0 ms");
  run([{ status: 503, headers: { "retry-after": "soon" } }]);
  const err2 = await client.duplicateCampaign(55).catch((e: unknown) => e);
  assert.equal((err2 as EmailBisonApiError).retryAfterMs, undefined);
});
