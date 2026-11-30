import "server-only";

import { getMasterClientList, type MasterClient } from "@/lib/clients/master-list";
import { isKnownNonClient } from "@/lib/clients/roster";
import { campaignPortalView } from "@/lib/clients/campaign-portals";
import { introView } from "@/lib/clients/intro-override";
import { stripeSummaries } from "@/lib/clients/stripe-summary";
import { getAccountBilling } from "@/lib/clients/billing-account";
import { onStripe } from "@/lib/clients/billing-model";
import { introContactEmails } from "@/lib/tools/master-inbox/inbox/intro-macro";
import { introSenderEmail } from "@/lib/tools/master-inbox/inbox/intro-sender";
import { loadCommissions } from "@/lib/commissions/load";
import { stripeGet } from "@/lib/commissions/stripe-payments";
import { easternDay } from "@/lib/commissions/schedule";
import { listTeamMembers } from "@/lib/identity/team-directory";
import { listSalespeople } from "@/lib/identity/salespeople";
import { createAdminSupabase } from "@/lib/supabase/admin";

import { readOnly } from "./read-only.ts";
import { clientsAsShown, profileOf } from "./tools-phase9.ts";
import { blockThreshold, blockingEnabled, openPortalBlocks } from "@/lib/clients/billing-watch";
import { openLinks } from "@/lib/clients/payment-links";
import { newPortalUrl } from "@/lib/tools/master-inbox/portals/public-url";
import { introBrokerage, introSubject } from "@/lib/tools/master-inbox/inbox/intro-macro";

/*
 * Phase 7 (5 Oct): the CLIENT-LEVEL record and everything built after the
 * assistant was — billing, commissions, team, introductions, portals and
 * the portal pipeline, leads. Asked on 5 Oct, it said "no revenue is stored",
 * "no paused clients" (there were 8) and quoted campaign copy as the
 * introduction; these tools are what it lacked.
 *
 * The unit here is the MASTER client (os_clients): one client, possibly
 * several portals (Properties & Estates: Boston and Florida). The older,
 * inbox-level tools count per portal. Every read reuses the function the OS
 * screens use, so the assistant and the screens agree.
 */

const mi = () => readOnly(createAdminSupabase());
const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const money = (n: number | null | undefined) => (n == null ? null : Math.round(n * 100) / 100);

async function clients(): Promise<MasterClient[]> {
  const { clients } = await getMasterClientList();
  // Demo Portal and other known non-clients are kept in the tools but never counted.
  return clients.filter((c) => !isKnownNonClient(c.name));
}

/** One master client from what the user typed: its name, an alias, or one of its portals' names. */
export async function matchMasterClient(query: string): Promise<{ match: MasterClient | null; candidates: string[] }> {
  const all = await clients();
  const q = norm(query);
  if (!q) return { match: null, candidates: [] };
  const names = (c: MasterClient) => [c.name, ...c.aliases, ...(c.portal.links ?? []).map((l) => l.name)];
  const exact = all.filter((c) => names(c).some((n) => norm(n) === q));
  if (exact.length === 1) return { match: exact[0], candidates: [] };
  const partial = (exact.length ? exact : all).filter((c) => names(c).some((n) => norm(n).includes(q) || (q.length >= 5 && q.includes(norm(n)) && norm(n).length >= 5)));
  if (partial.length === 1) return { match: partial[0], candidates: [] };
  return { match: null, candidates: partial.slice(0, 8).map((c) => c.name) };
}

async function resolveOrExplain(query: string) {
  const { match, candidates } = await matchMasterClient(query);
  if (match) return { client: match, error: null };
  return {
    client: null,
    error: candidates.length
      ? { candidates, note: "Several clients match. Ask which one — do not pick." }
      : { candidates: [], note: `No client on the master record matches "${query}".` },
  };
}

// ---------------------------------------------------------------------------
// client_record
// ---------------------------------------------------------------------------

export async function clientRecordTool(query: string) {
  const r = await resolveOrExplain(query);
  if (!r.client) return r.error;
  // As the Clients screen shows it: Stripe and saved views merged in (6 Oct).
  const c = (await clientsAsShown().then((x) => x.clients.find((y) => y.id === r.client!.id)).catch(() => null)) ?? r.client;
  const profile = profileOf(c);
  const contacts = [
    c.contact.name ? { name: c.contact.name, role: c.contact.role, email: c.contact.email } : null,
    ...c.contact.extra.filter((x) => x.name).map((x) => ({ name: x.name, role: x.role, email: x.email })),
  ].filter(Boolean);
  return {
    client: c.name,
    aliases: c.aliases,
    status: c.status,
    statusSince: c.statusSince,
    // Billed per lead: its plan on record is only what onboarding had to pick (client-health/per-lead.ts).
    plan: c.health.perLead ? "pay per lead" : c.plan,
    dates: {
      signUp: profile.signUp ?? "(none: no $1 sign-up charge in Stripe and none entered)",
      onboarding: c.onboardingDate,
      pause: c.pauseDate,
      churn: c.churnDate,
      reactivation: c.reactivationDate,
    },
    people: { salesperson: c.salesperson, accountManager: c.accountManager, sender: c.sender },
    pointOfContact: { name: c.pocName, email: c.pocEmail },
    website: c.website,
    zillowProfile: c.zillowUrl,
    markets: c.markets ? { count: c.markets.markets, mls: c.markets.mls, areas: c.markets.areas } : null,
    timezone: c.timezone,
    billingSchedule: { interval: c.billingInterval, anchorDate: c.billingAnchorDate, nextBillingDate: c.nextBillingDate, linkedToStripe: Boolean(c.stripeSubscriptionId || c.stripeCustomerId) },
    targets: { weekly: c.weeklyTarget, monthly: c.monthlyTarget },
    thisCycle: c.health?.cycle ?? null,
    portals: (c.portal.links ?? []).map((l) => ({ name: l.name, open: l.enabled, url: newPortalUrl(l.id) })),
    portalPeople: { team: c.team, agents: c.agents, dncList: c.dnc },
    introducedTo: contacts,
    introductionsAllTime: c.introductions,
    lastIntroduction: c.lastIntroAt,
    customIntroduction: c.introCustom,
    profile,
    note: "profile.completeness is the score on the Clients list and record; profile.missing says where each gap is fixed. Sign-up = the client's first $1 charge in Stripe (replacing a card does not change it); afterOnboarding true is flagged on the record.",
  };
}

// ---------------------------------------------------------------------------
// list_clients
// ---------------------------------------------------------------------------

export async function listClientsTool(f: { status?: string; accountManager?: string; salesperson?: string; plan?: string; market?: string }) {
  const all = await clients();
  const has = (v: string | null | undefined, want?: string) => !want || norm(v).includes(norm(want));
  const rows = all.filter((c) =>
    (!f.status || c.status === f.status.toLowerCase()) &&
    has(c.accountManager, f.accountManager) && has(c.salesperson, f.salesperson) && has(c.plan, f.plan) &&
    (!f.market || [...(c.markets?.mls ?? []), ...(c.markets?.areas ?? [])].some((m) => norm(m).includes(norm(f.market!)))),
  );
  const tally = (list: typeof all) => list.reduce<Record<string, number>>((m, c) => ((m[c.status] = (m[c.status] ?? 0) + 1), m), {});
  /*
   * The matching clients' own status counts come first (6 Oct): with only the
   * business-wide counts beside them, "how many active clients does Amy
   * manage" was answered from those (30) or by counting the list (19) — 22.
   */
  return {
    filters: f,
    total: rows.length,
    matchingByStatus: tally(rows),
    wholeBusinessByStatus: tally(all),
    note: "From the master client record. `total` and `matchingByStatus` are the clients matching the filters — use them for any count; wholeBusinessByStatus ignores the filters. Demo Portal and test rows are never counted. A client with several portals is ONE client.",
    clients: rows
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => ({ name: c.name, status: c.status, statusSince: c.statusSince, pausedOn: c.pauseDate, churnedOn: c.churnDate, plan: c.plan, accountManager: c.accountManager, salesperson: c.salesperson, start: c.startDate, portals: c.portal.count })),
  };
}

// ---------------------------------------------------------------------------
// Stripe: client_billing, billing_overview
// ---------------------------------------------------------------------------

type Inv = { id: string; number: string | null; status: string; created: number; due_date: number | null; total: number; amount_remaining: number; amount_paid: number; customer: string; subscription?: string | null; parent?: { subscription_details?: { subscription?: string | null } | null } | null; status_transitions?: { paid_at?: number | null } };
const invSub = (i: Inv) => i.subscription ?? i.parent?.subscription_details?.subscription ?? null;

async function stripeJson<T>(url: string): Promise<T> {
  const res = await stripeGet(url);
  const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res.ok || !body) throw new Error(`Stripe: ${body?.error?.message ?? res.status}`);
  return body;
}

async function listInvoices(params: Record<string, string>, max = 300): Promise<Inv[]> {
  const out: Inv[] = [];
  let after: string | null = null;
  while (out.length < max) {
    const q = new URLSearchParams({ ...params, limit: "100" });
    if (after) q.set("starting_after", after);
    const b = await stripeJson<{ data: Inv[]; has_more: boolean }>(`https://api.stripe.com/v1/invoices?${q}`);
    out.push(...b.data);
    if (!b.has_more || !b.data.length) break;
    after = b.data[b.data.length - 1].id;
  }
  return out;
}

const invRow = (i: Inv) => ({
  number: i.number,
  issued: easternDay(i.created * 1000),
  amount: money(i.total / 100),
  status: i.status === "open" && i.due_date && i.due_date * 1000 < Date.now() ? "past_due" : i.status,
  due: i.due_date ? easternDay(i.due_date * 1000) : null,
  outstanding: money(i.amount_remaining / 100),
  paidOn: i.status_transitions?.paid_at ? easternDay(i.status_transitions.paid_at * 1000) : null,
});

export async function clientBillingTool(query: string) {
  const r = await resolveOrExplain(query);
  if (!r.client) return r.error;
  const c = r.client;
  // Open payment links (Create subscription on the record) — most often for a client not on Stripe yet.
  // Moved here from the Onboarding tool when that section was removed (9 Oct).
  const openPaymentLinks = await openLinks(c.id).catch(() => null);
  // Every subscription and card the client owns (billing-model.ts, 6 Oct) — a person's link counts, not only the record's ids.
  const acct = await getAccountBilling().then((a) => a.byClient.get(c.id) ?? null).catch(() => null);
  if (!onStripe(c, acct)) {
    return { client: c.name, linkedToStripe: false, openPaymentLinks, note: "Not linked to Stripe, so there is no billing data. Add its Stripe subscription on the client's record." };
  }
  const { byId, failed } = await stripeSummaries([{ id: c.id, name: c.name, stripeCustomerId: c.stripeCustomerId, stripeSubscriptionId: c.stripeSubscriptionId }]);
  const s = byId[c.id] ?? null;
  let subscription: Record<string, unknown> | null = null;
  if (c.stripeSubscriptionId) {
    const sub = await stripeJson<{ status: string; pause_collection: unknown; current_period_end?: number; cancel_at?: number | null; items?: { data?: { current_period_end?: number }[] } }>(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(c.stripeSubscriptionId)}`);
    const end = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
    // Set to cancel at or before the period's end: there is no next charge (27 Oct).
    const stops = !!sub.cancel_at && !!end && sub.cancel_at <= end;
    subscription = { status: sub.status, collectionPaused: Boolean(sub.pause_collection), nextCharge: end && !stops ? easternDay(end * 1000) : null, cancelsOn: sub.cancel_at ? easternDay(sub.cancel_at * 1000) : null };
  }
  let invoices: ReturnType<typeof invRow>[] = [];
  const customer = c.stripeCustomerId;
  if (customer) {
    // A customer can pay for two clients (Discover Flag and Phx): keep this client's subscription and one-offs.
    const all = (await listInvoices({ customer }, 100)).filter((i) => i.status !== "draft" && (!c.stripeSubscriptionId || !invSub(i) || invSub(i) === c.stripeSubscriptionId));
    invoices = all.map(invRow);
  }
  const open = invoices.filter((i) => i.status === "open" || i.status === "past_due");
  return {
    client: c.name,
    linkedToStripe: true,
    mrr: s?.mrr ?? null,
    totalSpend: s?.totalSpend ?? null,
    successfulCharges: s?.transactions ?? null,
    signUp: s?.signupDate ? { date: s.signupDate, source: s.signupSource } : null,
    subscription,
    allSubscriptions: acct?.subscriptions.map((x) => ({ amount: x.amount, every: x.every, status: x.collectionPaused ? "paused" : x.status, nextCharge: x.nextCharge, current: x.current, since: x.created })) ?? null,
    failedPayments: acct?.failedInvoices.map((i) => ({ invoice: i.number, unpaid: i.amountRemaining, attempts: i.attemptCount, nextTry: i.nextAttempt ? easternDay(i.nextAttempt * 1000) : null })) ?? null,
    outstanding: { invoices: open.length, amount: money(open.reduce((t, i) => t + (i.outstanding ?? 0), 0)), pastDue: open.filter((i) => i.status === "past_due").length },
    portalBlock: await openPortalBlocks().then((b) => b.filter((x) => x.clientId === c.id).map((x) => ({ mode: x.mode === "blocked" ? "blocked" : "dry run (would be blocked)", since: x.since, reason: x.reason }))).catch(() => []),
    failedPaymentRule: `After ${blockThreshold()} failed attempts (the first + 3 retries) the portal is blocked until the invoice is paid — ${blockingEnabled() ? "ON" : "dry run only for now"}. Each subscription can be paused or resumed on the client's record (Billing); "delay 7 days" is not available yet.`,
    recentInvoices: invoices.slice(0, 8),
    openPaymentLinks,
    note: failed.length ? "Stripe could not be read for this client just now." :
      "MRR and total spend cover EVERY subscription and card the client owns (allSubscriptions), not only the current one; a shared Stripe customer is split by subscription. MRR counts live subscriptions only (paused or cancelled count 0). Total spend = successful charges less refunds. Sign-up = the first $1 charge in Stripe (signUp.source says if it came from elsewhere).",
  };
}

export async function billingOverviewTool(o: { days?: number } = {}) {
  const all = await clients();
  // The business across every subscription (billing-model.ts, 6 Oct): no double counting of shared cards.
  const acct = await getAccountBilling().catch(() => null);
  const linked = all.filter((c) => onStripe(c, acct?.byClient.get(c.id)));
  const { byId, failed } = await stripeSummaries(linked);
  const mrrRows = linked.map((c) => ({ client: c.name, status: c.status, mrr: byId[c.id]?.mrr ?? null, totalSpend: byId[c.id]?.totalSpend ?? null }));
  const open = await listInvoices({ status: "open" }, 300);
  // One Stripe customer can pay for two clients (Discover Flag and Phx): an invoice
  // not tied to either subscription names both rather than guessing one.
  const byCustomer = new Map<string, string[]>();
  for (const c of linked) if (c.stripeCustomerId) byCustomer.set(c.stripeCustomerId, [...(byCustomer.get(c.stripeCustomerId) ?? []), c.name]);
  const customerLabel = (id: string) => {
    const names = byCustomer.get(id);
    return names ? (names.length > 1 ? `${names.join(" / ")} (one shared Stripe customer)` : names[0]) : `(Stripe customer ${id} — not on the client record)`;
  };
  const bySub = new Map(linked.filter((c) => c.stripeSubscriptionId).map((c) => [c.stripeSubscriptionId!, c]));
  const unpaid = open.map((i) => ({ client: (invSub(i) && bySub.get(invSub(i)!)?.name) ?? customerLabel(i.customer), ...invRow(i) }))
    .sort((a, b) => (a.status === b.status ? (b.outstanding ?? 0) - (a.outstanding ?? 0) : a.status === "past_due" ? -1 : 1));
  // Stripe payment links made with "Create subscription" and not paid yet — not invoices (9 Oct).
  const { data: linkRows, error: linkErr } = await mi().from("os_payment_links")
    .select("client_id, amount_cents, every, created_at, url").eq("status", "open").order("created_at", { ascending: false });
  const openPaymentLinks = linkErr ? null : ((linkRows ?? []) as Array<{ client_id: string; amount_cents: number; every: string; created_at: string; url: string }>)
    .map((r) => ({ client: all.find((c) => c.id === r.client_id)?.name ?? "(not on the client list)", amount: money(r.amount_cents / 100), every: r.every, created: easternDay(Date.parse(r.created_at)), url: r.url }));
  return {
    totalMrr: money(mrrRows.reduce((t, r) => t + (r.mrr ?? 0), 0)),
    totalSpendAllTime: money(mrrRows.reduce((t, r) => t + (r.totalSpend ?? 0), 0)),
    business: acct ? {
      totalBilledAllTime: acct.totals.totalBilled, notTiedToAClient: acct.totals.unattributed, mrr: acct.totals.mrr, arr: acct.totals.arr,
      activeSubscriptions: acct.totals.activeSubscriptions, pausedSubscriptions: acct.totals.pausedSubscriptions,
      collectedThisMonth: acct.totals.collectedThisMonth, collectedSameDaysLastMonth: acct.totals.collectedLastMonthToDate, growthPct: acct.totals.growthPct,
      newMrrLast30Days: acct.totals.newMrr30, lostMrrLast30Days: acct.totals.lostMrr30,
    } : null,
    upcomingBillingNext30Days: acct ? { charges: acct.upcoming.length, amount: money(acct.upcoming.reduce((t, u) => t + u.amount, 0)) } : null,
    // The billing calendar (Performance › Billing Calendar): who Stripe charges, by day.
    billingCalendar: acct ? (() => {
      const days = Math.min(30, Math.max(1, Math.round(o.days ?? 14)));
      // Eastern days, as the calendar's own dates (etDay): in UTC, today's charges read "due, not charged" from ~7pm ET.
      const today = easternDay(Date.now());
      const until = easternDay(Date.now() + days * 86_400_000);
      const rows = acct.upcoming.filter((u) => u.date <= until);
      return { nextDays: days, charges: rows.length, amount: money(rows.reduce((t, u) => t + u.amount, 0)), entries: rows.map((u) => ({ date: u.date, ...(u.date < today ? { state: "due — Stripe has not charged it yet" } : {}), client: (u.clientId && all.find((c) => c.id === u.clientId)?.name) || "(not tied to a client)", amount: u.amount, every: u.every })) };
    })() : null,
    failedPayments: acct ? all.flatMap((c) => (acct.byClient.get(c.id)?.failedInvoices ?? []).map((i) => ({ client: c.name, invoice: i.number, unpaid: i.amountRemaining, attempts: i.attemptCount, nextTry: i.nextAttempt ? easternDay(i.nextAttempt * 1000) : null }))) : null,
    portalBlocks: await openPortalBlocks().then((b) => b.map((x) => ({ client: all.find((c) => c.id === x.clientId)?.name ?? x.clientId, mode: x.mode === "blocked" ? "blocked" : "dry run (would be blocked)", since: x.since }))).catch(() => []),
    failedPaymentRule: `Every failed attempt notifies the OS bell; after ${blockThreshold()} attempts (first + 3 retries) the portal is blocked until paid — ${blockingEnabled() ? "ON" : "dry run only for now"}.`,
    openPaymentLinks,
    clientsOnStripe: linked.length,
    clientsNotOnStripe: all.filter((c) => !onStripe(c, acct?.byClient.get(c.id))).map((c) => c.name),
    byMrr: mrrRows.filter((r) => r.mrr != null).sort((a, b) => (b.mrr ?? 0) - (a.mrr ?? 0)),
    unpaidInvoices: { count: unpaid.length, pastDue: unpaid.filter((u) => u.status === "past_due").length, amount: money(unpaid.reduce((t, u) => t + (u.outstanding ?? 0), 0)), invoices: unpaid.slice(0, 40) },
    note: failed.length ? `Stripe could not be read for: ${failed.join(", ")}.` : "From Stripe, read live.",
  };
}

// ---------------------------------------------------------------------------
// commissions
// ---------------------------------------------------------------------------

export async function commissionsTool(o: { run?: string; person?: string }) {
  const v = await loadCommissions({ viewerEmail: "assistant@brokerstaffer.os", admin: true, run: o.run ?? null });
  const reps = v.reps.filter((r) => !o.person || norm(r.name).includes(norm(o.person)));
  const keys = new Set(reps.flatMap((r) => r.roles.map((x) => x.key)));
  return {
    payoutRun: v.run,
    runStillOpen: v.runOpen,
    rules: "Salesperson 20% or 10% (per person) of every payment after Stripe's fee (2.9% + $0.30); account manager 5% from the client's second month. Active clients only. Paid on the 1st and 15th for payments billed since the previous run.",
    people: reps.map((r) => ({ name: r.name, due: r.due, clients: r.clients, roles: r.roles.map((x) => ({ role: x.role, rate: x.rate, due: x.due, clients: x.clients })) })),
    totalDue: money(reps.reduce((t, r) => t + r.due, 0)),
    byClient: v.rows
      .map((row) => ({ client: row.name, status: row.statusLabel, monthlyGross: row.gross, monthlyNet: row.net, earnings: row.earnings.filter((e) => keys.has(e.key)).map((e) => ({ person: e.name, role: e.role, due: e.due })) }))
      .filter((row) => row.earnings.length)
      .slice(0, 40),
    clientsMissingAPerson: v.unassigned.map((u) => ({ client: u.name, missing: u.missing, accountManagerOnRecord: u.accountManager })),
    note: v.unavailable.length ? `Not read this time: ${v.unavailable.join(", ")}.` : undefined,
  };
}

// ---------------------------------------------------------------------------
// team
// ---------------------------------------------------------------------------

export async function teamTool() {
  const [members, sp, all] = await Promise.all([listTeamMembers(), listSalespeople().catch(() => ({ people: [] as { name: string; email: string | null; active: boolean; rates: { rate: number } }[] })), clients()]);
  const count = (pick: (c: MasterClient) => string | null, name: string) => all.filter((c) => c.status === "active" && norm(pick(c)).includes(norm(name.split(" ")[0]))).length;
  return {
    members: members.map((m) => ({ name: m.name, email: m.email, admin: m.admin, accountManager: m.accountManager, activeClientsManaged: m.accountManager ? count((c) => c.accountManager, m.name) : undefined })),
    salespeople: sp.people.filter((p) => p.active).map((p) => ({ name: p.name, canSignIn: Boolean(p.email), commissionRate: p.rates.rate, activeClientsSold: count((c) => c.salesperson, p.name) })),
  };
}

// ---------------------------------------------------------------------------
// client_introduction
// ---------------------------------------------------------------------------

export async function clientIntroductionTool(query: string) {
  const r = await resolveOrExplain(query);
  if (!r.client) return r.error;
  const c = r.client;
  const v = await introView(c.id);
  const byTerritory = (c.contact.territories ?? []).length > 0 || c.contact.extra.some((p) => (p.territories ?? []).length > 0);
  const cc = introContactEmails({ name: c.name, contactName: c.contact.name, contactRole: c.contact.role, contactEmail: c.contact.email, brokerage: c.contact.brokerage, extraContacts: c.contact.extra });
  return {
    client: c.name,
    whatIsSent: v.custom ? "the client's custom introduction" : v.standard ? "the standard introduction" : "nothing — the introduction is not set up",
    text: v.custom ?? v.standard,
    missingForStandard: v.missing,
    copiedIn: byTerritory ? "only the people for the lead's territory — see byCampaign" : cc,
    sentFrom: introSenderEmail(),
    // Territories (6 Oct): each person may cover places; a lead goes to the
    // people whose place is in its campaign name, plus anyone with none.
    territories: [
      { person: c.contact.name, covers: c.contact.territories ?? [] },
      ...c.contact.extra.filter((p) => p.name).map((p) => ({ person: p.name, covers: p.territories ?? [] })),
    ].filter((p) => p.person),
    byCampaign: v.routes?.map((x) => ({ campaign: x.campaign, portal: x.portal, introducedTo: x.fallback ? "everyone (the campaign names no territory)" : x.people, wording: x.variant ? `the "${x.variant}" variant` : "the usual introduction" })) ?? null,
    subject: v.subject.custom ?? introSubject(introBrokerage({ brokerage: c.contact.brokerage, name: c.name }), "{lead first name}"),
    subjectIs: v.subject.custom ? "the client's own subject; a lead missing a field it uses gets the standard one" : "the standard subject",
    howToSetSubject: v.subject.canSave
      ? `The subject is set on Clients → ${c.name} → Introduce to → Subject. One email's subject can also be changed in the reply box.`
      : "A client's own subject becomes available once database migration 0048 is run. One email's subject can be changed in the reply box.",
    wordingByMarketOrPerson: v.variants.map((x) => ({ name: x.label, forCampaignsNaming: x.places, forLeadsRoutedTo: x.people, text: x.text })),
    howToSetWording: v.canSaveVariants
      ? `Different wording for a market or a person is set on Clients → ${c.name} → Introduce to → "Different wording by market or person".${v.variants.length ? "" : " None is set yet."}`
      : "Different wording by market or person becomes available once database migration 0030 is run.",
    note: "This is the introduction email the Introduce button and the reply agent send — NOT the campaign's cold email (that is campaign_copy). {{lead.*}} and {{sender.*}} are filled in per lead when it is sent. Its subject is in the subject field above, and on EmailBison it goes out as a new email. A lead with no phone or brokerage gets the sentence rewritten, never a blank. wordingByMarketOrPerson replaces the text for leads whose campaign names that place (or who are routed to that person). After Introduce, the operator can add an opening line drawn from the lead's own reply (\"Line from their reply\")." +
      (byTerritory ? " This client introduces BY TERRITORY: the text shown names everyone, but each lead's introduction names and copies in only the people whose territory appears in the lead's campaign name (plus anyone with no territory); a campaign naming no territory goes to everyone." : ""),
  };
}

// ---------------------------------------------------------------------------
// client_portals, portal_pipeline
// ---------------------------------------------------------------------------

export async function clientPortalsTool(query: string) {
  const r = await resolveOrExplain(query);
  if (!r.client) return r.error;
  const v = await campaignPortalView(r.client.id);
  const name = (id: string | null) => v.portals.find((p) => p.id === id)?.name ?? null;
  return {
    client: r.client.name,
    portals: v.portals.map((p) => ({ name: p.name, open: p.enabled, main: p.main, url: p.url ? newPortalUrl(p.id) : null })),
    campaigns: v.campaigns.map((x) => ({
      campaign: x.name, platform: x.platform, status: x.status,
      sendsLeadsTo: name(x.portalId) ?? (x.suggestion ? `${name(x.suggestion.portalId)} (automatic choice, not saved yet)` : null),
      chosen: x.source === "manual" ? `by ${x.decidedBy ?? "a person"}` : x.source === "auto" ? "automatically" : null,
    })),
    note: v.multi ? "Only NEW replies follow a campaign's portal; leads already delivered stay where they are." : "One portal: every campaign sends its leads there.",
  };
}

const STAGES = ["introduction", "phone_screen_scheduled", "phone_screen", "interview_scheduled", "interview", "hired", "keep_warm", "no_show", "we_they_rejected"] as const;

export async function portalPipelineTool(query: string, stage?: string) {
  const r = await resolveOrExplain(query);
  if (!r.client) return r.error;
  const v = await campaignPortalView(r.client.id);
  const ids = v.portals.map((p) => p.id);
  if (!ids.length) return { client: r.client.name, note: "This client has no portal." };
  const db = mi();
  const counts: Record<string, number> = {};
  let unread: unknown = null;
  await Promise.all(STAGES.map(async (s) => {
    const { count, error } = await db.from("client_pipeline_entries").select("id", { count: "exact", head: true }).in("client_id", ids).eq("stage", s);
    if (error) unread = error;
    counts[s] = count ?? 0;
  }));
  // Unreadable is said, never a pipeline of zeros (30 Nov audit).
  if (unread) return { client: r.client.name, error: `Master Inbox could not be read: ${(unread as { message?: string }).message ?? String(unread)}` };
  let leads: unknown[] | undefined;
  // Exact stage first: "interview" must not match "interview_scheduled" (5 Oct).
  const want = stage
    ? STAGES.find((s) => norm(s) === norm(stage)) ?? STAGES.find((s) => norm(s).includes(norm(stage)) || norm(stage).includes(norm(s)))
    : undefined;
  if (want) {
    const { data } = await db.from("client_pipeline_entries").select("lead_name, lead_email, current_brokerage, introduced_at, updated_at, client_id").in("client_id", ids).eq("stage", want).order("updated_at", { ascending: false }).limit(25);
    leads = ((data ?? []) as Array<Record<string, unknown>>).map((d) => ({ name: d.lead_name, email: d.lead_email, brokerage: d.current_brokerage, introduced: String(d.introduced_at ?? "").slice(0, 10), portal: v.portals.find((p) => p.id === d.client_id)?.name }));
  }
  return {
    client: r.client.name,
    portals: v.portals.map((p) => p.name),
    byStage: counts,
    total: Object.values(counts).reduce((a, b) => a + b, 0),
    stage: want ?? undefined,
    leads,
    note: "All time, across every portal of this client, as the client's portal shows it today (not a period).",
  };
}

// ---------------------------------------------------------------------------
// find_lead
// ---------------------------------------------------------------------------

export async function findLeadTool(query: string) {
  const q = query.trim();
  if (q.length < 3) return { note: "Give at least three characters of an email or name." };
  const db = mi();
  const col = q.includes("@") ? "email" : "full_name";
  const { data: leads } = await db.from("leads").select("id, full_name, email, company, title, last_activity_at").ilike(col, `%${q}%`).limit(8);
  const list = (leads ?? []) as Array<Record<string, unknown>>;
  if (!list.length) return { matches: [], note: `No lead in Master Inbox matches "${q}".` };
  const ids = list.map((l) => l.id as string);
  const [threads, entries, portals] = await Promise.all([
    db.from("threads").select("lead_id, subject, last_message_at, client_id, source_provider").in("lead_id", ids).order("last_message_at", { ascending: false }).limit(30),
    db.from("client_pipeline_entries").select("lead_id, stage, client_id, introduced_at").in("lead_id", ids).limit(30),
    db.from("clients").select("id, name"),
  ]);
  const portalName = new Map(((portals.data ?? []) as Array<{ id: string; name: string }>).map((p) => [p.id, p.name]));
  return {
    matches: list.map((l) => ({
      name: l.full_name, email: l.email, brokerage: l.company, title: l.title, lastActivity: String(l.last_activity_at ?? "").slice(0, 10),
      conversations: ((threads.data ?? []) as Array<Record<string, unknown>>).filter((t) => t.lead_id === l.id).slice(0, 5)
        .map((t) => ({ subject: t.subject, portal: portalName.get(t.client_id as string) ?? null, platform: t.source_provider, last: String(t.last_message_at ?? "").slice(0, 10) })),
      inPortal: ((entries.data ?? []) as Array<Record<string, unknown>>).filter((e) => e.lead_id === l.id)
        .map((e) => ({ portal: portalName.get(e.client_id as string) ?? null, stage: e.stage, introduced: String(e.introduced_at ?? "").slice(0, 10) })),
    })),
    note: "inPortal lists the client portals this lead was INTRODUCED into, with their stage there. Empty means not introduced to any client yet — the lead is only a conversation in that portal's inbox, so there is no pipeline stage.",
  };
}
