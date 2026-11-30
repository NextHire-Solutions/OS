/*
 * A change sent with the staff cookie must come from the OS's own pages (30 Nov audit; w2-security M4, w2-money H1/M4).
 * The cookie is a parent-domain SameSite=Lax cookie, so any *.brokerstaffer.com page could POST to the OS in a
 * signed-in teammate's name — delete a client, change its status (and Stripe billing), send email, invite an admin.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

process.env.AUTH_SECRET = "test-secret-for-the-proxy-origin-tests";
delete process.env.OS_PUBLIC_URL;

const { mintSso } = await import("@/lib/bs-auth");
const { proxy } = await import("@/proxy");
const { crossSiteWrite } = await import("@/lib/http/own-origin");
const { NextRequest } = await import("next/server");

const admin = `bs_sso=${await mintSso(process.env.AUTH_SECRET!, {
  email: "admin@outreachify.io",
  grants: ["inbox", "portals", "clients", "analytics", "search", "onboarding", "roster", "campaigns", "inboxes", "tickets"] as never,
  ver: 1,
  ttlMs: 3600_000,
})}`;

async function ask(p: string, method: string, headers: Record<string, string>, cookie: string | null = admin): Promise<string> {
  const res = await proxy(new NextRequest(new URL(p, "https://os.brokerstaffer.com"), {
    method,
    headers: { ...(cookie ? { cookie } : {}), host: "os.brokerstaffer.com", ...headers },
  }));
  if (res.headers.get("x-middleware-next") === "1") return "open";
  return String(res.status);
}

const WRITES = [
  ["POST", "/api/workspace/clients/delete"],
  ["POST", "/api/workspace/clients/status"],
  ["POST", "/api/admin/users"],
  ["PATCH", "/api/admin/users"],
  ["POST", "/api/tools/master-inbox/threads/abc/reply"],
  ["POST", "/api/tools/analytics/campaigns/actions"],
  ["DELETE", "/api/tools/master-inbox/labels/abc"],
  ["PUT", "/api/workspace/clients/intro"],
] as const;

test("another brokerstaffer.com site can no longer change anything with a teammate's cookie", async () => {
  for (const [method, p] of WRITES) {
    for (const site of ["same-site", "cross-site"]) {
      assert.equal(await ask(p, method, { "sec-fetch-site": site, origin: "https://www.brokerstaffer.com", "content-type": "text/plain" }), "403", `${method} ${p} ${site}`);
    }
    // A browser without Fetch Metadata (Safari < 16.4): judged by its Origin.
    assert.equal(await ask(p, method, { origin: "https://www.brokerstaffer.com" }), "403", `${method} ${p} other origin`);
    assert.equal(await ask(p, method, { origin: "null" }), "403", `${method} ${p} null origin`);
  }
});

test("the OS's own pages, and non-browser callers, are let through exactly as before", async () => {
  for (const [method, p] of WRITES) {
    assert.equal(await ask(p, method, { "sec-fetch-site": "same-origin", origin: "https://os.brokerstaffer.com" }), "open", `${method} ${p}`);
    assert.equal(await ask(p, method, { origin: "https://os.brokerstaffer.com" }), "open", `${method} ${p} (old Safari)`);
    assert.equal(await ask(p, method, {}), "open", `${method} ${p} (a script: no Fetch Metadata, no Origin)`);
    // sendBeacon from the composer and file uploads carry no JSON type — still the OS's own.
    assert.equal(await ask(p, method, { "sec-fetch-site": "same-origin", "sec-fetch-mode": "no-cors", "content-type": "text/plain" }), "open", `${method} ${p} beacon`);
  }
});

test("reads are untouched: a link from another site still opens the OS", async () => {
  for (const p of ["/api/workspace/home", "/inbox/all-email", "/api/tools/master-inbox/portals"]) {
    assert.equal(await ask(p, "GET", { "sec-fetch-site": "cross-site" }), "open", p);
  }
});

test("machine and public routes keep their own checks: no session, so no change", async () => {
  const machine = [
    "/api/tools/master-inbox/webhooks/emailbison",
    "/api/tools/onboarding/webhooks/stripe",
    "/api/mcp",
    "/api/oauth/token",
    "/api/auth/logout",
    "/api/portal-signin/request",
  ];
  for (const p of machine) assert.equal(await ask(p, "POST", { "sec-fetch-site": "cross-site", origin: "https://example.org" }, null), "open", p);
  // The OAuth consent form keeps its own Origin rule (it accepts Origin "null" from its own page).
  assert.equal(await ask("/api/oauth/authorize", "POST", { origin: "null" }), "open");
  // A signed-in CLIENT on the new portal: its routes check Fetch Metadata themselves (crm-preview/data-guard.ts admit).
  assert.equal(await ask("/api/crm-preview/save", "POST", { "sec-fetch-site": "same-origin" }, "bs_portal=x"), "open");
});

test("crossSiteWrite: the rule on its own", () => {
  const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });
  const own = "https://os.brokerstaffer.com";
  assert.equal(crossSiteWrite("GET", h({ "sec-fetch-site": "cross-site" }), own), false);
  assert.equal(crossSiteWrite("POST", h({ "sec-fetch-site": "same-origin" }), own), false);
  assert.equal(crossSiteWrite("POST", h({ "sec-fetch-site": "none" }), own), false);
  assert.equal(crossSiteWrite("POST", h({ "sec-fetch-site": "same-site" }), own), true);
  assert.equal(crossSiteWrite("POST", h({}), own), false);
  assert.equal(crossSiteWrite("POST", h({ origin: own }), own), false);
  assert.equal(crossSiteWrite("POST", h({ origin: "http://localhost:3000", host: "localhost:3000" }), own), false, "local development");
  assert.equal(crossSiteWrite("POST", h({ origin: "https://portal.brokerstaffer.com", host: "os.brokerstaffer.com" }), own), true);
  assert.equal(crossSiteWrite("POST", h({ origin: "https://evil.example", "x-forwarded-host": "os.brokerstaffer.com", host: "localhost:8080" }), own), true);
  assert.equal(crossSiteWrite("DELETE", h({ origin: "null" }), own), true);
});
