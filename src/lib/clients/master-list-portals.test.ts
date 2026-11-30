/*
 * The master list's per-client Master Inbox rows — what its portal count, introductions, team, agents and DNC are summed
 * over (audit 23 Nov, Roster M4). By name only (people.ts portalsFor), a client renamed in the OS — which never renames
 * Master Inbox — matched nothing: 0 introductions and 0 agents shown as facts, while its Portal button (link-first since
 * 24 Nov) still opened the portal. And a spelling shared with another client's linked portal counted it twice.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ownPortalRows } from "./portal-links.ts";
import { portalsFor } from "./people.ts";

const row = (id: string, name: string) => ({ id, name, portal_enabled: true });

test("renamed in the OS: its linked row is still its own (where name matching found nothing)", () => {
  const rows = [row("mi-1", "Acme Realty"), row("mi-x", "Somebody Else")];
  const client = { name: "Acme Group", aliases: [] as string[], miClientId: "mi-1" };
  assert.deepEqual(portalsFor(client, rows), [], "the old rule: nothing");
  assert.deepEqual(ownPortalRows(client, rows, new Set()).map((r) => r.id), ["mi-1"]);
});

test("a second market by spelling counts; a row another client is linked to never does", () => {
  const rows = [row("mine", "Acme"), row("second", "Acme Florida"), row("theirs", "Acme Texas")];
  const client = { name: "Acme", aliases: ["Acme Florida", "Acme Texas"], miClientId: "mine" };
  assert.deepEqual(ownPortalRows(client, rows, new Set(["theirs"])).map((r) => r.id), ["mine", "second"]);
});

test("no link and no matching name: nothing; each row once", () => {
  assert.deepEqual(ownPortalRows({ name: "Nobody", miClientId: null }, [row("a", "Acme")], new Set()), []);
  assert.deepEqual(ownPortalRows({ name: "Acme", aliases: ["acme"], miClientId: "a" }, [row("a", "Acme"), row("a", "Acme")], new Set()).length, 1);
});

test("the master list sums its counts over ownPortalRows, not name-only portalsFor", () => {
  const src = readFileSync(new URL("./master-list.ts", import.meta.url), "utf8");
  assert.match(src, /const mine = portals \? ownPortalRows\(/);
  assert.doesNotMatch(src, /portalsFor\(c, portals\)/);
});
