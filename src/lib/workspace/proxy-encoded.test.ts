/*
 * The proxy decides on the path Next ROUTES on (30 Nov audit; first found 23 Nov, w2-security H1).
 *
 * Next matches a static route on the percent-decoded path as well as the raw one (router-utils/filesystem.js, "check
 * decoded variant as well"), and matches a dynamic route on the raw path with its parameters decoded. The proxy read the
 * raw path only, so one encoded letter skipped every Team access switch it enforces:
 *   /api/tools/%6Daster-inbox/portals          every portal link, to someone with only Tickets;
 *   /api/tools/analytics/%63ampaigns/actions    pause/resume live campaigns with Campaign Analytics only;
 *   /api/tools/master-inbox/clients/<uuid, one hex digit encoded>   a portal's settings (its link, on/off) with only
 *                                               Master Inbox — the UUID test ran on the raw, still-encoded segment.
 *
 * The last test walks EVERY route file under src/app/api and, for a set of encodings of its address that Next still
 * routes to that same file (emulated with Next's own route matchers), requires the proxy to refuse every single-switch
 * session it refuses on the plain address.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

process.env.AUTH_SECRET = "test-secret-for-the-proxy-encoded-tests";

const { mintSso, ALL_TOOLS } = await import("@/lib/bs-auth");
const { proxy } = await import("@/proxy");
const { NextRequest } = await import("next/server");

const require = createRequire(import.meta.url);
const { getRouteRegex } = require("next/dist/shared/lib/router/utils/route-regex");
const { getRouteMatcher } = require("next/dist/shared/lib/router/utils/route-matcher");
const { getSortedRoutes } = require("next/dist/shared/lib/router/utils/sorted-routes");

const cookies = new Map<string, string>();
async function cookieFor(grants: string[]): Promise<string> {
  const key = grants.join(",");
  if (!cookies.has(key)) {
    cookies.set(key, `bs_sso=${await mintSso(process.env.AUTH_SECRET!, { email: "teammate@brokerstaffer.com", grants: grants as never, ver: 1, ttlMs: 3600_000 })}`);
  }
  return cookies.get(key)!;
}

async function ask(p: string, grants: string[] | null, method = "GET"): Promise<string> {
  const headers: Record<string, string> = {};
  if (grants) headers.cookie = await cookieFor(grants);
  const res = await proxy(new NextRequest(new URL(p, "https://os.brokerstaffer.com"), { method, headers }));
  if (res.headers.get("x-middleware-next") === "1") return "open";
  return String(res.status);
}

const UUID = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";

test("one encoded letter no longer skips the switch the plain address needs", async () => {
  // Plain addresses, as before.
  assert.equal(await ask("/api/tools/master-inbox/portals", ["tickets"]), "403");
  assert.equal(await ask("/api/tools/master-inbox/portals", ["portals"]), "open");
  // Encoded: the same answer.
  for (const p of [
    "/api/tools/%6Daster-inbox/portals",
    "/api/tools/master-inbox/%70ortals",
    "/api/tools/master%2Dinbox/portals",
    "/api/tools%2Fmaster-inbox%2Fportals",
    "/api/tools/master-inbox%2Fportals",
    "/api/tools/%61gent-search/search",
    "/api/tools/client%2Dhealth/clients",
  ]) {
    assert.equal(await ask(p, ["tickets"]), "403", p);
  }
  assert.equal(await ask("/api/tools/%6Daster-inbox/portals", ["portals"]), "open", "the right switch still opens it");
  // Writes that need Campaign Management.
  for (const p of ["/api/tools/analytics/%63ampaigns/actions", "/api/tools/analytics/campaigns%2Factions"]) {
    assert.equal(await ask(p, ["analytics"], "POST"), "403", p);
    assert.equal(await ask(p, ["campaigns"], "POST"), "open", p);
  }
});

test("a portal's settings route needs Client Portals however its id is written", async () => {
  const plain = `/api/tools/master-inbox/clients/${UUID}`;
  assert.equal(await ask(plain, ["inbox"], "PATCH"), "403");
  for (const p of [
    `/api/tools/master-inbox/clients/%33${UUID.slice(1)}`,
    `/api/tools/master-inbox/clients/${UUID.slice(0, -1)}%66`,
    `/api/tools/master-inbox/clients/${UUID}%20`,
    `/api/tools/master-inbox/clients/${UUID.toUpperCase()}`,
    `/api/tools/master-inbox/clients/not-a-uuid`,
    `/api/tools/master-inbox/clients/${UUID}/delete-plan`,
  ]) {
    assert.equal(await ask(p, ["inbox"], "PATCH"), "403", p);
    assert.equal(await ask(p, ["portals"], "PATCH"), "open", p);
  }
  // The inbox's own client routes stay on Master Inbox.
  for (const leaf of ["", "/status", "/intro-stats", "/intros", "/portals"]) {
    assert.equal(await ask(`/api/tools/master-inbox/clients${leaf}`, ["inbox"]), "open", leaf || "/clients");
  }
});

test("an address whose decoded form Next would read differently is refused outright", async () => {
  for (const p of [
    "/api/tools/onboarding/webhooks/x%2F..%2F..%2Fmaster-inbox%2Fportals",
    "/api/tools/onboarding/webhooks/%2E%2E%2F%2E%2E%2Fmaster-inbox%2Fportals",
    "/api/tools/master-inbox/portals%2F%2Fx",
    "/api/tools/master-inbox%5Cportals",
    "/api/tools/master-inbox/portals%00",
    "/api/tools/master-inbox/portals%E0%A4%A",
  ]) {
    assert.equal(await ask(p, null, "POST"), "400", p);
    assert.equal(await ask(p, ["tickets"], "POST"), "400", p);
  }
  // Public machine paths written plainly are untouched.
  assert.equal(await ask("/api/tools/onboarding/webhooks/typeform", null, "POST"), "open");
  assert.equal(await ask("/api/tools/master-inbox/webhooks/emailbison", null, "POST"), "open");
  assert.equal(await ask("/api/health", null), "open");
  // Without a session an encoded address is still 401, as before.
  assert.equal(await ask("/api/tools/%6Daster-inbox/portals", null), "401");
});

/* ---- Every route, every encoding Next still routes to it ---------------------------------------------------------- */

function routeFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name === "route.ts") out.push("/" + path.relative("src/app", path.dirname(full)).split(path.sep).join("/"));
    }
  };
  walk(dir);
  return out;
}

const ROUTES = routeFiles("src/app/api");
const STATIC = new Set(ROUTES.filter((r) => !r.includes("[")));
const DYNAMIC = getSortedRoutes(ROUTES.filter((r) => r.includes("["))).map((r: string) => ({ page: r, match: getRouteMatcher(getRouteRegex(r)) }));

/** Which route file Next runs for a raw path: a static route on the raw or the decoded path, else the first dynamic one. */
function nextRoutes(raw: string): string | null {
  if (STATIC.has(raw)) return raw;
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch { /* Next keeps the raw path */ }
  if (STATIC.has(decoded)) return decoded;
  for (const d of DYNAMIC) {
    try { if (d.match(raw)) return d.page; } catch { /* a parameter that does not decode: Next answers 400 */ }
  }
  return null;
}

const sample = (seg: string) => (seg.startsWith("[") ? (/id\]$/i.test(seg) ? UUID : "abc123") : seg);
const enc = (c: string) => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0");

/** The plain address and encodings of it: each segment's first and last character, and each separator. */
function variants(route: string): { plain: string; encoded: string[] } {
  const segs = route.split("/").filter(Boolean).map(sample);
  const plain = "/" + segs.join("/");
  const out = new Set<string>();
  segs.forEach((s, i) => {
    for (const at of [0, s.length - 1]) {
      const copy = [...segs];
      copy[i] = s.slice(0, at) + enc(s[at]) + s.slice(at + 1);
      out.add("/" + copy.join("/"));
    }
  });
  for (let i = 1; i < segs.length; i++) out.add("/" + segs.slice(0, i).join("/") + "%2F" + segs.slice(i).join("/"));
  return { plain, encoded: [...out] };
}

test("for every API route: no encoding Next still routes to it opens it to a switch the plain address refuses", async () => {
  const slips: string[] = [];
  let checked = 0;
  for (const route of ROUTES) {
    const { plain, encoded } = variants(route);
    assert.equal(nextRoutes(plain), route, `the emulated router finds ${route} at ${plain}`);
    for (const method of ["GET", "POST"]) {
      for (const tool of ALL_TOOLS) {
        if ((await ask(plain, [tool], method)) === "open") continue;
        for (const v of encoded) {
          if (nextRoutes(v) !== route) continue;
          checked++;
          if ((await ask(v, [tool], method)) === "open") slips.push(`${method} ${v} (${route}) opens to "${tool}"`);
        }
      }
    }
  }
  assert.ok(checked > 1000, `checked ${checked} encoded requests`);
  assert.deepEqual(slips, []);
});

test("every static route under master-inbox/clients is named in the portals rule, so a new one is placed on purpose", async () => {
  const { MASTER_INBOX_CLIENT_FEEDS } = await import("./tool-paths.ts");
  const dirs = fs.readdirSync("src/app/api/tools/master-inbox/clients", { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("["))
    .map((e) => e.name)
    .sort();
  assert.deepEqual([...MASTER_INBOX_CLIENT_FEEDS].sort(), dirs);
});

test("routedPath: plain addresses unchanged, encoded ones decoded, ambiguous ones refused", async () => {
  const { routedPath } = await import("@/lib/http/routed-path");
  assert.equal(routedPath("/api/tools/master-inbox/portals"), "/api/tools/master-inbox/portals");
  assert.equal(routedPath("/inbox/all-email/abc"), "/inbox/all-email/abc");
  assert.equal(routedPath("/api/tools/%6Daster-inbox/portals"), "/api/tools/master-inbox/portals");
  assert.equal(routedPath("/api/tools%2Fmaster-inbox"), "/api/tools/master-inbox");
  assert.equal(routedPath("/api/x/50%25"), "/api/x/50%", "a decoded % is just a character");
  assert.equal(routedPath("/a/b%2F"), "/a/b/", "a trailing slash adds no segment");
  for (const p of ["/a/%2e%2e/b", "/a/%2E/b", "/a%2F%2Fb", "/a%5Cb", "/a%0Ab", "/a%7F", "/a/%E0%A4%A", "/a/%zz", "/%2E%2E"]) {
    assert.equal(routedPath(p), null, p);
  }
});

/*
 * A Bearer header skipped the switch check on the cron routes even with a staff cookie (w2-security L1): someone with
 * only Tickets added `Authorization: Bearer x` and reached analytics sync/run, whose handler then fell back to the
 * session. The bearer opens the route only to a caller WITHOUT a staff session — a real scheduler has none.
 */
test("a made-up Bearer header no longer skips the switch check for a signed-in person", async () => {
  const send = async (grants: string[] | null, auth: string | null) => {
    const headers: Record<string, string> = {};
    if (grants) headers.cookie = await cookieFor(grants);
    if (auth) headers.authorization = auth;
    const res = await proxy(new NextRequest(new URL("/api/tools/analytics/sync/run?job=sync-senders", "https://os.brokerstaffer.com"), { method: "POST", headers }));
    return res.headers.get("x-middleware-next") === "1" ? "open" : String(res.status);
  };
  assert.equal(await send(["tickets"], "Bearer x"), "403");
  assert.equal(await send(["analytics"], "Bearer x"), "open", "the right switch, as without the header");
  assert.equal(await send(null, "Bearer cron-secret"), "open", "a scheduler: no session, its handler checks the secret");
  assert.equal(await send(null, null), "401");
});
