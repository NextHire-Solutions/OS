/*
 * A change sent with the staff cookie comes only from the OS's own pages (30 Nov audit; found 23 Nov, w2-security M4).
 *
 * The staff cookie (bs_sso) is set on the parent domain with SameSite=Lax, so a page on ANY *.brokerstaffer.com site —
 * the WordPress www site, the client portal host, the standalone tools — is "same-site" and the browser sends the
 * cookie with its POSTs. Routes read bodies with request.json(), which parses a text/plain body too, so a "simple"
 * cross-origin POST from such a page could delete a client, change its status (and its Stripe billing), send email as
 * the company, or invite an admin, in a signed-in teammate's name. A handful of routes already refused that
 * (billing refund/cancel/email/usage, the portal sign-in list, Tickets, the OAuth consent); the proxy now does it for
 * every state-changing /api request that rides on the staff session — the same rule those routes use:
 *
 *   - a browser that sends Fetch Metadata: Sec-Fetch-Site must be "same-origin" ("none" — typed or bookmarked by the
 *     person themselves — is never another site's doing, so it passes too);
 *   - a browser that does not (Safari before 16.4): its Origin, which every browser sends on a POST, must be the OS's
 *     own — the public address, or the host the request was sent to;
 *   - no Fetch Metadata and no Origin: not a browser page at all (a script, curl, a server) — not a cross-site forgery,
 *     so it is let through, as before.
 *
 * Unlike the per-route helpers it does NOT require a JSON content type: sendBeacon (composer drafts) and file uploads
 * are the OS's own requests too, and Sec-Fetch-Site / Origin already tell them apart from another site's.
 *
 * Pure, Edge-safe, no imports.
 */

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The OS's public address — lib/mcp/oauth.ts publicOrigin(), written out here so the proxy stays import-free. */
export function ownPublicOrigin(env: Record<string, string | undefined> = process.env): string {
  return (env.OS_PUBLIC_URL ?? "https://os.brokerstaffer.com").replace(/\/+$/, "");
}

/** True when this is a state-changing request a browser sent from a page that is not the OS's own. */
export function crossSiteWrite(
  method: string,
  headers: { get(name: string): string | null },
  ownOrigin: string = ownPublicOrigin(),
): boolean {
  if (READS.has(method.toUpperCase())) return false;
  const site = headers.get("sec-fetch-site");
  if (site !== null) return site !== "same-origin" && site !== "none";
  const origin = headers.get("origin");
  if (origin === null) return false;
  if (origin === ownOrigin) return false;
  try {
    const host = headers.get("x-forwarded-host") ?? headers.get("host");
    return !host || new URL(origin).host !== host;
  } catch {
    // "null" (a sandboxed frame, a data: page) or garbage.
    return true;
  }
}
