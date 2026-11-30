/*
 * The path Next ROUTES a request on — what the proxy must decide on (30 Nov audit; found 23 Nov, w2-security H1).
 *
 * The proxy is handed the address as the browser sent it, still percent-encoded. Next's router matches a static route
 * on that address AND on its decoded form (next/dist/server/lib/router-utils/filesystem.js, "check decoded variant as
 * well"), and matches a dynamic route on the raw form with its parameters decoded. So `/api/tools/%6Daster-inbox/portals`
 * runs the portals route while the proxy, reading "%6Daster-inbox", saw no tool at all and enforced no switch.
 *
 * The proxy therefore checks the switches for BOTH forms (each must be satisfied), and refuses outright an address
 * whose decoded form carries structure the raw form hid: an encoded `.`/`..` segment, a doubled slash, a backslash, a
 * control character — or an escape that does not decode. A browser never sends any of these for a real page or route
 * (raw `//` and `\` are redirected by Next before the proxy runs, raw `..` is resolved by the URL parser), so only a
 * hand-made request meets the refusal.
 *
 * Pure, Edge-safe, no imports: unit-tested in proxy-encoded.test.ts against Next's own route matchers.
 */

/** Characters no route address legitimately contains once decoded. */
const CONTROL = /[\u0000-\u001f\u007f\\]/;
/** A `.` or `..` segment, or an empty segment inside the path. */
const DOT_OR_EMPTY_SEGMENT = /(^|\/)\.{1,2}(\/|$)|\/\//;

/**
 * The decoded address Next routes on, or null when the request must be refused (it would not decode, or decoding
 * changes its shape in a way the proxy and the router could read differently).
 */
export function routedPath(pathname: string): string | null {
  if (!pathname.includes("%")) return pathname;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (CONTROL.test(decoded) || DOT_OR_EMPTY_SEGMENT.test(decoded)) return null;
  return decoded;
}
