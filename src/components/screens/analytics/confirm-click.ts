/*
 * The rule behind ConfirmButton's second click (toast.tsx), kept apart so it can be tested without a browser.
 *
 * A double-click is two clicks: the first armed the button, React re-rendered between them, and the second confirmed —
 * so Resume, Launch, Archive, Duplicate, Delete step and Remove unsupported servers all went through on one
 * double-click, with the armed caption never seen (audit 23 Nov, M5). A second click counts only when it is its own
 * click (not the second half of a double-click) and comes after the caption has been on screen for a moment.
 */

/** How long the armed caption is shown before a second click can confirm it. */
export const CONFIRM_SETTLE_MS = 500;

export function confirmsNow(o: { armedAt: number | null; now: number; detail: number }): boolean {
  if (o.armedAt === null) return false;
  if (o.detail > 1) return false;
  return o.now - o.armedAt >= CONFIRM_SETTLE_MS;
}
