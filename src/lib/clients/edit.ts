import "server-only";

import { updateAnalyticsClient } from "./analytics-direct";
import { osTable } from "./os-db";
import { syncIntroTemplate } from "./intro-template-sync";
import { setClientProfile } from "./client-profile";
import { isEmail, normalizeWebUrl } from "./profile-rules";
import { readIntroOverride } from "./intro-override";
import { MAX_INTRO_CONTACTS, MAX_TERRITORIES, moreContactsFrom, territoriesFrom } from "@/lib/tools/master-inbox/inbox/intro-macro";
import { CLIENT_STATUSES, type ClientStatus } from "./client-status";
import { updateClientRow } from "@/lib/tools/client-health/clientWrites";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { planInboxAliases, type InboxRow } from "./inbox-aliases";
import { getSupabase as getClientHealthDb } from "@/lib/tools/client-health/supabase";
import { decideStripeLink, stripeIdErrors, type StripeLookup } from "./stripe-link";
import { planDatabasePeople, writeDatabasePeople } from "./people-sync";
import type { Resolution } from "./people-link";
import { stripeKey } from "@/lib/tools/onboarding/stripe";
import { listTeamMembers, resolveAccountManager } from "@/lib/identity/team-directory";
import { matchTeamMember } from "@/lib/identity/team-match";
import { joinManagers, splitManagers } from "@/lib/identity/team-match";
import { listSalespeople, resolveSalesperson } from "@/lib/identity/salespeople";
import { setClientDates } from "./client-dates";

/**
 * Ask Stripe who owns a subscription. A read — this never changes anything.
 *
 * Distinguishes "Stripe says there is no such subscription" (404) from "Stripe
 * could not be asked" (no key, network, 5xx), because decideStripeLink treats
 * them differently and the person reading the error needs to know which.
 */
async function lookupSubscription(id: string): Promise<StripeLookup> {
  let key: string;
  try {
    key = stripeKey();
  } catch (e) {
    return { unreachable: true, reason: e instanceof Error ? e.message : "no Stripe key" };
  }
  try {
    const res = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) return { found: false };
    if (!res.ok) return { unreachable: true, reason: `HTTP ${res.status}` };
    const body = (await res.json().catch(() => null)) as { customer?: unknown } | null;
    // `customer` is a string id unless the request expands it; handle both.
    const c = body?.customer;
    const customer = typeof c === "string" ? c : (c as { id?: string } | null)?.id;
    if (!customer) return { unreachable: true, reason: "Stripe returned no customer" };
    return { found: true, customer };
  } catch (e) {
    return { unreachable: true, reason: e instanceof Error ? e.message : "request failed" };
  }
}

/*
 * Editing a client from the workspace.
 *
 * ---------------------------------------------------------------------------
 * WHAT CAN BE EDITED, AND WHERE IT LANDS
 *
 *   aliases         os_clients + Analytics + Client Health + Master Inbox
 *                   the spellings the matchers use; ALL FOUR match by name
 *   plan            Client Health            billing tier
 *   weeklyTarget    Client Health            introductions promised per week
 *   startDate       Client Health            drives the movement table
 *   monthlyTarget   Client Health            introductions promised per month
 *   timezone        Client Health            IANA zone; drives scheduling
 *   billing*        Client Health            anchor date and interval
 *   status          os_clients               onboarding / active / paused / churned
 *   notes           os_clients               ours alone
 *   accountManager  os_clients               §6 field, recorded nowhere before
 *   salesperson     os_clients               §6 field
 *   sender          os_clients               §6 field
 *   market/mls/area os_clients               §6 fields
 *
 * ---------------------------------------------------------------------------
 * HOW THE CLIENT HEALTH LEG WRITES
 *
 * Through `clientWrites.ts` — the same `updateClientRow` the Client Health
 * screens use — straight into that tool's database. It used to PATCH the live
 * tool's /api/clients with a cookie derived from the dashboard password, and
 * that route had a trap: it assigned name / plan / weekly_target / start_date
 * / instantly_campaign_ids UNCONDITIONALLY, so a partial body cleared the
 * campaign links, and every write here had to read the row first and re-send
 * all five fields in full.
 *
 * `updateClientRow` has no such trap. Its `updateValues` applies only the keys
 * that are present, so `{ id, plan }` changes the plan and nothing else. The
 * read-then-resend is therefore gone, and with it the dependency on the live
 * tool and on CLIENT_HEALTH_URL / CLIENT_HEALTH_DASHBOARD_PASSWORD. One
 * validation path for every client write this workspace makes.
 *
 * ---------------------------------------------------------------------------
 * WHAT CANNOT BE EDITED FROM HERE
 *
 * Master Inbox's name and aliases. Its PATCH requires a signed-in browser
 * session, exactly like its DELETE, so the workspace cannot call it — and its
 * tables are off-limits to the guarded client by design. A rename there also
 * rewrites `slug`, which is the prefix of the live portal token's URL path.
 * Renaming is offered as the OS's DISPLAY name only, and the note on screen
 * says so.
 */

export const PLANS = ["minimum", "production", "partner"] as const;
export const BILLING_INTERVALS = ["biweekly", "28-days", "monthly", "custom"] as const;

export interface ClientEdit {
  name?: string;
  aliases?: string[];
  status?: ClientStatus;
  notes?: string | null;
  /*
   * The introduction details. Stored on the OS record and used by the
   * composer's Introduce button; changing any of them also re-renders the
   * client's stored "Intro Macro - <name>" reply template so the Templates
   * picker never shows a stale version. An empty string clears the field.
   */
  contactName?: string | null;
  contactRole?: string | null;
  contactEmail?: string | null;
  /*
   * The second and third people to introduce an agent to. Each is all-or-
   * nothing: a name and a role together, optionally an address. Clearing the
   * name and the role removes that person from the sentence.
   */
  contact2Name?: string | null;
  contact2Role?: string | null;
  contact2Email?: string | null;
  contact3Name?: string | null;
  contact3Role?: string | null;
  contact3Email?: string | null;
  /**
   * People 4 and up (os_clients.more_contacts, 0028), in order. The whole
   * list is replaced; [] removes them all. Each needs a name and a role.
   */
  moreContacts?: Array<{ name: string | null; role: string | null; email: string | null; territories?: string[] | null }> | null;
  /**
   * The places people 1-3 cover (os_clients.contact_territories, 0029); people
   * 4+ carry theirs in `moreContacts`. A lead is introduced to the people whose
   * territory appears in its campaign name — see routeIntro. [] clears.
   */
  contactTerritories?: string[] | null;
  contact2Territories?: string[] | null;
  contact3Territories?: string[] | null;
  /*
   * The §6 master-record fields (migration 0015). Recorded here because the
   * OS is the master record and because, before this, there was nowhere in
   * any tool to record them: Account Manager was set for 0 clients of 46.
   *
   * A blank string clears the field, exactly like the contact slots above.
   */
  accountManager?: string | null;
  salesperson?: string | null;
  sender?: string | null;
  /*
   * NOT market / mls / area. Those were 0015's single-value columns; a client
   * covers several markets, so they moved to os_client_markets (migration
   * 0017) and are edited through /api/workspace/clients/markets. Accepting them
   * here would keep a second, dead write path open — writing columns nothing
   * reads any more.
   */
  /*
   * Stripe (migration 0016). Checked against Stripe before saving — see
   * stripe-link.ts: the billing leg acts on this subscription, in live mode.
   * Leave the customer blank and it is taken from the subscription.
   */
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  brokerage?: string | null;
  plan?: (typeof PLANS)[number];
  weeklyTarget?: number;
  startDate?: string | null;
  /** §6 Onboarding date, entered on the record (os_clients.onboarding_date, 0023). */
  onboardingDate?: string | null;
  /** §12 Churn date, entered on the record (os_clients.churn_date, 0023). */
  churnDate?: string | null;
  /** §12 Pause date, entered for a pause the status history lacks (os_clients.pause_date, 0032). */
  pauseDate?: string | null;
  /*
   * Profile (0027, Eddy 1 Oct). Sign up date overrides Stripe's customer-
   * created day; the web addresses are stored as https URLs. Blank clears.
   */
  signupDate?: string | null;
  website?: string | null;
  zillowUrl?: string | null;
  pocName?: string | null;
  pocEmail?: string | null;
  billingInterval?: (typeof BILLING_INTERVALS)[number];
  billingAnchorDate?: string | null;
  /** Introductions promised per month. §6 field; Client Health owns the column. */
  monthlyTarget?: number;
  /**
   * The client's IANA time zone, e.g. "America/New_York". Blank clears it.
   *
   * §6 lists it and §7 makes it a master-record field. Client Health holds the
   * column (`time_zone`) and it was editable only there, which is exactly the
   * "you have to know which tool owns it" problem §4 describes.
   */
  timezone?: string | null;
}

export interface EditResult {
  updated: string[];
  failed: { what: string; error: string }[];
  /** Things the workspace deliberately did not change, and why. */
  untouched: string[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface Row {
  id: string;
  name: string;
  an_client_id: string | null;
  ch_client_id: string | null;
  mi_client_id: string | null;
  orch_client_id: string | null;
  contact_name: string | null;
  contact_role: string | null;
  contact_email: string | null;
  contact2_name: string | null;
  contact2_role: string | null;
  contact2_email: string | null;
  contact3_name: string | null;
  contact3_role: string | null;
  contact3_email: string | null;
  brokerage: string | null;
}

/** Every field that makes up the introduction macro. */
const INTRO_KEYS = [
  "contactName", "contactRole", "contactEmail",
  "contact2Name", "contact2Role", "contact2Email",
  "contact3Name", "contact3Role", "contact3Email",
  "brokerage", "moreContacts",
] as const;

/** The three contact slots, so validation and saving can walk them. */
const CONTACT_SLOTS = [
  { ord: "First",  name: "contactName",  role: "contactRole",  email: "contactEmail",
    col: { name: "contact_name",  role: "contact_role",  email: "contact_email"  } },
  { ord: "Second", name: "contact2Name", role: "contact2Role", email: "contact2Email",
    col: { name: "contact2_name", role: "contact2_role", email: "contact2_email" } },
  { ord: "Third",  name: "contact3Name", role: "contact3Role", email: "contact3Email",
    col: { name: "contact3_name", role: "contact3_role", email: "contact3_email" } },
] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEdit(edit: ClientEdit): string[] {
  const errors: string[] = [];
  if (edit.name !== undefined && !edit.name.trim()) errors.push("Name cannot be empty.");
  if (edit.name !== undefined && edit.name.length > 80) {
    errors.push(`Name is ${edit.name.length} characters; Master Inbox allows 80.`);
  }
  if (edit.aliases && edit.aliases.length > 20) errors.push("At most 20 aliases.");
  // One editor per field: status changes only through the status route (/api/workspace/clients/status), which
  // stamps the date and pauses or resumes campaigns, billing and the portal. Written here it changed os_clients alone.
  if (edit.status !== undefined) {
    errors.push(
      CLIENT_STATUSES.includes(edit.status)
        ? "Status is changed with the record's Status control, which carries it to every tool; it can't be edited here."
        : `Status must be one of ${CLIENT_STATUSES.join(", ")}.`,
    );
  }
  if (edit.plan !== undefined && !PLANS.includes(edit.plan)) {
    errors.push(`Plan must be one of ${PLANS.join(", ")}.`);
  }
  if (edit.weeklyTarget !== undefined &&
      (!Number.isInteger(edit.weeklyTarget) || edit.weeklyTarget < 0)) {
    errors.push("Weekly target must be a whole number of 0 or more.");
  }
  for (const [label, v] of [["Start date", edit.startDate], ["Billing anchor date", edit.billingAnchorDate],
    ["Onboarding date", edit.onboardingDate], ["Churn date", edit.churnDate], ["Pause date", edit.pauseDate], ["Sign up date", edit.signupDate]] as const) {
    if (v && !ISO_DATE.test(v)) errors.push(`${label} must be YYYY-MM-DD.`);
  }
  if (edit.billingInterval !== undefined && !BILLING_INTERVALS.includes(edit.billingInterval)) {
    errors.push(`Billing interval must be one of ${BILLING_INTERVALS.join(", ")}.`);
  }
  if (edit.monthlyTarget !== undefined &&
      (!Number.isInteger(edit.monthlyTarget) || edit.monthlyTarget < 0)) {
    errors.push("Monthly target must be a whole number of 0 or more.");
  }
  /*
   * A wrong time zone never fails loudly — it quietly shifts every scheduled
   * send and every "this week" figure by a few hours. So it is checked against
   * the platform's own zone database rather than a regex, which would happily
   * accept "America/New_Yrok".
   */
  // Format only here; whether Stripe agrees is checked in editClient, which is
  // the only place that can see the saved half of a partially-edited pair.
  errors.push(...stripeIdErrors(edit.stripeCustomerId, edit.stripeSubscriptionId));
  for (const [label, v] of [["Website", edit.website], ["Zillow profile", edit.zillowUrl]] as const) {
    const e = normalizeWebUrl(v, label).error;
    if (e) errors.push(e);
  }
  if (edit.pocEmail && !isEmail(edit.pocEmail)) errors.push("POC email must be one email address.");
  if (edit.pocName && edit.pocName.trim().length > 120) errors.push("POC name is too long.");
  if (edit.timezone) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: edit.timezone });
    } catch {
      errors.push(
        `"${edit.timezone}" is not a recognised time zone. Use an IANA name such as America/New_York.`,
      );
    }
  }
  const lengths: Array<readonly [string, unknown, number]> = [["Brokerage", edit.brokerage, 160]];
  for (const slot of CONTACT_SLOTS) {
    lengths.push([`${slot.ord} contact name`, edit[slot.name], 160]);
    lengths.push([`${slot.ord} contact's role`, edit[slot.role], 120]);
  }
  for (const [label, v, max] of lengths) {
    if (typeof v === "string" && v.length > max) {
      errors.push(`${label} is ${v.length} characters; the introduction template allows ${max}.`);
    }
  }
  if (edit.moreContacts !== undefined && edit.moreContacts !== null) {
    if (!Array.isArray(edit.moreContacts)) errors.push("moreContacts must be a list.");
    else {
      if (edit.moreContacts.length > MAX_INTRO_CONTACTS - 3) errors.push(`At most ${MAX_INTRO_CONTACTS} people in all can be introduced to.`);
      edit.moreContacts.forEach((p, i) => {
        const n = i + 4;
        const name = (p?.name ?? "").trim(), role = (p?.role ?? "").trim(), email = (p?.email ?? "").trim();
        if (!name || !role) errors.push(`Contact ${n} needs both a name and a role.`);
        if (name.length > 160) errors.push(`Contact ${n}'s name is too long.`);
        if (role.length > 120) errors.push(`Contact ${n}'s role is too long.`);
        if (email && !EMAIL.test(email)) errors.push(`Contact ${n}'s email must be a valid email address.`);
      });
    }
  }
  const territoryLists: Array<[string, unknown]> = [
    ["First contact", edit.contactTerritories], ["Second contact", edit.contact2Territories], ["Third contact", edit.contact3Territories],
    ...(Array.isArray(edit.moreContacts) ? edit.moreContacts.map((p, i) => [`Contact ${i + 4}`, p?.territories] as [string, unknown]) : []),
  ];
  for (const [who, list] of territoryLists) {
    if (list === undefined || list === null) continue;
    if (!Array.isArray(list) || list.some((t) => typeof t !== "string")) { errors.push(`${who}'s territories must be a list of places.`); continue; }
    if (list.length > MAX_TERRITORIES) errors.push(`${who} can cover at most ${MAX_TERRITORIES} places.`);
    if (list.some((t) => t.trim().length > 60)) errors.push(`${who}'s territory names must be 60 characters or fewer.`);
  }
  for (const slot of CONTACT_SLOTS) {
    // An empty string clears the address; anything else has to be one.
    const email = edit[slot.email];
    if (typeof email === "string" && email.trim() && !EMAIL.test(email.trim())) {
      errors.push(`${slot.ord} contact email must be a valid email address.`);
    }
  }
  /*
   * Half a person is refused too, but not here.
   *
   * An edit carries only the fields that CHANGED — correcting a role sends
   * the role and nothing else — so this function cannot tell "no name" from
   * "the name is already stored". That check needs the saved row, so it lives
   * in `settledContacts` and runs inside `editClient`.
   */
  return errors;
}

/**
 * Each contact slot as it will stand AFTER this edit, and what is wrong with it.
 *
 * The edit supplies a value only for what changed, so every field falls back
 * to the stored one. That is the only way to tell someone correcting a role
 * apart from someone leaving a person half-filled in.
 *
 * The sentence reads "<name>, <role>". A name with no role would render
 * "Shaurs Patel, at Oz Group"; a role with no name reads as a stray phrase.
 * Either is refused before anything is written.
 */
/**
 * The caller sent something that cannot be saved.
 *
 * Distinct from every other failure `editClient` can throw, which are upstream
 * problems. The route answers this one with 400 and the message, and the other
 * kind with 502 — so a person correcting a contact reads "Second contact needs
 * a role as well as a name" instead of a server error.
 */
export class InvalidEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidEditError";
  }
}

export function settledContacts(
  edit: ClientEdit,
  row: Pick<Row, "contact_name" | "contact_role" | "contact_email" |
    "contact2_name" | "contact2_role" | "contact2_email" |
    "contact3_name" | "contact3_role" | "contact3_email">,
): { people: Array<{ name: string | null; role: string | null; email: string | null }>; errors: string[] } {
  const blank = (v: string | null | undefined) => (v ?? "").trim() || null;
  const errors: string[] = [];
  const people = CONTACT_SLOTS.map((slot) => {
    const person = {
      name: edit[slot.name] !== undefined ? blank(edit[slot.name]) : row[slot.col.name],
      role: edit[slot.role] !== undefined ? blank(edit[slot.role]) : row[slot.col.role],
      email: edit[slot.email] !== undefined ? blank(edit[slot.email]) : row[slot.col.email],
    };
    // Only complain about a slot this edit actually touched, so correcting a
    // plan never trips over a contact someone left half-filled months ago.
    const touched = [slot.name, slot.role, slot.email].some((k) => edit[k] !== undefined);
    if (touched) {
      if (person.name && !person.role) errors.push(`${slot.ord} contact needs a role as well as a name.`);
      if (person.role && !person.name) errors.push(`${slot.ord} contact needs a name as well as a role.`);
    }
    return person;
  });
  return { people, errors };
}

export async function editClient(id: string, edit: ClientEdit): Promise<EditResult> {
  const errors = validateEdit(edit);
  if (errors.length) throw new Error(errors.join(" "));

  /*
   * Account Manager is ONE team member with the Account manager role (30 Sep),
   * saved under their exact name. Blank clears. Older values naming two people
   * ("Amy, Eddy") still read, and are replaced by the next save.
   *
   * Salesperson is someone on Team access → Salespeople (0020), saved under
   * the list's own spelling. Before that list exists, anything typed is kept
   * as it always was.
   *
   * Both are refused here — before anything is written — so a rejected edit
   * changes nothing.
   */
  if (typeof edit.accountManager === "string" && edit.accountManager.trim()) {
    // One account manager per client (the client, 30 Sep).
    if (splitManagers(edit.accountManager).length > 1) {
      throw new InvalidEditError("A client has one account manager. Choose one.");
    }
    const names: string[] = [];
    for (const typed of splitManagers(edit.accountManager)) {
      const r = await resolveAccountManager(typed);
      if (r.kind === "none") {
        // Say which is missing: the person, or only their Account manager role (Eddy, 6 Oct).
        const member = matchTeamMember(typed, (await listTeamMembers()).filter((m) => m.active));
        throw new InvalidEditError(member.kind === "found"
          ? `${member.member.name} is on Team access but is not an Account manager. Turn on “Account manager” for them on Team access, then choose them here.`
          : `“${typed}” is not an active member on Team access. Account managers are team members — invite them on Team access first.`);
      }
      if (r.kind === "ambiguous") {
        throw new InvalidEditError(`Two team members are called “${r.name}”. Give one a distinct name on Team access first.`);
      }
      if (!names.includes(r.member.name)) names.push(r.member.name);
    }
    edit = { ...edit, accountManager: joinManagers(names) };
  }
  if (typeof edit.salesperson === "string" && edit.salesperson.trim()) {
    const { available } = await listSalespeople();
    if (available) {
      const r = await resolveSalesperson(edit.salesperson);
      if (r.kind === "none") {
        throw new InvalidEditError(`“${edit.salesperson.trim()}” is not on the Salespeople list. Add them on Team access → Salespeople first.`);
      }
      if (r.kind === "ambiguous") {
        throw new InvalidEditError(`Two salespeople are called “${r.name}”. Rename one on Team access → Salespeople first.`);
      }
      edit = { ...edit, salesperson: r.person.name };
    }
  }

  const { data, error } = await osTable("os_clients")
    .select(
      "id, name, an_client_id, ch_client_id, mi_client_id, orch_client_id, " +
        "contact_name, contact_role, contact_email, " +
        "contact2_name, contact2_role, contact2_email, " +
        "contact3_name, contact3_role, contact3_email, brokerage, " +
        "stripe_customer_id, stripe_subscription_id",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not read the client: ${error.message}`);
  if (!data) throw new Error("No such client");
  const row = data as unknown as Row;

  // Refused before anything is written, so a rejected edit changes nothing.
  const settledNow = settledContacts(edit, row);
  if (settledNow.errors.length) throw new InvalidEditError(settledNow.errors.join(" "));
  // Salesperson / Account Manager / Sender are also on the Database's client
  // row (people-link.ts). Names resolved now, so an ambiguous one refuses the
  // whole edit before anything is written.
  const peoplePlan = row.orch_client_id
    ? await planDatabasePeople({
        salesperson: edit.salesperson,
        // Onboarding's row holds ONE account manager: the first one named.
        accountManager: edit.accountManager === undefined ? undefined : splitManagers(edit.accountManager)[0] ?? null,
        sender: edit.sender,
      })
    : null;
  if (peoplePlan?.errors.length) throw new InvalidEditError(peoplePlan.errors.join(" "));

  const updated: string[] = [];
  const failed: EditResult["failed"] = [];
  const untouched: string[] = [];

  /* ---------------------------------------------------------- os_clients */
  const local: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (edit.name !== undefined) local.name = edit.name.trim();
  if (edit.aliases !== undefined) local.aliases = edit.aliases;
  if (edit.status !== undefined) local.status = edit.status;
  if (edit.notes !== undefined) local.notes = edit.notes;
  // A blank field is a deliberate clear, not "leave it alone" — the dialog
  // only sends a key when its value actually changed.
  const blankToNull = (v: string | null | undefined) => (v ?? "").trim() || null;
  for (const slot of CONTACT_SLOTS) {
    if (edit[slot.name] !== undefined) local[slot.col.name] = blankToNull(edit[slot.name]);
    if (edit[slot.role] !== undefined) local[slot.col.role] = blankToNull(edit[slot.role]);
    if (edit[slot.email] !== undefined) local[slot.col.email] = blankToNull(edit[slot.email]);
  }
  if (edit.brokerage !== undefined) local.brokerage = blankToNull(edit.brokerage);
  // §6 master-record fields. The master owns them; the Database's client row
  // keeps a copy for the Onboarding page, written below.
  // A name matched to the team list is stored in the list's own spelling, so
  // "eddy" and "Eddy" never become two people on two screens.
  const canonical = (r: Resolution | undefined, typed: string | null | undefined) =>
    r?.kind === "found" ? r.name : blankToNull(typed);
  // Already every name in Team access's own spelling (resolved above), in order.
  if (edit.accountManager !== undefined) local.account_manager = blankToNull(edit.accountManager);
  if (edit.salesperson !== undefined) local.salesperson = canonical(peoplePlan?.salesperson, edit.salesperson);
  if (edit.sender !== undefined) local.sender_name = blankToNull(edit.sender);
  /*
   * Stripe. Resolved against what is SAVED, because the dialog sends only the
   * field that changed: editing just the subscription must still be checked
   * against the customer already on the record.
   *
   * Refused as a whole on any doubt — nothing else in this edit is written
   * either, so a rejected link never leaves a half-saved client behind.
   */
  if (edit.stripeCustomerId !== undefined || edit.stripeSubscriptionId !== undefined) {
    const saved = row as unknown as { stripe_customer_id: string | null; stripe_subscription_id: string | null };
    const customer = edit.stripeCustomerId !== undefined ? blankToNull(edit.stripeCustomerId) : saved.stripe_customer_id;
    const subscription = edit.stripeSubscriptionId !== undefined ? blankToNull(edit.stripeSubscriptionId) : saved.stripe_subscription_id;
    const lookup = subscription ? await lookupSubscription(subscription) : null;
    const decision = decideStripeLink(customer, subscription, lookup);
    if (!decision.ok) throw new InvalidEditError(decision.error);
    /*
     * One subscription, one client. Two clients on the same subscription
     * means churning either pauses the other's live billing, and both earn
     * commission (and count as revenue) on the same invoices. Clients may
     * share a CUSTOMER — Discover Flag and Discover Phx do — never a subscription.
     */
    if (decision.subscription && decision.subscription !== saved.stripe_subscription_id) {
      const { data: holders } = await osTable("os_clients").select("name").eq("stripe_subscription_id", decision.subscription).neq("id", id).limit(1);
      const holder = (holders as { name: string }[] | null)?.[0];
      if (holder) throw new InvalidEditError(`${decision.subscription} is already linked to ${holder.name}. A subscription belongs to one client.`);
    }
    local.stripe_customer_id = decision.customer;
    local.stripe_subscription_id = decision.subscription;
  }
  if (Object.keys(local).length > 1) {
    const { error: e } = await osTable("os_clients").update(local).eq("id", id);
    if (e) failed.push({ what: "the OS record", error: e.message });
    else updated.push("the OS record");
  }
  // People 4+ (0028): their own column, written on its own so a database
  // without the migration still saves every other field.
  let morePeople: Array<{ name: string | null; role: string | null; email: string | null; territories?: string[] }> | null = null;
  if (edit.moreContacts !== undefined) {
    morePeople = (edit.moreContacts ?? []).map((p) => ({
      name: (p.name ?? "").trim() || null, role: (p.role ?? "").trim() || null, email: (p.email ?? "").trim().toLowerCase() || null,
      territories: territoriesFrom(p.territories),
    }));
    const { error: mErr } = await osTable("os_clients").update({ more_contacts: morePeople }).eq("id", id);
    if (mErr) {
      failed.push({
        what: "the people beyond the third",
        error: /more_contacts/.test(mErr.message) ? "More than three people needs migrations/0028_more_intro_contacts.sql run first." : mErr.message,
      });
      morePeople = null;
    } else updated.push("the people to introduce to");
  }
  // Territories of people 1-3 (0029): one jsonb column, merged by slot, written
  // on its own so a database without the migration still saves everything else.
  const slotEdits: Array<[string, string[] | null | undefined]> = [
    ["1", edit.contactTerritories], ["2", edit.contact2Territories], ["3", edit.contact3Territories],
  ];
  if (slotEdits.some(([, v]) => v !== undefined)) {
    const { data: cur, error: rErr } = await osTable("os_clients").select("contact_territories").eq("id", id).maybeSingle();
    const merged: Record<string, string[]> = {};
    const stored = (cur as { contact_territories?: unknown } | null)?.contact_territories;
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      for (const [k, v] of Object.entries(stored as Record<string, unknown>)) merged[k] = territoriesFrom(v);
    }
    for (const [k, v] of slotEdits) if (v !== undefined) merged[k] = territoriesFrom(v);
    for (const k of Object.keys(merged)) if (!merged[k].length) delete merged[k];
    const { error: tErr } = rErr ? { error: rErr } : await osTable("os_clients").update({ contact_territories: merged }).eq("id", id);
    if (tErr) {
      failed.push({
        what: "the territories",
        error: /contact_territories/.test(tErr.message) ? "Territories need migrations/0029_intro_territories.sql run first." : tErr.message,
      });
    } else updated.push("the territories");
  }
  // Profile fields: their own columns (0027), written on their own for the same reason.
  if ([edit.signupDate, edit.website, edit.zillowUrl, edit.pocName, edit.pocEmail].some((v) => v !== undefined)) {
    const clean = (v: string | null | undefined) => (v === undefined ? undefined : (v ?? "").trim() || null);
    try {
      await setClientProfile(id, {
        signupDate: clean(edit.signupDate),
        website: edit.website === undefined ? undefined : normalizeWebUrl(edit.website, "Website").value,
        zillowUrl: edit.zillowUrl === undefined ? undefined : normalizeWebUrl(edit.zillowUrl, "Zillow profile").value,
        pocName: clean(edit.pocName),
        pocEmail: clean(edit.pocEmail)?.toLowerCase() ?? (edit.pocEmail === undefined ? undefined : null),
      });
      updated.push("the client profile");
    } catch (err) {
      failed.push({ what: "the client profile", error: err instanceof Error ? err.message : String(err) });
    }
  }
  // Onboarding and churn dates: their own columns (0023), written on their own
  // so a database without the migration still saves every other field.
  if (edit.onboardingDate !== undefined || edit.churnDate !== undefined) {
    try {
      await setClientDates(id, {
        ...(edit.onboardingDate !== undefined ? { onboardingDate: edit.onboardingDate || null } : {}),
        ...(edit.churnDate !== undefined ? { churnDate: edit.churnDate || null } : {}),
      });
      updated.push("the onboarding / churn date");
    } catch (err) {
      failed.push({ what: "the onboarding / churn date", error: err instanceof Error ? err.message : String(err) });
    }
  }
  // The pause date (0032), alone: before that migration it is the only leg that fails.
  if (edit.pauseDate !== undefined) {
    try {
      await setClientDates(id, { pauseDate: edit.pauseDate || null });
      updated.push("the pause date");
    } catch (err) {
      failed.push({ what: "the pause date", error: err instanceof Error ? err.message : String(err) });
    }
  }

  /* ------------------------------------------ the stored intro template */
  /*
   * Only when an introduction field was actually edited. Re-rendered from the
   * values AFTER this edit, so the template and the roster agree. Never fatal:
   * the OS record above is already saved and the Introduce button reads from
   * it, not from here.
   */
  if (INTRO_KEYS.some((k) => edit[k] !== undefined)) {
    const settled = settledNow.people;
    const after = {
      name: row.name,
      contactName: settled[0].name,
      contactRole: settled[0].role,
      contactEmail: settled[0].email,
      // People 2-3, then 4+ — as just saved, else as stored.
      extraContacts: [...settled.slice(1), ...(morePeople ?? (await readMoreContacts(id)))],
      brokerage: edit.brokerage !== undefined ? blankToNull(edit.brokerage) : row.brokerage,
    };
    try {
      // A custom introduction (0026) stays the template's body; contacts still set the Cc.
      const outcome = await syncIntroTemplate({ ...after, introOverride: await readIntroOverride(id) });
      if (outcome === "updated") updated.push("the stored introduction template");
      else if (outcome === "created") updated.push("the stored introduction template (created)");
      else if (outcome === "no-details") {
        untouched.push(
          "The stored introduction template was left alone — a contact name and role are needed to write one.",
        );
      } else if (outcome === "no-workspace") {
        untouched.push(
          "The stored introduction template was left alone — MASTER_INBOX_WORKSPACE_ID is not set.",
        );
      }
    } catch (e) {
      failed.push({
        what: "the stored introduction template",
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  /* ------------------------------------------------ the Database's client row */
  if (peoplePlan && row.orch_client_id &&
      (peoplePlan.salesperson || peoplePlan.accountManager || peoplePlan.sender !== undefined)) {
    try {
      const added = await writeDatabasePeople(row.orch_client_id, peoplePlan);
      updated.push("the Database / Onboarding record (salesperson, account manager, sender)");
      for (const n of added) updated.push(`${n} added to the Onboarding team list`);
    } catch (e) {
      failed.push({ what: "the Database / Onboarding record", error: e instanceof Error ? e.message : String(e) });
    }
  }

  /* ----------------------------------------------------------- Analytics */
  if (edit.aliases !== undefined && row.an_client_id) {
    try {
      // Straight into Analytics' database (analytics-direct.ts).
      await updateAnalyticsClient(row.an_client_id, { aliases: edit.aliases });
      updated.push("Analytics aliases");
    } catch (e) {
      failed.push({ what: "Analytics aliases", error: e instanceof Error ? e.message : String(e) });
    }
  }

  /* -------------------------------------------------------- Client Health */
  const touchesHealth =
    edit.plan !== undefined || edit.weeklyTarget !== undefined ||
    edit.startDate !== undefined || edit.billingInterval !== undefined ||
    edit.billingAnchorDate !== undefined || edit.monthlyTarget !== undefined ||
    edit.timezone !== undefined || edit.aliases !== undefined;

  // Not linked to Client Health: say so instead of answering "Saved" for a change that went nowhere (6 Oct).
  if (touchesHealth && !row.ch_client_id) {
    failed.push({
      what: "Client Health",
      error: "This client is not linked to Client Health, so plan, billing dates, interval, timezone and targets cannot be saved here. Link it first (Consistency screen).",
    });
  }
  if (touchesHealth && row.ch_client_id) {
    try {
      // Only what was asked for. `updateClientRow` applies present keys and
      // leaves every other column alone — see the note at the top.
      const body: Record<string, unknown> = { id: row.ch_client_id };
      if (edit.plan !== undefined) body.plan = edit.plan;
      if (edit.weeklyTarget !== undefined) body.weekly_target = edit.weeklyTarget;
      if (edit.startDate !== undefined) body.start_date = edit.startDate;
      if (edit.billingInterval !== undefined) body.billing_interval = edit.billingInterval;
      if (edit.billingAnchorDate !== undefined) body.billing_anchor_date = edit.billingAnchorDate;
      if (edit.monthlyTarget !== undefined) body.monthly_target = edit.monthlyTarget;
      // The column is `time_zone`, not `timezone`. Spelling it the other way
      // silently writes nothing, because updateValues is an allow-list.
      if (edit.timezone !== undefined) body.time_zone = edit.timezone;
      /*
       * The THIRD alias store. Client Health matches campaigns by name too, so
       * an alias recorded only in the master and in Analytics left this tool
       * looking at a different set of campaigns for the same client.
       */
      if (edit.aliases !== undefined) body.campaign_aliases = edit.aliases;

      const result = await updateClientRow(getClientHealthDb(), body);
      if (!result.ok) throw new Error(result.error);
      updated.push("Client Health plan, targets, billing and time zone");
    } catch (e) {
      failed.push({ what: "Client Health", error: e instanceof Error ? e.message : String(e) });
    }
  }

  /* ------------------------------------------------------- Master Inbox */
  /*
   * ALIASES DO travel here; the NAME still does not.
   *
   * The two were refused together for years under one reason — "its update
   * endpoint needs a signed-in browser session" — and that reason only ever
   * applied to the name. Renaming rewrites `slug`, which prefixes the live
   * portal URL, so it stays a Master Inbox decision. An alias rewrites
   * nothing a customer can see.
   *
   * And the aliases matter most HERE. Master Inbox's
   * `deriveClientIdFromCampaign` decides who an inbound reply belongs to — it
   * runs in the EmailBison sync, the Instantly sync and external
   * introductions. A spelling it does not know sends that reply to the
   * "Unknown" bucket rather than to the client whose portal it should appear
   * in. Measured 28 Sep, before this: nine clients had a spelling the master
   * record held and Master Inbox did not.
   *
   * See `inbox-aliases.ts` for the two rules that make the write safe — union
   * rather than replace, and never adopt a spelling that is another row's
   * NAME, because one client can own several portals there.
   */
  if (edit.name !== undefined && row.mi_client_id) {
    untouched.push(
      "Master Inbox keeps its own name for each portal. Rename it on this record: " +
        "Campaigns → In Master Inbox → Edit (the portal's link does not change).",
    );
  }

  if (edit.aliases !== undefined && row.mi_client_id) {
    try {
      const admin = createAdminSupabase();
      const { data: rows, error: readError } = await admin
        .from("clients")
        .select("id, name, aliases")
        .limit(1000);
      if (readError) throw new Error(readError.message);

      const all = (rows ?? []) as InboxRow[];
      const target = all.find((r) => String(r.id) === String(row.mi_client_id));
      if (!target) {
        failed.push({ what: "Master Inbox aliases", error: "linked row not found" });
      } else {
        const plan = planInboxAliases(edit.aliases, target, all);
        if (!plan.noop) {
          const { error } = await admin
            .from("clients")
            .update({ aliases: plan.next })
            .eq("id", target.id);
          if (error) throw new Error(error.message);
          updated.push(`Master Inbox aliases (+${plan.added.length})`);
        }
        for (const s of plan.skipped) {
          untouched.push(`"${s.alias}" was not added to Master Inbox — ${s.because}.`);
        }
      }
    } catch (e) {
      failed.push({
        what: "Master Inbox aliases",
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return { updated, failed, untouched };
}

/** People 4+ as stored (0028); empty before the migration. */
async function readMoreContacts(id: string): Promise<Array<{ name: string | null; role: string | null; email: string | null }>> {
  const { data, error } = await osTable("os_clients").select("more_contacts").eq("id", id).maybeSingle();
  if (error) return [];
  return moreContactsFrom((data as { more_contacts?: unknown } | null)?.more_contacts).map((c) => ({ name: c.name, role: c.role, email: c.email ?? null }));
}
