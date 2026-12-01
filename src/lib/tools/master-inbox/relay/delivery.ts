/*
 * Which of the two reaches the client (1 Dec): on pay per lead the hand-off, every other client the introduction from
 * Nicole (introduction.ts) — and the server's own switch for introductions. Only gate.ts underneath, so a route that
 * just needs to know which a record is (the Introduce button's) brings nothing else with it.
 */

import { isRelayAddress, type Env } from "./gate.ts";

export type Delivery = "handoff" | "introduction";

/** Pay per lead: the hand-off. Everyone else: the introduction from Nicole. */
export function deliveryOf(perLead: boolean): Delivery {
  return perLead ? "handoff" : "introduction";
}

/**
 * Which one a stored record is, from who it is From. A hand-off can only ever be From an address on the relay's own
 * domain (gate.ts fromAddress refuses anything else); an introduction is From Nicole. Null: nothing prepared yet.
 */
export function storedDelivery(fromAddress: unknown): Delivery | null {
  const a = typeof fromAddress === "string" ? fromAddress.trim() : "";
  if (!a) return null;
  return isRelayAddress(a) ? "handoff" : "introduction";
}

/*
 * The server's own lock for introductions, like OS_BROKERAGE_RELAY_LIVE_SEND for the hand-off: exactly "1", or nothing
 * is sent, whatever the page says. Checked by the relay before it decides "live" and again inside the transport.
 */
export const INTRO_LIVE_SEND_ENV = "OS_AUTO_INTRO_LIVE_SEND";

export function introLiveSendAllowed(env: Env = process.env): boolean {
  return env[INTRO_LIVE_SEND_ENV]?.trim() === "1";
}
