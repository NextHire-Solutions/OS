/*
 * Where to land after a successful sign-in (login form) or a password change (Account): `?next=` comes straight from
 * the URL, so it is attacker-controlled, and only a path on the OS itself may be followed.
 *
 * Decided by parsing it the way the browser will, not by looking at its first characters (30 Nov audit): the old
 * check refused `//evil` and `/\evil` but not `/<tab>/evil` — the browser drops tabs and newlines from a URL before
 * reading it, so that became `//evil` and the sign-in page an open redirect. What is returned is the parsed path,
 * so the browser reads exactly what was checked.
 */
const BASE = "https://os.invalid";

export function safeNext(next: string | null | undefined): string {
  const raw = next ?? "";
  if (!raw.startsWith("/")) return "/";
  try {
    const u = new URL(raw, BASE);
    if (u.origin !== BASE) return "/";
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return "/";
  }
}
