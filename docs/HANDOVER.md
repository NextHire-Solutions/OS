# BrokerStaffer OS — Developer Handover

**Written 25 September 2026. Re-verified 26 September.** Every number here was
measured live against the four production databases, not remembered. Where a
figure will age, the query that produced it is given so you can re-run it.

---

## Contents

| | |
|---|---|
| **0** | [Read this first](#0-read-this-first) — what this project is, in five minutes |
| **0.0** | [SECURITY — staff pages open without signing in (found 22 October)](#00-security--staff-pages-open-without-signing-in-found-22-october) — fixed on main and on a hotfix branch; deploy the hotfix first when Railway accepts deploys |
| **0.36** | [Automatic introductions from Nicole — 1 December](#036-automatic-introductions-from-nicole--1-december) — **BUILT, NOT DEPLOYED (branch feat/auto-intro-nicole)**; the client: "We need automatic introductions for all non-Pay Per Lead clients to always be sent from Nicole. Homebase should remain as it is."; its own server switch OS_AUTO_INTRO_LIVE_SEND (unset = practice)
| **0.35** | [Hand-off only for pay-per-lead clients — 30 November](#035-hand-off-only-for-pay-per-lead-clients--30-november) — **LIVE 30 Nov 21:23 UTC (main 2b26f33, Railway 0eef7b92)**; the client: "All introductions for clients who are not on the Pay Per Lead model must always be sent from Nicole"; 16 clients switched off first; intro-sender guard built, NOT deployed
| **0.34** | [Full audit of every system — 30 November](#034-full-audit-of-every-system--30-november) — **LIVE 30 Nov 18:08 UTC (main 7d4af77, Railway e214d8ee)**: 86 fixes (security, inbox, Tickets, campaigns, money, portal, Client Health, jobs, UI); decisions still open, listed in the section
| **0.33** | [Claude connector: Tickets — status, assign, snooze, note, reply — 28 November](#033-claude-connector-tickets--status-assign-snooze-note-reply--28-november) — **ALL LIVE 27 Nov**: ticket_update + ticket_note ON 22:11, ticket_reply ON 22:25 after the user's explicit yes; all live-tested on test ticket #43 (removed); latest deploy b96e6ec1 (a2bf4b1)
| **0.32** | [Claude connector: create a campaign, add agents from the agent database — 28 November](#032-claude-connector-create-a-campaign-add-agents-from-the-agent-database--28-november) — **LIVE 27 Nov** (deploy 98b240ca; actions on via a95e3ff0); live test passed on #1423 (deleted); 10 test leads left in EmailBison, see the section
| **0.31** | [Claude connector: more actions — positive replies, introduce/reply, labels, one campaign — 27 November](#031-claude-connector-more-actions--positive-replies-introducereply-labels-one-campaign--27-november) — **LIVE 27 Nov 17:53 UTC (main 506cf7c = Railway bb8ef155)**; ON: snooze, labels, client campaigns + the five one-campaign actions; OFF until a live send is verified: inbox_reply, inbox_introduce
| **0.30** | [Prospects: Remove takes agents off at once — 27 November](#030-prospects-remove-takes-agents-off-at-once--27-november) — **LIVE 27 Nov 15:24 UTC (1016473, Railway fd7dc9d8)**; Gabriel had to click Remove about four times; Instantly-listed agents never left; one-off clean-up of 742 stale records DONE 27 Nov (the user's OK)
| **0.29** | [Claude connector: actions, previewed then confirmed — 25 November](#029-claude-connector-actions-previewed-then-confirmed--25-november) — **DEPLOYED 25 Nov 20:57 UTC (4ce0a38, Railway f6642bf6), every action OFF** (OS_MCP_ACTIONS unset); 0058 run by the user
| **0.28** | [Client Health's database moves into the Master Inbox project — 25 November](#028-client-healths-database-moves-into-the-master-inbox-project--25-november) — **LIVE 25 Nov 18:56 UTC (ace512b, Railway e6c8552a, CLIENT_HEALTH_DB=master-inbox)**; every check identical; delete the old project from ~26 Dec (saves ~$10/month)
| **0.27** | [Client Health: every campaign read, status dates kept — 25 November](#027-client-health-every-campaign-read-status-dates-kept--25-november) — **LIVE 25 Nov 16:51 UTC (e85338f, Railway ed7e02ec)**; the dashboard saw 1,000 of 1,248 EmailBison campaigns; paused/finished status dates flipped every sync
| **0.26** | [Tickets › Others: every other email to a connected inbox — 25 November](#026-tickets--others-every-other-email-to-a-connected-inbox--25-november) — **LIVE 25 Nov 14:03 UTC (b9bc58d, Railway f0020ac1)**; the user chose "Every other email" (replaces §0.17's client-address-only rule for this section); no backfill; Others starts when an inbox is connected (a1b8a9d, Railway 5da9f367)
| **0.25** | [Client fixes batch: Select All, DNC in Setup, Members, Area, Portal button, ticket counts — 24 November](#025-client-fixes-batch-select-all-dnc-in-setup-members-area-portal-button-ticket-counts--24-november) — **Hassan Ahmed's work: LIVE 24 Nov 20:51 UTC (merge 44f2b98, Railway 4a182c08); migration 0056_mls_areas.sql run by the user first; his Client Portals access change kept (the user)**
| **0.24** | [Intro wording for a person follows their areas — 24 November](#024-intro-wording-for-a-person-follows-their-areas--24-november) — **LIVE 24 Nov (db44e9a, Railway a1519cb5)**; Douglas Elliman NYC cleaned first; Properties & Estates still has Boston typed twice
| **0.23** | [Prospects: areas linked to campaigns automatically; who gets which leads — 24 November](#023-prospects-areas-linked-to-campaigns-automatically-who-gets-which-leads--24-november) — **LIVE 24 Nov (217862c + 9cf3587, Railway b0dfcdbe then 80b178fa)**; first run put 55 Douglas Elliman NYC prospects into REBNY #1395 automatically
| **0.22** | [Replies from Tickets, as the inbox the client wrote to — 24 November](#022-replies-from-tickets-as-the-inbox-the-client-wrote-to--24-november) — **LIVE 24 Nov (Railway 972d071a)**; Amy must press Allow replies; first real send not seen
| **0.21** | [Team feedback batch, and Billing for every Account Manager — 24 November](#021-team-feedback-batch-and-billing-for-every-account-manager--24-november) — **LIVE 24 Nov (21c2064, Railway 2f635af3)**
| **0.20** | [A delivered hand-off is an introduction — 20 November](#020-a-delivered-hand-off-is-an-introduction--20-november) — **LIVE 20 Nov 17:57 UTC (7addc52, Railway a7e75e23)**; Introduction-model clients get the Introduction label once a live hand-off has gone; first real one not seen yet
| **0.19** | [Inbox health rules on Add to campaigns and Assign — 20 November](#019-inbox-health-rules-on-add-to-campaigns-and-assign--20-november) — **LIVE 21 Nov (2be7e46, Railway 59e19820)** — BUILT on feat/inbox-health-assign (with the Duplicate & Renew tightening underneath), NOT deployed
| **0.18** | [Billing-cycle auto-pause — 20 November](#018-billing-cycle-auto-pause--20-november) — **LIVE 21 Nov as a dry run (2be7e46, Railway 59e19820)**; 0054 run 21 Nov; dry run unless OS_CYCLE_PAUSE=1; needs migration 0054 before it can act
| **0.17** | [Tickets — client emails in the team's Gmail, shared and tracked — 20 November](#017-tickets--client-emails-in-the-teams-gmail-shared-and-tracked--20-november) — **LIVE 20 Nov (7358626, Railway 176b50d3)**; Amy connected 21 Nov; reading pane redesigned, LIVE 21 Nov (20c4c85, Railway 6de41125). Only a verified client address's own words are kept (since 25 Nov every other email goes to Others, §0.26). Each person connects their own Gmail on Connected inboxes |
| **0.16** | [Duplicate & Renew Campaign — 19 November](#016-duplicate--renew-campaign--19-november) — LIVE 19 Nov (c2ce76a; 4a3c6d4 fast refusals + pool top-up rule; ff88f32 = Railway d98c1b63: every lead goes, stopped on the old campaign); nothing renewed for real yet
| **0.15** | [Inboxes: Bounce rate, Sync with EmailBison, deleted inboxes; Instantly switched off in Campaign Analytics — 19 November](#015-inboxes-bounce-rate-sync-with-emailbison-deleted-inboxes-instantly-switched-off-in-campaign-analytics--19-november) — live 93944842; one switch brings Instantly back, nothing deleted
| **0.14** | [New portal: Switch portal, for a client on more than one portal — 19 November](#014-new-portal-switch-portal-for-a-client-on-more-than-one-portal--19-november) — one sign-in already opened every portal an email is listed on; now a link moves between them; live 32d4deb1
| **0.13** | [Hand-off page: the two-click Save is red and reads Confirm — 18 November](#013-hand-off-page-the-two-click-save-is-red-and-reads-confirm--18-november) — "the save button has gone inactive"; live 96b11ee5. The Inboxes work (Bounce rate, Sync, deleted inboxes) is built on a branch, not deployed
| **0.12** | [The Assistant for Gabriel Castillo, scoped to what he can see — 18 November](#012-the-assistant-for-gabriel-castillo-scoped-to-what-he-can-see--18-november) — opened by name; each tool follows the switch of the screen showing its data; money, commissions, team and the agent database closed to him
| **0.11** | [Brokerage hand-off: Practice or Live per client, Amy, its own menu entry; Bounce rate on Domains — 18 November](#011-brokerage-hand-off-practice-or-live-per-client-amy-its-own-menu-entry-bounce-rate-on-domains--18-november) — going live for a client is a choice on the page now (the Railway list is gone); Hassan's Bounce rate column merged; check who made the live deploy before deploying
| **0.10** | [Market: Avg. sales price filter and column, 17 November](#010-market-avg-sales-price-filter-and-column-17-november) — the agent database's last-12-months average sales price as a range filter and a sortable column; answered from memory only once proven against the database
| **0.09** | [Demo Portal card links to the new portal, 17 November](#009-demo-portal-card-links-to-the-new-portal-17-november) — Client Portals' Demo card shows, copies and opens `os.brokerstaffer.com/crm-preview?client=<id>`; it opens after sign-in only
| **0.08** | [Billing page on a shared card, 17 November](#008-billing-page-on-a-shared-card-17-november) — a client whose card also pays for another client (Douglas Elliman Las Vegas + Los Angeles) sees its own subscription's invoices; invoice numbers link to Stripe
| **0.07** | [Campaigns: clients edit their own emails, 17 November](#007-campaigns-clients-edit-their-own-emails-17-november) — the portal's Campaigns tab; rules enforced on the server; live in EmailBison at once; Demo Portal first (migration 0052), real portals behind `OS_PORTAL_CAMPAIGNS` (set to `all` 23 Nov)
| **0.06** | [Pay per lead: the portal's Billing page, and prospect adds EmailBison never applied, 16 November](#006-pay-per-lead-the-portals-billing-page-and-prospect-adds-emailbison-never-applied-16-november) — pay-per-lead portals show their periods and leads; the sync counts an add done only when the campaign's own list shows it; Hetherington's 23 missing prospects put back
| **0.05** | [Inboxes: replies and positive replies, by inbox and by domain, 14 November](#005-inboxes-replies-and-positive-replies-by-inbox-and-by-domain-14-november) — three Master Inbox columns on every inbox and a Domains view ranked by positive replies; positive = marked Interested in Master Inbox |
| **0.04** | [A stop label from the selection bar stops the person, 14 November](#004-a-stop-label-from-the-selection-bar-stops-the-person-14-november) — Hostile / Unsubscribe / Do Not Contact / Add to Blocklist applied to several conversations at once now block and unsubscribe each person, as one conversation always did |
| **0.03** | [Stripe: a new client's customer found, and new payments in the bell, 6 November](#003-stripe-a-new-clients-customer-found-and-new-payments-in-the-bell-6-november) — payments never make clients; after onboarding the OS finds the customer by email and asks to confirm it in one click; the bell says what it found |
| **0.02** | [Don't bill a lead, and holding replies over the cap, 6 November](#002-dont-bill-a-lead-and-holding-replies-over-the-cap-6-november) — keep one lead off a pay-per-lead bill; over-cap replies now wait in Keep Warm |
| **0.01a** | [Inboxes onto campaigns, 6 November](#001a-inboxes-onto-campaigns-6-november) — add selected inboxes to the campaigns you tick, beside Remove from campaigns |
| **0.01** | [Inboxes off campaigns, and Active inboxes, 5 November](#001-inboxes-off-campaigns-and-active-inboxes-5-november) — remove selected inboxes from every open campaign at once; a second capacity figure on Campaigns |
| **0.1** | [BrokerStaffer OS for Claude, 15 October](#01-brokerstaffer-os-for-claude-15-october) — a read-only connector: admins add the OS to Claude and ask it anything the Assistant can answer |
| **0.2** | [Interested leads → Slack, 14 October](#02-interested-leads--slack-14-october) — one Slack post per conversation newly labelled Interested, to #client-interested-updates; needs Master Inbox migration 0033 |
| **0.3** | [OS feedback batch, 13–14 October](#03-os-feedback-batch-1314-october) — ~45 items across the OS, LIVE 14 Oct (`28d910b`, standalone inbox `840094f`); what each became, what was not done, what was never exercised |
| **0.4** | [Campaign leads: search by office city, and a Location filter, 13 October](#04-campaign-leads-search-by-office-city-and-a-location-filter-13-october) — two asks on the Leads tab; needs analytics migration 097 |
| **0.5** | [Client Portals as its own product, 13 October](#05-client-portals-as-its-own-product-13-october) — its own menu section and Team access switch, deleting one portal, and a count that matches Consistency |
| **0.6** | [SMS alerts for introductions, 13 October](#06-sms-alerts-for-introductions-13-october) — the standalone inbox's SMS switches, now obeyed (and set) by the OS |
| **0.7** | [Master Inbox parity, 12 October](#07-master-inbox-parity-12-october) — twelve things the standalone inbox did that the OS inbox did not; the Clients panel beside a conversation |
| **0.8** | [Navigation clean-up, 9 October](#08-navigation-clean-up-9-october) — removed and renamed screens, Campaign Management, what old links open |
| **0.9** | [What changed on 6–7 October](#09-what-changed-on-67-october) — profile completeness, billing across subscriptions, failed payments and portal blocks, introductions, the assistant |
| **0.10** | [What changed on 30 September](#010-what-changed-on-30-september) — Clients as the master client system, §8 tool views, §15 dictionary, one status visual |
| **0.11** | [What changed on 29 September](#011-what-changed-on-29-september) — Client Health billing cycles and Play/Pause; one look across the OS |
| **0.12** | [What changed on 28 September](#012-what-changed-on-28-september) — the latest work, how it was verified, what is open |
| **0.13** | [Switching off Analytics, Client Health and Onboarding](#013-switching-off-analytics-client-health-and-onboarding) — what is ready, the order, and what needs people |
| **1** | [The estate](#1-the-estate) — repos, Railway projects, hosts, credentials |
| **2** | [Deploying anything](#2-deploying-anything) — the command, and three traps |
| **3** | [The OS itself](#3-the-os-itself) — routing, auth, connectors, schedulers, data model |
| **4** | [Every page in the OS](#4-every-page-in-the-os) — all 34 destinations, screen by screen |
| **5** | [The client's document, section by section](#5-the-clients-architecture-document-section-by-section) — Objective and §1–§23 |
| **6** | [What is left](#6-what-is-left) — grouped by who can unblock it |
| **7** | [Runbook](#7-runbook) — re-measure, read the roster, change a status, add a client |
| **8** | [Traps that have already cost time](#8-traps-that-have-already-cost-time) |
| **9** | [Open questions for the client](#9-open-questions-for-the-client) |
| **10** | [Reference](#10-reference) |

If you read only two things: **§0** for orientation and **§6** for what to pick
up on day one.

---

## 0. Read this first

BrokerStaffer runs its client operations on five separate web tools. Each one
grew its own client list, its own "Add Client" button and its own idea of a
client's status. The client wrote a 23-section specification —
*Client Data & Platform Architecture* — whose thesis is one sentence:

> ONE CLIENT → ONE MASTER RECORD → ONE SOURCE OF TRUTH → MULTIPLE CONNECTED TOOLS

and whose stated objective is blunt about what that means:

> The objective is not simply to "connect" our tools.
> The objective is to eliminate the concept of separate client databases.

**BrokerStaffer OS** (`os.brokerstaffer.com`, this repo) is the answer to that
specification. It is a Next.js app that does two things at once:

1. **It is the master client system.** `os_clients` is the one client list.
   Every other tool's client row resolves back to a row in it. Status is set
   here and propagates outward.
2. **It is a workspace that re-implements the five tools' screens** over those
   tools' own databases, so people can work in one place.

The critical thing to understand before you change anything:

> **The five standalone tools are still live and clients still use them.**
> The OS did not replace them. It sits alongside them and shares their
> databases. A change that breaks a standalone tool breaks a customer.

Client portals in particular (`portal.brokerstaffer.com/<token>`) are used by
paying customers daily. **A portal token must never change** — a churned
client's portal URL still has to exist and simply refuse to open, so that
reactivating restores the same address.

### How the whole thing fits together

Read this bit slowly; everything else follows from it.

```
                      ┌──────────────────────────────┐
                      │   os_clients  (52 rows)      │   ← THE master list
                      │   name · status · aliases    │     lives in Master
                      │   mi_id · ch_id · an_id      │     Inbox's database
                      │   orch_id · §6 fields        │
                      └───────────────┬──────────────┘
                                      │  one row links to each tool's row
        ┌───────────────┬─────────────┼─────────────┬──────────────┐
        ▼               ▼             ▼             ▼              ▼
   Master Inbox    Client Health   Analytics    Database      Onboarding
   + portals       (50 rows)       (53 rows)    (44 rows)     (orchestrator)
   (57 rows)
        │               │             │             │              │
        └───────────────┴─────────────┴─────────────┴──────────────┘
                                      │
                      ┌───────────────▼──────────────┐
                      │  BrokerStaffer OS            │  ← one workspace that
                      │  os.brokerstaffer.com        │    renders all of them
                      └──────────────────────────────┘
```

**The row counts differ on purpose, and the arithmetic balances.** This is the
first question everybody asks, so here it is in full — measured 26 Sep:

| Tool | Rows | = clients | + second rows | + not a client | clients absent |
|---|---|---|---|---|---|
| Master Inbox | **57** | 51 | 2 | 4 | 1 |
| Client Health | **50** | 50 | — | — | 2 |
| Analytics | **53** | 48 | 2 | 3 | 4 |
| Database app | **43** | 43 | — | — | 9 |

* **"Not a client"** — `Demo Portal`, `New client portal`, `Test FUB`,
  `Unknown`, `ZZ Portal Delete Test`. ⚠️ Demo Portal backs the live demo portal:
  **do not delete it.**
* **"Second rows"** — one client, two markets. Properties & Estates (Boston +
  Florida) and SERHANT. PA (base + "15M+"). Legitimate, and the subject of the
  open question in §6.5. The one that was an accident — the Database app's
  `Camelot Realty` beside `Camelot Realty Group` — was deleted on 26 September,
  which is why that tool now reads 43 = 43 exactly.
* **"Absent"** — every one is a churned, paused or still-onboarding client.
  **Not one active client is missing from any tool**; all 32 are in all four.

§2 sets the test as "never 40 in one system, 38 in another". What it actually
asks is that every tool can *identify the same clients* — which holds. The
Consistency screen now proves it row by row rather than asking you to trust it.

**Two jobs in one app.** The OS is simultaneously:

1. **The master system** — it owns `os_clients`, and status set here propagates
   outward to the other tools and to the customer's portal.
2. **A workspace** — it re-implements the five tools' screens over *those
   tools' own databases*, so staff work in one place instead of five.

Job 2 is why this repo is 152,000 lines. Job 1 is what the client's document is
actually about.

**Nothing was switched off.** All five standalone tools are still deployed and
still used — by staff and, in the portals' case, by paying customers. The OS
shares their databases rather than replacing them. That constraint explains most
of the design decisions you will find odd otherwise.

### Vocabulary

| Term | Means |
|---|---|
| **Master record** | a row in `os_clients` — the one canonical client |
| **Tool row** | that client's row inside Master Inbox / Client Health / Analytics / Database |
| **Link** | an id column on the master record pointing at a tool row (`mi_client_id`, `ch_client_id`, `an_client_id`, `orch_client_id`) |
| **Alias** | another spelling of a client's name, recorded so tools that match by name still resolve. 21 spellings across 19 clients |
| **Propagation** | writing a status change outward to every tool that needs it (`status-propagate.ts`) |
| **Drift** | the tools disagreeing — different status, a missing row, a duplicate, an unknown spelling |
| **Portal** | the customer-facing page at `portal.brokerstaffer.com/<token>`. One client can have several |
| **Lifecycle status** | onboarding / active / paused / churned — *is this still a client?* |
| **Onboarding status** | the Database app's pipeline stage — *how far through setup are they?* Different question, and the two both use the word "paused" |

> The last two rows of that table are the single most common source of
> confusion in this codebase. They are different fields with overlapping
> vocabulary, and §8 of the client's document asks for **both** to be visible.

### Where the project stands in one line

Scored against §22, the client's own Definition of Done: **19 of 25
requirements met**, 5 partly met, 1 not met — and the one unmet requirement is
deliberate, not outstanding: the standalone tools keep their own Add Client
buttons because they stay live and clients use them. See §6 for what remains.

---

## 0.0 SECURITY — staff pages open without signing in (found 22 October)

**What:** the 22 Oct audit found that ANY staff address ending in an image
extension opened without a session: `GET /portals/x.png` returned the full
Client Portals admin page — every client's portal link in it (a link alone
opens that client's live portal, writes included) — and `/inbox/all-email/x.png`
the inbox list, `/clients/weekly/x.png` Client Health. Also `/portal-signin/x`
and `/login/x` rendered the staff Home page. Confirmed on the LIVE site with
plain GETs (200, 408 KB, 57 portal-token mentions); old — the proxy matcher
has skipped image extensions since long before 21 Oct.

**Why:** (1) the proxy matcher skipped `.*\.(svg|png|jpg|…)$`; (2) the public
paths were prefixes; (3) the catch-all page trusted `x-bs-user`/`x-bs-grants`
request headers instead of verifying the cookie.

**Fixed** (0307cc1 on main; the same fix alone on branch
`hotfix/access-check-22oct` = e301749, built on 354f94e, the version live
since 20 Oct): exact public paths; the matcher runs on everything but Next's
build files and the three real static files; the page verifies `bs_sso`
itself and repeats the switch check; nothing reads `x-bs-*` any more.
`proxy-public.test.ts` pins all three. Verified on production builds of both
main and the hotfix: every probed address → /login (or 401) even with forged
headers; the sign-in pages, favicon, icon and logo still served; signed-in
staff open every page as before.

**DEPLOYED 22 Oct.** Railway's own security incident (status.railway.com
QH8L8B3E) had invalidated every Railway API token; the user created a new OS
project token. The hotfix went first (deployment 8b97f56a, on 354f94e — the
version live since 19 Oct 21:43 UTC), verified live (every probe → /login or
401 even with forged headers; webhooks, connector and static files fine;
staff 13/13), then main (c94ebf1b, 34cd24a). Live after main: access probes,
staff 13/13, all eight browser suites against the live site 178/178, a relay
sample in the agreed format delivered to admin@outreachify.io, client sign-in
by real email (link and code) 18/18, Amy refused Live (403). Still off on
Railway: OS_BROKERAGE_RELAY_LIVE_SEND, OS_CLIENT_SIGNIN,
OS_PORTAL_BLOCK_ENABLED, the Turnstile keys (waiting on the client's
hostname). Open decisions for the user: whether to change the client portal
links (anyone who found the hole could have copied them), and Railway's
recommendation to revoke the secrets stored in Railway.

---

## 0.37 Client portal: big Prospects lists load, Select all leave-out, Market protection — 3 December

**The asks (Gabriel, 3 Dec).** (1) "The Keyes portal: I added a large number of new prospects, and now the Prospects
section isn't loading." (2) "When selecting all agents in a list, clicking on an individual agent to deselect them
clears the entire selection." (3) "Could we prevent agents already in My Agents, DNC, or the Pipeline from having their
status removed directly from the Market section?" Earlier the same day the staff daily agent cap was removed
(data-guard.ts staff `rowsPerDay: Infinity`, Railway 6b1bacd0); clients were never capped.

**What changed.**
- **Big lists load** (`lib/crm-preview/bulk-read.ts`, new): Keyes moved 84,386 agents to Prospects in one click and the
  page read everything one request after another (minutes). Now the moved-prospects list is read in waves of pages
  (order rebuilt exactly as `added_at desc, agent_id`), agents by id 250 a request, 8 at once, and remembered **by
  agent** (`agentMemory`: an agent is read once; a growing list reads only its new agents; after 10 minutes served as
  it was while read again in the background; at most 200,000). Measured live: first load 38 s, then about 2 s.
- **Select all, then untick** (`market.tsx`, `setup.tsx`): after Select all, unticking leaves out only that agent;
  sent as `except` (at most 5,000, `MAX_EXCEPT` in market-model.ts) on `market.moveAll`, taken out on the server
  (`withoutExcept`, demo-market.ts). Count reads "X of Y selected". Market, Prospects and every Setup step.
- **Market protection** (`keepListed` on `market.move` / `market.moveAll`): every move from Market and Prospects leaves
  agents on My Agents, the DNC List or the pipeline exactly where they are (same matching as the List column:
  email, name without email, DNC company domain). The answer says how many stayed and to change them on that page.
  Their row's list shows a shield and no menu. The Setup wizard's own My Agents and DNC steps do not send it and
  change those lists as before. "Remove from all lists" from Market therefore only ever takes agents off Prospects.

**Verified.** 492 portal tests (new: bulk-read.test.ts, Select all less unticked, Market protection to every list,
one by one and Select all); type check clean. One unrelated failure in the full suite (client-health
cycle-pause.test.ts, fixture cycle ended 1 Dec; fails on main too). **LIVE 3 Dec 14:38 UTC (Railway 52a3a472, branch
fix/portal-prospects-select-protect 7a605b9; on main as 1df427d)** after the 14:30 Client Health slot. Live check, read
only: Keyes Prospects 200, 84,827 total, 38 s cold then 2.1 s; the live page scripts carry `keepListed`, the lock
tooltips and the Select all strings; logs clean.

**Keyes's campaign adds are HELD (3 Dec 17:47 UTC).** The 84,386 moved agents were feeding Keyes's two active
campaigns (#1437, #1438) through the Prospects ↔ campaign sync. Gabriel: "stop the remaining prospects from being added
to the campaigns. I'll review and update the prospect list with a more targeted focus." The user chose to hold, not
cancel. 2,176 went in and stay; the 82,104 waiting adds (`os_prospect_sync`, Keyes portal, action add, status pending)
had `next_try_at` set to 2099-01-01 with detail "Held at the client's request (3 Dec)…". The run only takes rows that
are due, so they wait. No code or env change, no restart; other portals untouched. Backup of each row's previous
`next_try_at`/detail: `~/keyes-hold-backup-2026-12-03T17-47-32-028Z.json` on the user's Mac. New prospects Gabriel adds
go in as normal. **To release** (only when the user says so): set `next_try_at` to null on Keyes's pending add rows with
`next_try_at >= 2099-01-01`. The run then lets the list decide per agent: agents still on Prospects are added and agents
taken off are skipped ("Not on Prospects — not added").

---

## 0.36 Automatic introductions from Nicole — 1 December

**The ask (the client, 1 Dec):** "We need automatic introductions for all non-Pay Per Lead clients to always be sent
from Nicole. Homebase should remain as it is." (After §0.35 the hand-off page could only be switched on for pay per
lead, and the hand-off never sends from Nicole.)

**What it does.** The Brokerage hand-off sweep (relay.ts, once a minute, on the Interested / Meetings Booked label) now
sends one of two things, by billing — never a setting: **pay per lead** (an `os_usage_billing_settings` row) gets the
hand-off exactly as before (Postmark, the agent's reply; Homebase unchanged); **every other client** gets the
**introduction from Nicole**: the Introduce button's own email (`relay/introduction.ts` `planIntroduction` — the
client's wording for the lead's territory and market, the phone/brokerage sentence rewritten when missing, the client's
own subject or "Intro: {first} & {brokerage}", signed by Nicole), sent **From Nicole's mailbox** (intro-sender.ts,
EmailBison sender 1873) through the composer's own send core (`sendOutboundReply`, `relay/intro-transport.ts`), To the
address the agent wrote from, Cc the standing copy (nicole.c@) then the client's introduction contacts for that
territory. Afterwards the conversation is labelled Introduction (as a press of Introduce is: Pipeline entry, Slack,
Follow Up Boss, text). Pinned by tests that run the composer's own HTML and Cc functions: byte-identical to a press.
Not copied (deliberate): whoever the agent copied on their reply.

**Locks, all needed for a real send:** the server switch **`OS_AUTO_INTRO_LIVE_SEND=1`** on Railway `os` (exactly "1";
checked at the decision and again in the transport — the hand-off's OS_BROKERAGE_RELAY_LIVE_SEND does NOT open it);
the hand-off on, practice off (as today); the client switched on AND set Live on the page (two-click Confirm); Automatic
(or one click: a person presses **Send introduction** on the conversation); client active, not billing-blocked.
Without the server switch a Live client is practised, detail "introductions from Nicole aren't switched on on the server
yet", and View email shows the exact email.

**Held or skipped instead of sent (strip + Recent hand-offs say why):** Nicole's mailbox can't send on that platform
(`no_intro_sender` — never another mailbox; Instantly has no live Nicole mailbox); a gap a person would fix
(`intro_incomplete`: no first name, a `{{field}}` that would go out as braces, FAST-style wording with no phone);
nobody at the client with an email (`no_recipients`); no introduction set up (`no_intro_details`); someone already
answered the agent after their reply (`team_replied`); plus every hand-off check (still Interested, DNC, their agent or
staff, already introduced / in their Pipeline, stale, auto-reply, opt-out, hourly cap, once per agent per client).
Right before the send it looks at the conversation once more (Introduction label, label gone, stop label, a reply from
us). Pay per lead unreadable → held `read_error` (which of the two can't be known). Later replies are never forwarded
for these clients (`later_reply_intro`: the client is on the thread). EmailBison 4xx / refused before EmailBison →
`send_failed`, slot freed, Try again; no answer / 5xx / thrown → `send_unknown`, never sent again by itself.

**Other changes:** the page lets any client be switched on again (§0.35's save refusal removed); each row says
"Gets: introduction from Nicole" or "Gets: hand-off (pay per lead)"; Receives / After the hand-off are fixed for
introductions; "This server" shows both switches. The Introduce button refuses once an automatic introduction went
(intro-macro route reads `os_brokerage_relays`; unreadable → button works). A stored record is an introduction when its
`from_address` is not on leads.brokerstaffer.com (`relay/delivery.ts` `storedDelivery`) — no migration. The relay now
also reads `leads.company, title, custom_fields` and `os_clients.intro_subject` (0048, run 5 Nov). Records made before
the deploy keep what they were (practice is final), so Interested replies from 30 Nov to the deploy are NOT sent
automatically: introduce those by hand. No backfill (the sweep only looks at labels from the last 30 minutes).

**Proof (before deploy):** 4,419 tests (6 deliberate breaks caught: no-mailbox fallback, transport env gate, decision
env gate, team-replied, last look, everyone via Postmark); tsc clean; local production build against live data with every
write refused: page 1440/1100/390 clean, View email for an introduction rendered; a read-only preview over 21 days of
real Interested replies: 5 would send (Howe, Jeff Cook ×2, LIV Indy, ChuckTown), FAST held (no phone), one skipped
(team replied). Found while previewing (the Introduce button does the same today, left for the client): Jeff Cook's
saved wording names Lance, Stan and Stewart while a Charlotte lead is copied to Alma only; Howe's wording names Ophelia
while Ophelia, Brandon and Jeff Trynor are copied.

**After the independent review (no blockers; fixed before deploy):** the composer refuses an introduction at Send once
Nicole's automatic one went (asks the intro-macro route afresh; `autoIntroduced` flag), so a composer opened earlier
can't send a second; a "sending" record with no answer for 10 minutes no longer keeps Introduce off; Nicole's channel
must carry its EmailBison sender id and team (send-reply.ts would otherwise fall back to the campaign mailbox's) — held
`no_intro_sender`; the mailbox lookup is strict in the relay (a failed read is `read_error`, retried, not "not
connected"); an introduction isn't sent by itself more than 48 hours after the label (`intro_too_old`); setting an
introduction client Live always asks twice, even while the server switch is off; the unknown-outcome wording points at
Nicole's sent mail in EmailBison (no messages row is written then). Not covered: the standalone Master Inbox's Introduce
button (staff use the OS). Before setting the switch, list every non-pay-per-lead client that is on + Live (+ automatic,
directly or through the global mode): each starts sending at once.

**Going live (the user's word at each step):** deploy (nothing changes: the switch is unset and every non-pay-per-lead
client is off); switch the clients on, Live + Automatic, on the page (the client said all except Homebase) — they
practise; review one or two in View email; set `OS_AUTO_INTRO_LIVE_SEND=1` on Railway `os`; watch the first real one
(EmailBison `/api/replies/<id>` sender_email_id 1873; Railway logs `[auto-intro] SENT`).

## 0.35 Hand-off only for pay-per-lead clients — 30 November

**The rule (the client, 30 Nov):** "All introductions for clients who are not on the Pay Per Lead model must always be
sent from Nicole." Eddy, same day: "Intros from Nicole should always go out from Nicole.c@brokerstaffer.com".
Pay per lead = the client has an `os_usage_billing_settings` row, test or live (the Client Health rule). Today:
Homebase, Hetherington, Premier (churned) and BrokerStaffer's own record (a test row; its own campaigns hand off to
Ryan + Eddy — if that test row is ever removed, BrokerStaffer's own hand-offs stop).

**What happened.** Between 17 and 22 Nov older (introduction-model) clients were set Live + automatic on the
Brokerage hand-off page (Railway logs only go back to 24 Nov, so who set each is not known). Since 18 Nov the page,
not a Railway list, decided Live (§0.11), and nothing tied Live to pay per lead. 22 agents reached non-pay-per-lead
clients by Postmark from 20 Nov; each was labelled Introduction by the hand-off (§0.20), so nobody saw that Nicole
never introduced them (21 of 22: David Kerner, CRA, was introduced by Amy on 20 Nov). Gabriel set the 18 Live
clients to one click on 25 Nov, to automatic on 30 Nov 16:21 UTC, Keyes off at 20:07, one click again at 20:22.

**Data change, 30 Nov 20:30 UTC (the user's OK):** the 16 non-pay-per-lead clients that were on — Bastion, BHGRE Base
Camp, ChuckTown, DE Las Vegas, DE New York, FAST, Howe, Jeff Cook, LIV Indy, Momentum, PRG, Properties & Estates,
RE/MAX Pacific, Rise Tujunga, SERHANT NJ, Toll Group — set off, Practice, one click, through the page's own PUT as
admin@outreachify.io. Still on: Homebase and BrokerStaffer, both one click (the client: "Homebase is fine as it is").

**Code (LIVE 30 Nov 21:23 UTC, 04850ab + 2b26f33, Railway 0eef7b92):** `deliveryMode` takes `perLead`; a hand-off goes
live only for a pay-per-lead client — at the decision, the pre-send re-check (read afresh, so a stale "ready" can't go
on a click), the over-cap release, and the save (409; switching off or to Practice always allowed). Pay per lead
unreadable → held `read_error` and re-checked, never live. `usage-billing/per-lead-ids.ts`. The page shows the switch
disabled with "Pay per lead only — introductions go from Nicole" (54 rows on 30 Nov). Proof: 4,367 tests, tsc clean,
an independent review (its one blocker was this very behaviour change, already true in the data), live checks: overview
perLead present, 0 non-pay-per-lead clients on, page 1440/390 with writes blocked, logs clean.

**Not deployed — the intro-sender guard** (branch `fix/intros-from-nicole`, c7254ff + 499dabf in ~/wt/os-nicole): an
email to a non-pay-per-lead client's introduction contacts must go from Nicole, refused in the send core otherwise.
Held: EmailBison shows Introduce already sends from Nicole, and the review found risks to ordinary sends (a reply-all
with an unchanged subject from Nicole's team has never run; a client-record read blip refuses replies with extra Cc).

**Trap:** `messages.sender` on an OS-sent intro shows the conversation's CAMPAIGN mailbox (send-reply.ts stores
`thread.outbound_sender_email` whatever From was). The real sender is EmailBison's `/api/replies/<id>`
`sender_email_id` (Nicole = 1873). All 15 of Keyes' recent intros went from Nicole.

## 0.34 Full audit of every system — 30 November

**LIVE 30 Nov 18:08 UTC — main `7d4af77`, Railway `e214d8ee`** (deployed right after the 18:00 Client Health slot).
The user asked for a deep audit of every OS system and its UI. Five parallel auditors (security, inbox + Tickets,
campaigns, money, portal + clients + Client Health + jobs + Assistant) re-checked every 23 Nov finding (most had never
been fixed) and reviewed everything since. Full reports: the session scratchpad `audit3/*.md` (security.md lists all
226 state-changing routes with their checks).

**Before deploying:** three independent reviewers read all 86 commits for regressions (no blockers; one refinement
made: Client Health "Emails today" keeps only a failed source's own clients' figures, 7d4af77); tsc 0 errors;
4,386/4,386 tests; the branch ran locally against live data with every outside write refused (proxy rules, connector
smoke 0 problems, 50 pages x 1440/1100/390: 46 issues gone, none new; old vs new timings side by side: no slowdown).
**After deploying:** health 200, the proxy rules re-checked live, connector smoke 66 tools / 0 problems, clean start
(every scheduler started; first Analytics and billing-watch runs ok).

**What changed (headline):** encoded-address permission bypass closed (141 routes); changes with a staff session only
from the OS's own pages (cross-site 403; webhooks, crons, connector, server-to-server unaffected); forged Tickets
senders refused; an introduction's side effects can't run twice; our own emails no longer filed as the lead's;
"Not Interested." no longer Interested; Analytics sync reads every campaign and its lock is a conditional write;
creates never resent after an error; Client Health sync never wipes data on an empty answer; one failing job can't stop
the rest; pay-per-lead never bills a corrected lead; portal notes/entries past 400/1,000; big Select-all no longer
freezes the server; UI fixes (Reply agent tiles, Assistant at narrow widths, Integrations on a phone, chat button
clearance, hand-off header, Home wording).

**Still open — the owner's decisions (patches ready in scratchpad audit3/*/patches):** who may change a client's status
or delete it; staff addresses on portal sign-in lists; Market export for the Client Portals switch; commissions while a
client isn't paying; `ticket_reply` via Claude (text in a ticket could steer it); Sequence tab H2; sign-in throttles;
Amy on named lists; billing in the Assistant for non-Billing-tab admins.

**Live findings, not code:** Database `bison-cron` fails every run since ~20 Nov (`scripts/cron-bison-sync.mjs`
defaults `APP_URL` to the removed web-production-34f4a address; fix = set `APP_URL=https://db.brokerstaffer.com` on
bison-cron, the user's call); no EmailBison campaign sent 26–29 Nov (all completed/paused; renewals since); DNS for
onboarding/clients/analytics still up; Railway now says railway.json keeps working until 2027-01-01.

**Trap learned:** parallel agents in worktrees must never `git stash` (refs/stash is shared; pops swapped changes).

---

## 0.33 Claude connector: Tickets — status, assign, snooze, note, reply — 28 November

**DEPLOYED 27 Nov 21:31 UTC** (Railway 68318525; commits 18ca0f0 + review fixes 20f7f4a), on the user's "deploy. make
sure everything works. I do not want any bugs when client starts using the mcp". ticket_thread is live. ticket_update,
ticket_note and ticket_reply are NOT in OS_MCP_ACTIONS yet: setting the variable was refused by the session's safety
check, so switching them on waits on the user's explicit word.

**Live checks after the deploy (as the owner, read-only):** every one of the 57 read tools answered without an error
(none over 10 s), and all 11 live actions refused a bad target cleanly (camptest3/smoke.mts). That found one gap, fixed
and LIVE at 21:47 (d560205, Railway c332a468): campaign_detail found campaigns only by name, while the campaign actions
call them "#1423". It now takes a number too, and campaigns_for_client gives each EmailBison campaign's number.
The 21:47 swap killed the 21:45 Client Health bison run (its row stays open; the 22:00 cycle ran all three ✓).

**ticket_update + ticket_note switched ON 22:11 UTC** (OS_MCP_ACTIONS + redeploy 6468bd63), on the user's "Yes, switch both
on". Live test through the production connector on test ticket #43 "MCP Integration testing" (Others; the user's own
Gmail, sent to amy@ — mail from outreachify.io never becomes a ticket, the user's first try): Done → Open; the same code
again refused "already used"; assign admin → unassign; snooze tomorrow 09:00 ET → cancel; a code from before the snooze
refused "things changed", nothing done; a note. The ticket's activity shows every step under admin@outreachify.io;
os_mcp_actions has 7 done. #43 ends Open and unassigned (kept for the reply test, then removed).
**ticket_reply ON 22:25 UTC** (redeploy 0b62ad86) after the user's explicit "Yes, switch on and send one test reply"
(the session's safety check had refused it on the earlier, indirect answer). Live test on #43: ONE reply from
amy@brokerstaffer.com to the user's own Gmail, Cc nobody; os_ticket_sends 1 row (sent, actor admin@outreachify.io); the
reply is on the ticket with sent_by; the ticket moved to Waiting; the same code again "already used"; a NEW code for the
same reply got "already sent" from os_ticket_sends with no second email (the review fix, proven live). Live finding,
fixed and deployed 22:38 (a2bf4b1, Railway b96e6ec1): that answer said `sent: true`; it now says nothing new was sent.
**#43 removed** through the screen's own DELETE route as the owner (rows gone, 404; its emails blocked, not re-imported
after Amy's 22:39 sync). Final live smoke: 66 tools, 0 problems, the three ticket actions refuse an unknown ticket.

**OS_MCP_ACTIONS now:** inbox_snooze, inbox_set_label, client_campaigns, campaign_pause, campaign_start, campaign_limits,
campaign_add_inboxes, campaign_edit_copy, campaign_create, campaign_add_agents, campaign_add_agents_stop, ticket_update,
ticket_note, ticket_reply. Still OFF: inbox_reply, inbox_introduce (§0.31). The user's third group:
"Tickets: assign, status, snooze, note, reply as Amy/Eddy". Every action calls the Tickets screen's own functions and is
open to whoever holds the Tickets switch (admins always), as on the screen. Changes are written in the person's own name
on the ticket's activity; os_mcp_actions records that they came through Claude.

- **ticket_update**: ONE change per call (service.ts changeTicket).
  - status: open / waiting / done / not_a_ticket (= the screen's "ignored").
  - assignee: an active teammate by name or email, or "nobody".
  - snooze_until: strict ISO with a zone, at most a year; or cancel_snooze.
  - The confirm is bound to status, assignee, snooze and last_inbound_at, so a client email that arrived after the
    preview blocks it (it must be seen before the ticket is closed or snoozed).
- **ticket_note** (addNote): an internal note. Mentions become "@Full Name" in the note, as the screen writes them, and
  show only in the person's Mentions view (no email or bell exists).
- **ticket_reply** (reply-service sendTicketReply, the reply box's path):
  - It goes from the inbox the client wrote to (only Amy's or Eddy's), to the client, in the same Gmail thread, with the
    signature, the quote and the screen's Cc rule.
  - The confirm is bound to the client's latest email, our last reply, from, to, cc and subject.
  - Its os_ticket_sends id comes from the reply itself (ticket, the email it answers, the inbox, the words). A retry
    after "Gmail didn't confirm", or two codes confirmed at once, get "already sent" / "look in the Sent folder" instead
    of a second email.
- **ticket_thread** (read, the Tickets switch): one ticket's emails, notes, activity and whether a reply can go from Tickets.
- **core.ts**: a used code is reported as used before the arguments and the preview are judged again (every action).
- **inbox_snooze**: the same strict ISO check (a date like 12-01-2026 used to pass as server midnight).

**Live facts (read-only, 28 Nov):**
- Only Amy's inbox is connected (send scope yes); Eddy's is not. So every reply from Tickets today goes FROM AMY's Gmail,
  although Amy was offboarded on 20 Nov. The preview says so.
- os_ticket_sends is empty: no reply has ever been sent from Tickets.
- Mail from our own domains (brokerstaffer.com, outreachify.io, opslabs.ai, ascense.io) never becomes a ticket, so a test
  ticket needs mail from an outside address.

**Checks.**
- 4,202 tests pass (tickets.test.ts 18 + a core test); the production build passes.
- An independent review: 2 should-fix (a second send across two codes; a new client email not blocking a change) and
  5 nits, all fixed.
- Guarded local run over the connector route on live data (scratchpad mcpact/serve-local-tk.mjs + tk-e2e.mts), twice:
  every preview and refusal correct on Jeff Cook #37 and Others #42, 0 writes. The only refused calls were Google token
  refreshes from reading Amy's signature, which the screen does too.

**To go live (the user's word for each):** deploy; switch on ticket_update + ticket_note; live-test them on a test
ticket; ticket_reply only after one real send to our own outside address, from Amy's inbox, with the user's OK.

## 0.32 Claude connector: create a campaign, add agents from the agent database — 28 November

**LIVE since 27 Nov 20:09 UTC** (deploy 98b240ca, on the user's "deploy"). The three actions were added to OS_MCP_ACTIONS
by redeploy a95e3ff0 (20:11). The client asked: "what about creating a campaign
and using leads on the database?" The user: all campaigns (a client's or BrokerStaffer's own), no limit on the number of
agents, and the OS's own path with no enrichment (picked over the Database app's Send to campaign, which was idle since 22 Oct
and spends credit). Migration 0059 (os_campaign_agent_jobs + items) was run by the user on 28 Nov.

- **campaign_create:** a draft copy of the team's setup template, or a named campaign, or a blank one; renamed.
  - It is recorded in Campaign Analytics right after EmailBison makes it, so a retry never makes a second one.
  - For a client: its client fields are filled (a failed fill is a note, as at setup) and it is tied in Campaign Analytics.
  - The copy's healthy inboxes are attached. It is never started.
- **campaign_add_agents** (admins only: it needs both Agent Search and Campaigns):
  - The filters are search_agents' own (resolveAgentQuery, lifted out unchanged: 10/10 answers identical, main vs branch)
    plus "has an email". The preview shows the count, which is checked equal to search_agents (1,625 = 1,625).
  - A filter that narrows WHO is required.
  - Confirmed, one job is recorded. The every-minute run (lib/clients/campaign-agents/run.ts, OS_CAMPAIGN_AGENTS=0 pauses it):
    - collects every match through fn_filter_ids, in its stable md5 order, 100k per call;
    - then adds 200 per run through prospect-sync's addInto, exported with types only: the database's own email; a lead
      already in another campaign added as it is; bounced and unsubscribed left out; the attach named "<email> via Claude";
    - for a client's campaign (the client looked up each batch): its DNC List, My Agents and pipeline across all its
      portals (usage-billing portalsOf) are left out, checked against the address actually emailed too, and agents
      already in its other campaigns are not added twice;
    - a failing batch counts a try; collecting failing 5 times stops the job; a finished or deleted campaign stops it; the bell rings when done.
- **campaign_add_agents_stop** (admins): what is done stays; the rest are not added.
- **campaign_agent_jobs** (read, admins): progress, and why agents weren't added.

**Checks.**
- 4,183 tests pass; the production build passes.
- An independent review: nothing serious; its 7 findings were fixed (retries counted, the client re-checked, the portal lookup,
  the emailed address, stop, no duplicate create, wording / count binding / narrowing).
- Local end to end over the connector route on live data, with every outside write refused: all previews and refusals correct, 0 writes.
- Real client lists load (Howe: 248 addresses, 406 names, 2 domains).

**Live test, 27 Nov (through the production connector, as the owner; scratchpad camptest3/):**
1. campaign_create made #1423 "ZZ TEST Claude connector 3 (delete me)": a draft, 8 steps, 26 healthy inboxes (EmailBison
   lists inboxes 15 per page; meta.total said 26), history "create … via Claude". Never started.
2. campaign_add_agents (zip 85249, already in a campaign, $3M+ sales; 10 matched): job 4a6fee23 collected and added all 10
   in about 2.5 minutes. EmailBison showed 10 leads; the campaign stayed a draft with 0 sent. History said "attach-leads
   admin@outreachify.io via Claude", and the bell rang.
3. A second add (Boulder, CO) was started, a third was refused while it ran ("already being added"), and the stop worked:
   job 09b5923a "Stopped by admin@outreachify.io via Claude", 0 added. 75 seconds later it was still stopped.
4. #1423 was paused and deleted (404 after 20 s). The snapshot of all 459 campaigns was identical before and after (id,
   name, status). The half-hourly sync marks the deleted campaign in Campaign Analytics, as it did for #1421 and #1422.

**Trap found: "already in a campaign" does not mean EmailBison already has the lead.** The agent database's in-campaign
flag is v_agent_campaigns, which unions bison_client_leads and instantly_client_leads. All 10 test agents were only in
Instantly campaigns (Howe Realty Group (2) - Maricopa, Brokers), so EmailBison made 10 NEW lead records (ids 208523 to
208532, created 20:16:45 UTC 27 Nov). No email was sent, and since #1423 was deleted they are in no campaign. They are still
in the workspace: deleting them waits on the user's OK. This is correct behaviour for the action (a new lead is made the
way Prospects makes one); it only broke the test plan's assumption.

**Not changed:** reply and introduce stay OFF (§0.31).

## 0.31 Claude connector: more actions — positive replies, introduce/reply, labels, one campaign — 27 November

**LIVE since 27 Nov**, on the user's "deploy and do proper testing of everything. I do not want any issues or bugs".
Deploys: da3024f8 at 16:38, then fixes found in testing (dc91d47e 17:08, d8b61e0b 17:24, and bb8ef155 at 17:53). Every
deploy was timed between Client Health sync slots. OS_MCP_ACTIONS now = inbox_snooze, inbox_set_label, client_campaigns,
campaign_pause, campaign_start, campaign_limits, campaign_add_inboxes, campaign_edit_copy. inbox_reply and
inbox_introduce stay OFF until one real send is verified. None of our own conversations has a live mailbox (each was
sent from a mailbox since deleted), and none is safe to introduce.

**How it was tested.**
1. An independent review of the whole branch found nothing blocking; its 6 findings were fixed.
2. A production build, then the connector's HTTP route end to end against a LOCAL server with live settings and every
   outside write refused (scratchpad mcpact/serve-local.mjs + guard-server.mjs + local-e2e.mts). 0 writes attempted.
3. Live on a test campaign (#1422 "ZZ TEST Claude connector 2 (delete me)", Sundays 03:00–03:30 ET only, our own lead):
   limits, copy (main email, three A/B versions, a reply email), add inboxes, start, resume, pause, a second start
   refused, a used or old code refused. 0 emails sent.
   - #1422 was deleted (404).
   - Snapshot of all 459 campaigns before/after: identical.
   - Every change is in campaign_audit_log as "admin@outreachify.io via Claude".

**Bugs found by testing, fixed before switching on.**
- Introduce was offered on an Instantly conversation, and opened "Hey ," for a nameless lead. Both are refused now.
- A subject change on a reply-in-thread email answered "already says that". It is now refused, with the reason.
- A reply could be sent twice from two previews. Confirms are now bound to the newest sent email. An introduction sent
  but never labelled is not sent again.
- campaign_pause:
  - A pause sent while EmailBison was still starting a campaign (queued) was undone when the start finished.
  - The pause used Campaign Analytics' cached status, which a sync had just overwritten, so it refused an active campaign.
  - Now: refused while queued or launching; it acts on the live status (applyCampaignAction's new optional liveStatus,
    which the screens don't pass); and the status is read back 5 s later.
  - The screen's own Pause has the same two weaknesses (queued, cached status). Not changed; raised with the user.
- A reply from a mailbox EmailBison no longer has failed at send. It is refused in the preview now. The user: "almost everything except
billing changes". Client status changes are left out, because they pause and resume Stripe billing. Each action is off until it
is named in OS_MCP_ACTIONS, and each uses §0.29's preview, then a signed code, then one confirm.

| Action / tool | What it does | Runs the OS's own |
|---|---|---|
| positive_replies (read) | A client's positive replies (Interested or Introduction), the Inboxes page's rule | tools-positive.ts |
| inbox_set_label | Now every label, with its effects in the preview (hand-off, Slack alert, per-lead bill, stop). It never sets Introduction and never relabels from it | label-policy.ts |
| inbox_introduce | The Introduce hand-over: the whole email previewed, sent from the intro mailbox, then labelled Introduction | reply agent's planHandover + sendOutboundReply |
| inbox_reply | A reply in the conversation, from its own sender | sendOutboundReply |
| campaign_pause | Pause one EmailBison campaign; the preview shows its live status | campaigns/actions.ts |
| campaign_start | Launch a draft or resume a paused campaign, with the Launch tab's live checks; a paused or churned client is noted | launch-load.ts |
| campaign_limits | Daily send limit / new leads per day, the two sent together | settings-rules.ts + settings-update.ts (moved from the route, unchanged) |
| campaign_add_inboxes | By tag or addresses; only healthy inboxes go on (attach-health) | inbox-add-run.ts (moved from the route, unchanged; its 11 tests pass) |
| campaign_edit_copy | One email's subject and/or text, or one of its A/B versions; only that step is written, by id | the client portal editor's planCopySave (live since 23 Nov), with its rules: 125 words, 60-character subject, no links |

A campaign is found by its number, or by a name that matches exactly one EmailBison campaign. Several matches are listed
and nothing is done. Instantly is excluded (no longer used). Every change is in campaign_audit_log as "<email> via Claude".

**Checks.**
- Tests: 4,162 pass.
- Live previews, never confirmed (scratchpad mcpact/campaign-previews.mts, with every outside write refused except one
  read-only database function): pause, start, limits, add inboxes and edit copy all previewed correctly on real
  campaigns, and 0 writes were attempted. The add-inboxes preview takes about 30 s, because its health reads are the screen's own.
- Introduce/reply live test: waits for the user's pick (a temporary test client with our own addresses, or the first
  real use).

**Seen 27 Nov while testing (not changed):** EmailBison has no active campaign: 53 paused, 18 draft, the rest finished.
Daily sends were 9,000 to 19,000 through 24 Nov, 3,439 on 25 Nov, and none after. The OS history has no bulk pause, so it
was done outside the OS or the campaigns ran out of leads. 26 Nov was Thanksgiving. Raised with the user.

## 0.30 Prospects: Remove takes agents off at once — 27 November

**LIVE 27 Nov 15:24 UTC (main 1016473 = Railway fd7dc9d8)**, on the user's "deploy". It was timed after the 15:15 Client Health
sync. Afterwards: health 200, logs clean, the 15:30 sync ran 3/3, and the Prospects queue had none due. It can't be
live-tested without changing a client's data, so watch for `[crm-preview] prospects let go` on the next real Remove. Gabriel (Slack, 27 Nov): "I have to click the
Remove button at least four times before it actually removes them" (Team Leaders and Managing Brokers on clients'
Prospects).

**Why it happened (live data, read only).** A real client's Prospects is the agent database's record of its campaign
leads (v_agent_campaigns = bison_client_leads + instantly_client_leads). Remove recorded the change for the
prospect-sync run, and the run dropped the record only after taking the leads out of EmailBison. On 26 Nov that took
2 to 44 minutes (median 19). Meanwhile the list looked unchanged, so Gabriel removed the same agents again and again: 195
of BHGRE Base Camp's 6 times each, one of Bastion Realty South's 32 times. And an agent also listed in an Instantly campaign
never left at all, because the run says "Instantly — not reached from here" and keeps that record. That was 646 of Bastion's
and 75 of BHGRE's on 27 Nov. Instantly is no longer used: its last send was 8 Sep, and the Database app's Instantly sync
last ran 22 Sep. The Database app's EmailBison sync last wrote on 20 Nov, so the OS's own drop is the only thing that
updates these records now.

**The fix.**
- `prospect-sync/agents.ts` `forgetListings`: the save drops the record at the click, only once the removal is recorded
  for the run with the sync on for that portal. EmailBison records are dropped only for the campaigns routed to this
  portal (`fitsPortal`, the run's own rule). Instantly records are dropped for all of the client's Instantly campaigns
  the portal showed the agent in. The run still takes the leads out of EmailBison from the campaigns recorded with the
  removal, and rings the bell when it can't.
- `run.ts` also drops the Instantly records (a backstop) and words it "Instantly, no longer used — only taken off the
  list".
- `market.ts` `forgetClientSet`: Market's held campaign set is let go, so its labels follow at once.
- **The lead-list trap** (`leadListWouldShow`). The agent database's search lists the client's campaign leads, or its
  lead list (orch_client_leads) while it has no campaign leads at all. 17 of 57 linked clients have such a list, up to
  5,977 agents. Neither the click nor the run ever drops a client's last records while it has one: they stay, and the
  run rings a warning bell. This trap was already reachable through the run's own drop since 2 Nov. A cheap count comes
  first (one per 150 agents); only a drop near the client's last records is counted exactly.

**Tests.** 4,148 pass. Live dry run: the branch's real code ran on live data with every delete intercepted. It selected
exactly the expected records: only each client's own, 0.1 to 0.5 s a click (about 1 s for 251 agents at Rise Real Estate
Antelope, a client with a lead list).

**One-off clean-up: DONE 27 Nov, ~15:40 UTC, on the user's "Yes, clear them".** The plan was rebuilt just before and was identical.
Every row was backed up in full to ~/brokerstaffer-audit-2026-11-23/prospects-letgo-backup-2026-11-27.json, then deleted
by row id: 742 deleted, 0 left. Prospects afterwards: Bastion 0, BHGRE 3,845, Douglas Elliman New York 2,328, Hetherington
379, with none of the cleared agents in any of them. Script: scratchpad mcpact/letgo-cleanup.mjs. It refuses on another
client's row, the lead-list trap, a lead back in its campaign, or a count that differs from the plan. 742 records listed
agents that were already taken off Prospects, all of them stale:
- 734 Instantly records: Bastion 648, BHGRE 76, Douglas Elliman New York 10.
- 8 EmailBison records at Hetherington: taken out on 6–10 Nov and re-written by the Database sync on 20 Nov; EmailBison
  no longer has them in that campaign.

Bastion's would leave it no campaign records. It has no lead list and no moved prospects, so its Prospects would be
empty, which is what Gabriel's 2,721 removals asked for. Scripts: scratchpad mcpact/letgo-dryrun.mjs (plan) and
letgo-live-dry.mts.

## 0.29 Claude connector: actions, previewed then confirmed — 25 November

**DEPLOYED 25 Nov 20:57 UTC (4ce0a38 = Railway f6642bf6) with every action switched OFF** (OS_MCP_ACTIONS unset), on
the user's "deploy". Migration 0058 run by the user first (checked: table empty, service key in, anon refused). After
the deploy: os_guide still says READ-ONLY; recent_replies returns thread_id; inbox + a conversation load (3/3, writes
blocked); logs clean; the 21:00 Client Health sync ran normally. Commits: d4139f8 refactor, 0bcbf8c actions. Eddy (Slack, 25 Nov):
"I am looking for the ability to take actions directly from Claude". The user picked the first set: inbox label +
snooze, pause/resume a client's campaigns; who: admins + people by name.

- **Actions:** `inbox_set_label` (thread_id, label), `inbox_snooze` (thread_id, until with time zone, note, or cancel),
  `client_campaigns` (client, pause|resume: ALL of the client's sending campaigns, Client Health's Play/Pause).
- **Two calls each** (`lib/mcp/actions/core.ts`). Without `confirm`: nothing changes; a preview in words + a code. The
  code is a signed token (`tokens.ts` kind "action", 10 min) bound to the person, the action, its exact arguments and
  what the preview showed (`bind`: current label; the exact campaigns). With it: checked again from scratch; if the
  preview changed (relabelled meanwhile, a campaign launched), nothing is done and a new preview comes back; the nonce
  is claimed in `os_mcp_actions` BEFORE acting (never twice) and the row is the record ("<email> via Claude").
- **Same code as the screens:** `inbox/set-label.ts` + `inbox/snooze.ts` (the routes' bodies moved verbatim),
  `planToggle` / `applyToggle`. **Same people:** the screen route's switch (grantsForRequest: inbox / clients), admins always.
- **Labels allowed (batch 1):** only those that move nothing outside the OS or on a bill. Refused: TO Interested or
  Meetings Booked (relay TRIGGER_LABELS: hand-off, Slack alert, per-lead billing; Meetings Booked = billed call), TO
  Introduction (client portal entry), TO Hostile / Unsubscribe / Do Not Contact / Add to Blocklist (stop the person),
  FROM Introduction (deletes the portal entry), and ANY change on a conversation EVER marked Interested or Meetings
  Booked (label_history): per-lead billing counts it unless its label NOW is a correction (Not Interested, Not
  Qualified, Broker/Owner…), so a relabel can add or remove it from a bill (`usage-billing/leads.ts`).
  `label-policy.ts`; unreadable history = treated as ever-positive (refused).
- **Switch:** `OS_MCP_ACTIONS` = comma list of action names; unset = no action tools, the briefing still says
  READ-ONLY (exactly as before). Each can be turned on/off with a restart.
- **Access:** connector = admins + `named-pages.ts` "claude-connector" (EMPTY: Eddy names people). Named people read
  only what their switches open (the Assistant's `viewer.ts` rules, `toolSchemaFor`/`handlersFor`) + scope note.
- `recent_replies` and `search_conversations` now return `thread_id`.

**Tested:** unit 4,141 (core 8, label-policy 3, switch 1, actions 5 with the real specs, connector scoping 5); tsc
clean; 3 deliberate breaks caught. Live READ-ONLY run of the real previews against production (no confirm; audit refused
claims; outside writes refused: none attempted): the right lead, client, label and Eastern time; Interested and
Meetings Booked refused; campaign plans read from live statuses.

**Go-live (each on the user's word):** deploy (switch off: nothing changes) → the user runs
`migrations/0058_mcp_actions.sql` → set `OS_MCP_ACTIONS=inbox_snooze` first, `railway redeploy`, try one snooze +
cancel on a conversation the user picks → then `inbox_set_label`, then `client_campaigns` (only on a client the user
picks). How a snooze comes back (unchanged, the same as the inbox's own Snooze): when its time has passed and someone
opens Master Inbox › Reminders, which fires due reminders and reopens their threads (screens/master-inbox/reminders.tsx;
the comment in lib/tools/master-inbox/reminders.ts saying the OS never fires them is out of date). The screen's own
snooze route is threads/[threadId]/snooze: same writes, plus the inbox user id (none for OS users).

## 0.28 Client Health's database moves into the Master Inbox project — 25 November

**Why:** cost. Client Health has its own Supabase project (`fjmxbhcxvkyimgyispaf`, ~13 MB). With its standalone app
off (24 Nov), only the OS uses it. Moving its six tables into the Master Inbox project lets that project be closed:
about $10/month if it is a paid Micro project in a shared org, $25+/month if it sits alone in its own Pro org, $0 if
it is on the free plan (billing not yet seen; ask the user).

**LIVE 25 Nov 18:56 UTC (ace512b = Railway e6c8552a, CLIENT_HEALTH_DB=master-inbox on `os`)** on the user's "go but please
make sure nothing breaks". The user ran 0057 and exposed `client_health` first (checked: 6 empty tables, service key in,
the browser key refused, public tables unchanged). After the 18:45 sync: copy (57 / 1,248 / 339 / 2,664 / 20 / 61,014
rows), verify identical, the 8 readers byte-identical against the REAL Master Inbox project, the live screens' data
recorded. The switch was set with --skip-deploys, then one deploy (one restart), live before the 19:00 slot. After:
verify identical again (no edits in between), the live screens' data identical, 6/6 pages (Home, Clients, both Client
Health screens, Consistency), logs clean. 19:00 sync: all three steps ok IN client_health; the old project got 0 runs
(sync_runs still 61,014). The corofy step took 3.5 min vs ~1.75 before (per-row writes; MI CPU 2.7%); watch it.
**The old project (fjmxbhcxvkyimgyispaf, "brokerstaffer's Project" on the invoice, ~$10/month) is untouched and
unused: delete it in Supabase from ~26 Dec, after a final dump.** Built on Its paging and
status-date fixes went live first (§0.27): a copy's new stored order would otherwise have changed which rows the
unpaged reads returned.
- **The merge, switched off:** `migrations/0057_client_health_schema.sql` creates schema `client_health` in
  the Master Inbox project (same tables, triggers, indexes; service role only; RLS on; the toggle log's ids from 1000).
  `CLIENT_HEALTH_DB=master-inbox` points the one getter (`client-health/supabase.ts`) at the Master Inbox URL + key with
  that schema; unset = Client Health's own project, as today. `scripts/client-health-merge-copy.mjs` copy | verify |
  delta (SRC_/DST_SCHEMA swap it for a rollback).

**Tested locally (nothing written anywhere live):** the 20 Client Health migrations replayed; 0057's structure identical
to them (182/182 lines) and to the live columns; 0057 re-runs cleanly; browser keys refused, service key allowed.
Copy of the live data (57 / 1,248 / 339 / 2,664 / 20 / ~61k rows) in 46 s, verify identical, and verify catches a
one-number change. The OS's eight Client Health readers (dashboard, statuses, weekly feed, onboarding check, billing
cycles, consistency reports) give byte-identical output old vs merged, through a proxy that sends client_health to the
local copy and everything else to the live Master Inbox read-only. The real sync ran in the merged layout (all three
steps ok, writes only into the copy). Unit 4,117; tsc clean; deliberate breaks caught. Traps found: the local copy
must sort like Supabase (ICU en-US, not C) and cap at 1,000 rows, or the comparison lies.

**Switch-over (each step on the user's word):**
1. Deploy the branch (switch off: nothing changes until the setting is set).
2. The user runs 0057 in the Master Inbox SQL editor, and adds `client_health` under Project Settings → Data API →
   Exposed schemas. Check: service key reads it, anon key refused.
3. Just after a Client Health sync slot finishes (runs at :00/:15/:30/:45, done ~4 min later): copy, then verify.
4. Set `CLIENT_HEALTH_DB=master-inbox` on `os` and `railway redeploy` (same build) before the next slot.
5. Verify again; if anyone edited a client in between, run `delta <copy start>`. Watch two sync slots land in
   `client_health.sync_runs`, the old project's `sync_runs` stop growing, and the Client Health screens show the same.
6. Keep the old project 30 days with no writers, then a final dump; pausing or deleting it is the user's call.
**Rollback:** unset `CLIENT_HEALTH_DB` + `railway redeploy`; copy changes made since back with the script (delta,
SRC = Master Inbox / client_health, DST = Client Health / public).

## 0.27 Client Health: every campaign read, status dates kept — 25 November

**LIVE 25 Nov 16:51 UTC (e596f92 + 27f8dd7 + e85338f, Railway ed7e02ec)** on the user's "deploy the fixes". Found while
testing the Client Health database merge (built, not deployed: branch feat/ch-merge). Deployed between two syncs.
- **Supabase returns at most 1,000 rows per request.** bison_campaigns has 1,248. Five reads saw an arbitrary 1,000:
  the dashboard (on 25 Nov it was missing 150 of the 312 campaigns assigned to active clients, across 18 clients incl.
  Homebase, Jeff Cook, both Douglas Elliman, FAST), the sync's Interested-per-campaign step, onboarding's campaign
  auto-link, the sync's previous-status read, and the weekly-metrics feed. `client-health/read-all.ts` pages a query
  ordered by a unique key; weekly reads have a `client_id` tie-break; master-list pages in id order.
  `paged-reads.test.ts` fails on any new unpaged read of a growing Client Health table.
- **status_changed_at flipped every sync:** the sync left the column out to mean "keep it", but upserts the campaigns
  in one batch, and supabase-js fills a column missing from some rows with NULL. `keptStamp` always sends the stored
  value; a failed previous-status read now stops the step.

**Checked live:** owner, writes blocked, 5/5 (/api/tools/client-health returns all 1,248 campaigns; both screens load,
no errors). Before: 15:45→16:00, 65 dates blanked and 120 refilled with no status change. After: 16:45→17:00 0 blanked,
118 filled, 7 Interested counts added; 17:00→17:15 nothing moved. 118 paused/finished campaigns stay blank: most likely
ones EmailBison no longer lists (the sync reads 458 live campaigns), so nothing re-seeds them (cosmetic).

## 0.26 Tickets › Others: every other email to a connected inbox — 25 November

**LIVE 25 Nov 14:03 UTC (b9bc58d, Railway f0020ac1)** on the user's "deploy others". Eddy (Slack, 24 Nov): "could you
create a section called others and have the rest of the email go through there? Reason being someone within a client's
organization may message Amy, we don't want to miss anything." Offered a narrow version (only people at a client's
company) or every other email; **the user chose "Every other email"**, which replaces §0.17's "only emails from a
client's address" for this section. **No backfill** (the user: "we do not want to backfill amy's last 30 days").

- **Switch:** `lib/tools/tickets/others-switch.ts` TICKETS_OTHERS_ON = true. false = the old rule exactly (sync.test.ts
  still proves it); tickets already kept stay.
- **What goes where (sync.ts):** from a client address → the client's ticket, unchanged. From anyone else who isn't our
  team → a ticket with no client (os_client_id null) = Others, the email's words kept as a client's are. Someone new
  writing inside a client's conversation joins that client's ticket. Our reply in an Others conversation → a dated
  marker and Waiting; our words are never stored. Notifications and newsletters go to Others too. Never kept: spam,
  drafts, chats, calendar invitations, mail only between teammates. A forged client address is still refused, not filed
  under Others.
- **Reading:** an inbox already read carries on from where it was, so only NEW email reaches Others. A reconnect keeps
  its place (saveMailbox), so it never re-reads. **Others starts when an inbox is connected** (the user, 25 Nov: "we
  need to see emails from when someone connects his email"; a1b8a9d, Railway 5da9f367, LIVE 14:31 UTC): a first connect
  (Eddy) reads 30 days of CLIENT email only. A refill after Gmail drops the history (a long outage) reads every email of
  the missed days, never before the first read (`after:<backfill_done_at>`). Live check 13/13, logs clean.
- **Screen:** Others is the last view, after a divider; its count leaves out Not a ticket. The client views (Open, Mine,
  Unassigned, Waiting, Snoozed, Done, All) and the rail's Client email badge never count Others; Mentions still
  includes them. An Others ticket shows "Others · Move to a client", which opens the client picker. Connected inboxes
  explains the rule. Ticket #31 (its client record was deleted) shows under Others.
- **No migration:** os_client_id was already nullable.

**Tested:** unit 4,105 (others 10, others-views 4), tsc clean; local Chrome against live data, writes refused.
Production as the owner, writes blocked, nothing picked: 13/13; All 35 + Others 1 = all 36 tickets. Amy's first sync
under the new code (14:04:18): normal mode, first-read date unchanged (20 Nov), no error; logs clean. **Not yet seen:**
the first real Others email.

## 0.25 Client fixes batch: Select All, DNC in Setup, Members, Area, Portal button, ticket counts — 24 November

**Status: Hassan Ahmed's work (his repo HassanAhmedShaik/OS-project, 539cb9f + 4e5d9ad, 24–25 Nov), merged into main on 25 Nov; **LIVE 24 Nov 20:51 UTC (Railway 4a182c08)** on the user's "deploy hassan work". The user chose to KEEP his Client Portals access change (item 5). Checked before deploy on a local copy of main with every write blocked, and after deploy on production as the owner with writes blocked: 19/19 (Area per MLS on Jeff Cook's Record tab with 5 boxes, portal links to the new portal and no old portal address in the page, the New-client template page, Tickets › Connected inboxes Tickets/Emails/Checked with rows lining up, Done/All counts, portal Select all, Setup step 3's three DNC tabs, the portal DNC page; and ours: wording by person, Gets … leads, Campaigns tab auto links, #1395). Logs clean.** One migration, **0056_mls_areas.sql** (his 0055, renumbered at the merge: our 0055_ticket_replies.sql already exists and has been run); **run by the user on 25 Nov** (column checked: on all 58 clients, empty); no new environment variable. His own figures: Full suite 4,032 / 4,032
(4,011 before + 21 new), `tsc` clean. Checked read-only against production data through a local server with every
database and outside-service write blocked: 21 live checks passed (the Clients list's buttons are drawn in the
browser, so they are to be checked there by eye).

1. **Select All (My Agents and the Setup wizard).** My Agents page: a one-click "Select all N agents" on the bulk bar
   (pages.tsx `Bulk` `onSelectAll`). Setup › Find your agents: "Select all N that match" on the market tab (sent as the
   filters, `market.moveAll` to My Agents, exactly as Market's own Select all) and "Select all N" on the My Agents tab
   (for Remove selected). **No limit** (Sankalp, 24 Nov: "Remove the cap. By select all it should select all agents"):
   every agent that matches, on every list — see 9 below.
2. **DNC List in the Setup wizard (step 3, rebuilt).** Tab "All agents in your market": Market's own search and filters
   (MarketFilters), ticks, "Select all N that match", "Add to DNC List" (`market.move` / `market.moveAll` to "DNC List",
   no limit, Market's question: "We'll stop emailing them in every campaign. This can't be undone."). Tabs "DNC List
   · Agents" / "· Companies": the entries, with search, Brokerage, Select all, Remove; Add agent and Import CSV as
   before. A portal still has ONE DNC List ("select specific DNC lists" read as the filters and ticks; no schema change).
3. **Members — withdrawn by the client** ("it's working now. Please disregard this request"). The form check and the
   refusal logging first built for it were taken out again: dialogs.tsx and portal-save.ts `refusal` are as before.
4. **Area variable.** `{CLIENT_AREA}` already existed (OS sequence editor's Insert menu; filled from the client record's
   Area when the portal's first campaign is made). Added: the portal's Campaigns editor offers **Area** (only when the
   campaign's client has an area); the save puts the area in before the rules run (the 125-word limit counts what is
   sent) and EmailBison only ever holds the finished text; preview shows it; no area on record → the save is refused
   with a plain sentence, never blanked (campaign-copy.ts `withArea`, campaigns.ts `areaFor`). The area goes only into
   what the client changed (`areaInChanged`, against the live emails): an email left as the team wrote it — even with
   the team's own unfilled {CLIENT_AREA}, e.g. a multi-MLS setup campaign — is sent back untouched, so a turned-off email
   never blocks a save, an untouched one is not re-checked or rewritten, and no area blocks only an edit that uses it
   (review of 24 Nov). The Demo fills each
   sample with its own market. **Two things for the team / decision:** (a) the Setup template, **campaign 251, does
   not contain {CLIENT_AREA}** — automatic campaigns only carry an area once the team adds it to that template's copy;
   (b) the **7 multi-MLS clients** still get no automatic area (as before): which area each MLS covers is recorded
   nowhere, and the Markets panel deliberately keeps markets / MLS / areas as three unpaired lists (30 Sep). Pairing
   them is a decision, not built. Note: where a multi-MLS client's campaign IS filled (the client types Area on the
   portal, or the team saves it in the OS editor), it gets the client's whole area list joined ("Boston, Cape Cod and
   …") — as the OS editor, copy and fan-out always have. Asked of the client (24 Nov).
5. **Portal button → the NEW portal.** Every portal link on the client record and the Clients list (header buttons, In
   Master Inbox, Leads go to…, Add portal's message) and the Assistant's portal links now open
   `/crm-preview?client=<portal id>` — each market its own portal (portal-links.ts: the client's linked Master Inbox row
   plus rows by name, never another client's linked row, never "unknown", only rows that are portals). **No portal token
   is sent to the browser any more** (the master list used to carry every client's old login-free address). **Access
   widened, reversing the 15 Oct "only we" rule for one switch:** the new portal now also opens to staff with the
   **Client Portals** switch (`portals`) — they could already open every client's old portal from Client Portals.
   Staff without it are still refused (404) and see no link. To undo: the `grants` line in crm-preview/access.ts.
   Unchanged: Client Portals' own Copy link and anything sent to clients (n8n / SMS).
6. **Ticket counts (233 vs 6).** Root cause: Connected inboxes' "Tickets" counted **emails** (one row per Gmail
   message in os_ticket_copies, the team's reply markers included), and the list opens on Open. On 24 Nov: 245 emails
   = **36 tickets** (33 Done, 2 Waiting, 1 Open; 21 imported straight to Done by the first sync's 7-day rule). Not
   pagination, permissions or sync. Now: the inbox table shows **Tickets** (distinct, not counting Not a ticket) and
   **Emails** separately; Done and All have counts; every view's count follows the Client / Received by / search
   filters, so it always equals what that view lists, and Open + Waiting + Snoozed + Done = All (service.ts
   `applyScope`, `countViews`, `mailboxCounts`).

**The client's answers (25 Nov) — built:**

7. **Area for each MLS (client Record tab).** "Let's add a field to the client's Record tab to configure the area name
   associated with each MLS." New column **os_clients.mls_areas** (jsonb `{ "<MLS as the record spells it>": "<area>" }`,
   **migration 0056_mls_areas.sql — NOT run yet; run it by hand at deploy**). Record tab, under MLS: "Area for each MLS",
   one box per MLS, for a client with 2+ MLSs (also on the Markets tab) — markets-panel.tsx `MlsAreasField`; saved by the
   markets route (PUT `{ clientId, mlsAreas }`, coverage-db `setMlsAreas`, checked against the client's MLS list).
   Used: a campaign made for one MLS (os_setup_campaigns.mls_code) or picked for one (prospects_by_mls) fills
   {CLIENT_AREA} with that MLS's area — at creation (setup-campaign.ts `mlsArea`, run.ts), and on every later fill
   (client-fields-load `clientFieldValuesForCampaign` → mls-area-db `areaForCampaign`: the OS sequence editor, copy, the
   portal's Campaigns page). Codes matched case/punctuation-blind and through the agent database's aliases. An MLS with
   no area set: left unfilled for the team (never every area joined). One MLS, or no MLS for the campaign: as before.
   Before 0056 is run: everything exactly as before; the box says the migration is needed.
8. **New-client template page.** "A section in the OS where I can view and edit the default campaign template used to
   automatically create new campaigns. Please also add the Area variable…" Campaign Management › **New-client
   template** (/analytics/template, `campaigns` switch; analytics/template.tsx). Shows the template (os_prospect_sync_settings),
   who set it, its emails **read live from EmailBison** (setup-template GET ?sequence=1), whether it uses {CLIENT_AREA};
   Change template (asks first); Edit emails = the OS's own SequenceEditor (Insert field › {CLIENT_AREA}). Editing is
   off if the template campaign is assigned to a client (a save would fill that client's area in for good).
   **Still to do at deploy (a live EmailBison edit, with the user's go-ahead):** template #251 has the hand-written
   "[AREA]" placeholder — replace it with {CLIENT_AREA} on this page; new campaigns then get the area automatically.
   **DONE 24 Nov 21:01 UTC** (the user: "can you get this done please"): "[AREA]" → {CLIENT_AREA} in email 1 and its 3
   A/B versions (steps 726, 859, 860, 861), nothing else changed (read back: 8 steps, waits/reply settings/main numbers
   identical). NOT done through this page's Edit emails: the OS sequence route renumbers every step by position,
   versions included. Done with EmailBison's update of only those 4 steps. EmailBison REQUIRES a number on every step
   in an update and refuses duplicates, so the versions (stored with no number) got spare numbers 6, 7, 8 — the normal
   form (205 numbered versions elsewhere, e.g. #1395). Tested first on throwaway copies 1399–1401 (deleted). Before-copy:
   ~/brokerstaffer-audit-2026-11-23/template-251-before-*.json. Still hand-written: "[BROKERAGE]" (not an OS field).
9. **Select All — no limit anywhere in the client portal** (Sankalp, 24 Nov: "Remove the cap. By select all it should
   select all agents"): My Agents, the DNC List, Market › Prospects and Setup › Who we email (its 10,000 a click too) —
   portal-save.ts `moveAgents` has no cap (PORTAL_MAX_MOVE / SETUP_MAX_MOVE removed); agents looked up four parts at a
   time (`recordsOf`); list rows in 1,000s. Only agents ticked one by one stay at the save's 1,000 ids (MAX_MOVE);
   the Demo Portal keeps its 1,000.
10. **DNC step = one DNC List with Market's functionality** (client, 25 Nov: "a single DNC list in the Setup Wizard
   with the same functionality as the Markets section, allowing clients to search, filter, and select agents").
   Setup step 3 opens on **Your DNC List** — the market kept to agents on the DNC List (new query `onlist=dnc`,
   market-model `onList`, market.ts `dncOnly`: the market from memory + listFor, as the List sort) with every Market
   filter, Select all that match and **Remove** (move "Not on a list" with `dncOnly`: off the DNC List only, My Agents
   and Prospects untouched — portal-save.ts and demo.ts); **Add from your market** (as before); **Every entry** (agents
   and companies in one table, search / Brokerage / remove). Needs the market held in memory (live: automatic; "getting
   ready" for ~1 min after a restart; BrokerStaffer's own multi-title portal shows a note — Every entry still works).

**Tests added:** tickets/counts.test.ts, clients/portal-links.test.ts, crm-preview/setup-select-all.test.ts,
seven Area tests in crm-preview/campaigns.test.ts, two no-limit moves in crm-preview/portal-save.test.ts, clients/mls-areas.test.ts, per-MLS cases in setup-campaign.test.ts and client-fields-load.test.ts, the `portals` rule in
crm-preview/access.test.ts. Windows note: `npm test` finds 0 tests under cmd.exe (it keeps the quoted glob); run Node's
test runner directly with the glob, on forward-slash paths.

---

## 0.24 Intro wording for a person follows their areas — 24 November

LIVE 24 Nov 18:51 UTC (db44e9a, Railway a1519cb5), on the user's "deploy". Why: the user asked why Douglas Elliman NYC's
"Different wording by market or person" and the contacts' "Gets … leads" lines held the same places ("we have to enter
everything twice?"). The team had typed Lara's and Elisa's areas into the two wordings as markets before the contacts had
areas; §0.23 then set the areas on the contacts. A wording ticked for a person already reaches every lead routed to that
person (`pickIntroVariant`'s person check), so a market that is one of that person's own areas adds nothing. It is also a
trap: markets are checked first, so moving Brooklyn to Elisa on her contact and forgetting the wording would send Brooklyn
leads to Elisa with the text that introduces Lara.

**Douglas Elliman NYC, cleaned 18:32 UTC, before the code change** (the user: "do both"). Saved through the real
`PUT /api/workspace/clients/intro` as the owner: the market words came out of both wordings; people, text and territories
were untouched. Checked first on the live row: 43 campaign names (all 37 real ones plus what-ifs) send the same people
the same wording. The Assistant's `client_introduction` read afterwards showed identical per-campaign routing.

**The rule** (`intro-macro.ts`, pure): `peopleAreas(client)` gives each introduced person's areas, merged by name (Jeff
Cook has Alma on three rows); people without a role are not introduced, so they don't count. `ownAreaPlaces(wording,
people)` gives a wording's markets that are an area of a person it is for. `withoutOwnAreas` takes them out. Every lead
gets the same people and the same wording either way: the person check fires for exactly the campaigns those areas name.
A place that is ANOTHER person's area, or nobody's, is a real market choice and stays.

**Where it applies:**
- `saveIntroVariants` (`intro-override.ts`) stores the wordings `withoutOwnAreas`. That covers a page opened before the
  deploy, and any reorder or remove, which re-saves the whole list.
- `IntroView.peopleAreas` tells the page each person's areas.
- The editor (`client-record.tsx` `IntroVariants`), when anyone on the client has an area:
  - it asks "Who is this wording for?" first and shows each person's areas beside their name;
  - an own area typed as a market is refused with the reason, and Save stays off;
  - an old repeat is flagged on the card ("Boston is typed here too…") and taken out when Edit is pressed.
- A client with no areas gets the editor exactly as before (markets first).

**Tests:** `src/lib/clients/intro-wording-areas.test.ts` (9 tests):
- DE NY's real campaign names;
- the moved-area case;
- 400 random sets of wordings on three real clients' people, each checked for identical sends;
- the save, against an in-memory row.

Three deliberate breaks were caught. Full suite 4,056 passed. In a local Chrome as the owner, with writes blocked, 28/28
passed; on production after the deploy, 25/25 with nothing pressed that writes. Logs are clean.

**Open:**
- Properties & Estates' wording "Properties and Estates" still has Boston typed as a market, and Boston is Mark Barter's
  area. Removing it changes nothing anyone receives. It was left alone (the user asked about DE NYC); the card flags it,
  and Edit then Save tidies it.
- For a client with NO areas, ticking a person on a wording does nothing, because the person check needs territory
  routing (pre-existing, unchanged).

---

## 0.23 Prospects: areas linked to campaigns automatically; who gets which leads — 24 November

LIVE 24 Nov 16:57 UTC (217862c, Railway b0dfcdbe), with a Campaigns-tab fix 17:08 UTC (9cf3587, Railway 80b178fa), on the
user's "deploy". Why: Gabriel added an agent to Jeff Cook's Prospects and nothing happened: a client with several MLSs needed
a campaign picked by hand per MLS, and none was. The team was told (message approved by the user): each area links
automatically to the campaign that already holds its agents, a sending one before a paused one; a hand pick stays; nothing
fits → the prospect waits and the bell asks.

- **The rule (`lib/clients/prospect-sync/auto-link.ts`, pure):** candidates = the client's own EmailBison campaigns that are
  sending (active/queued/launching) or paused. A campaign takes an MLS's agents when >= 20% (and >= 3) of its leads are that
  MLS's agents. Several fit: sending first, then most leads in the agent's own city (office city / top producing city),
  then the larger share in 5-point steps, then the newest id (a renewal's near-copy). Campaign names don't carry the MLS
  (2 of 54 do), so the leads decide.
- **Where a campaign's leads come from (`campaign-profiles.ts`, server-only):** Analytics `campaign_leads` (newest 200 still
  in the campaign) + `lead_attributes` "mls affiliation", "office city", "top producing city". Cached 3 h per campaign
  (globalThis, `shared` across bundles). An unreadable campaign is never linked (sampled 0, logged
  "campaign profile unreadable").
- **Sync (`run.ts` runMarketAdds):** used only when there is no hand pick, no setup campaign, and the MLS's pick isn't
  "gone". The row says "Linked automatically: no campaign is picked for its X agents, and N% of its leads are X agents."
- **Campaigns tab (`campaign-lists/sweep.ts`, `client-campaign-lists.tsx`):** each MLS reads "Automatic · <campaign>" with
  status, EmailBison id and the reason; a paused one is orange and says its leads are emailed once it's resumed. **The tab
  and a saved pick find a client's campaigns by name AND by its Analytics link (`pickable`), as the sync does** —
  Douglas Elliman New York's ("Douglas Elliman + New York REBNY") are found only by the link; before 9cf3587 the tab showed
  "none holds REBNY agents" and couldn't offer #1395. The clean-up's removals keep the name-only `campaigns`.
- **Introduce to (`lib/clients/intro-leads-label.ts`, `client-record.tsx`):** under each contact, what the Introduce button
  gives them: "Gets REBNY, Manhattan, Brooklyn leads", "Gets every lead", "Gets no leads: add a role", "· not copied in: no
  email". Replaces the "Territory:" line.
- **Gabriel (by name):** named-pages `prospects-campaigns` → the Campaigns tab's Prospects picks. The route
  `campaign-cleanup/client/[id]` lets a non-admin send only prospectsCampaignId / prospectsByMls / ifUpdatedAt; anything
  else (the clean-up switch) → 403 "Only workspace admins can change that."
- **Live data edit (user OK):** Douglas Elliman New York contact_territories {"1":["REBNY","Manhattan","Brooklyn"],
  "2":["OneKey","Long Island"]}.

**Tested:** unit 4,047; a deliberate break of the tab fix caught. Local Chrome 13/13 incl. Gabriel's view (his real
switches, local sign-in only; never signed in as him on prod). Production as the owner, writes blocked: 19/19 (labels,
Jeff Cook's five areas, Homebase's hand picks kept, P&E / Keyes / ChuckTown / DE NYC load, REBNY → #1395 offered).
**First real runs:** 16:57 UTC — Douglas Elliman NYC: 55 added to REBNY #1395 automatically, 4 already in the older
REBNY campaign, 57 OneKey agents waiting (its only OneKey campaign #1286 has finished), 91 skipped (email failed a check);
queued by Gabriel and Amy 17–23 Nov. 17:07 UTC — Jeff Cook's Mary Ellen Maloney (CMLS) got past the campaign step and was
skipped: no email in the agent database.

**Data found, NOT changed (the team's to fix):** ChuckTown's MLS list has CHMLS and realMLS, which match none of its leads
(its Charleston campaign's are CHSMLS), and its Savannah (HIVE) and Jacksonville (NEF) campaigns' MLSs aren't on the list.
Keyes' "East Florida" and "West Florida" campaigns are both ~98% FTL (Palm Beach) agents; FTL → West Florida #1392;
MFRMLS, MCRTC, NABOR wait. Douglas Elliman NYC needs a OneKey campaign for its 57 waiting OneKey prospects.

## 0.22 Replies from Tickets, as the inbox the client wrote to — 24 November

LIVE 24 Nov (a452151 + 84f740e + c2b1d5f, Railway 972d071a) on the user's "yes you can deploy"; migration 0055 run by the
user first (os_ticket_messages.sent_by + os_ticket_sends). The user: "anyone that has access to Tickets page should be able
to reply to emails as the one who got email. like Amy got the email but eddy can reply to email as amy" (Gabriel too); "It's
only for Amy and Eddy email"; the reply's text may be kept.

- **Who sends:** `lib/tools/tickets/senders.ts` TICKETS_SENDERS = amy@, eddy@. Gmail's send permission is asked for only
  when they connect (google/start); any other inbox that comes back able to send is revoked and refused (callback).
  **Amy must press "Allow replies" once on Connected inboxes** (her connection predates sending); Eddy connects for the
  first time. Until then the box says so and Send is off.
- **The rules (reply.ts):** From = the inbox that got the client's latest email (the To first when both did, switchable);
  To = that client, decided by the server; Cc = everyone else on that email, all ticked (reply-all), untick only. The
  screen sends `replyTo` (the email it showed): a newer client email meanwhile → 409 "stale", nothing sent, box reloads.
  Each draft's nonce is claimed in `os_ticket_sends` BEFORE Gmail is asked; Gmail's send is never retried; 4xx = "nothing
  was sent"; timeout/5xx/unknown = "look in Amy's Sent folder" (Send locked, survives reload). Recorded with `sent_by`;
  ticket → Waiting; "Eddy replied as Amy from Tickets". A Sent copy the sync stored first is filled in, not re-counted.
- **The email (reply-mime.ts):** Re: subject, In-Reply-To/References + the inbox's thread id, the inbox's own Gmail
  signature (settings.sendAs, readable with gmail.readonly), the client's email quoted; CR/LF stripped from headers;
  encoded words <= 75 chars.
- **Route:** POST /api/tools/tickets/[id]/reply — Tickets switch, Origin of this OS required, JSON only. GET = the box's data.
- **Screen:** Reply (R) on tickets whose client wrote to Amy/Eddy; the note box steps aside while replying (N switches
  back, the draft is kept per ticket in the browser); sent replies show their text and "Sent as Amy by Eddy". Connected
  inboxes: "Sends replies" / "Replies: reconnect" under each inbox's state; the table's Disconnect is a × (fits at 1280px).

**Tested:** unit 4,036 (reply 18, reply-mime 6, route 4); independent review → 5 fixes; local Chrome with a fake Gmail
(no real email possible): reply-ui 45/45, widths 3/3, Amy's view 11/11. Production, read-only, nothing sent (the send
route never called, os_ticket_sends empty): 17/17. **Not yet seen:** a real send — the first will be Amy's or Eddy's.
Pre-existing, not changed: on a 390px phone the OS draws staff pages at desktop width.

## 0.21 Team feedback batch, and Billing for every Account Manager — 24 November

LIVE 24 Nov (8714167 + 21c2064, Railway 2f635af3), on the user's "deploy". The team's 23 Nov list:

- **Billing tab by title (Eddy: "Every Account Manager gets the whole Billing tab, including refunds and cancel").**
  `lib/clients/billing-people.ts` `canUseBillingTab` / `canCancelSubscription`: the named people in billing-access.ts
  (admin@outreachify.io, Eddy) or any ACTIVE `os_users.is_account_manager`, read once a minute; if os_users can't be
  read, only the named people pass. Covers the tab, refunds, cancel, invoice email, pay per lead, a portal's Manage
  billing for staff and the Assistant's billing tools. On the day: Eddy, Gabriel, Amy (reactivated 21 Nov; the user
  chose to deploy with her keeping it).
- **Commissions:** a deactivated person (is_active false; the day = updated_at, Eastern) earns nothing after that day
  as account manager or salesperson, shows "· left", and drops off the pickers; earlier payouts unchanged
  (`commissions/load.ts` goneOn). Nobody is deactivated today. The five "· left" rows live are October's salesperson
  leavers.
- **Tickets:** every list newest first (`service.ts` order). Calendar invitations and invite replies never make or join
  a ticket (`gmail-message.ts` isCalendarInvite: Google's Sender, Exchange's Content-Class, text/calendar, or an
  invitation subject that names a time). A typed reply ("Re: Invitation: …") stays a ticket — checked against Alma's
  two Jeff Cook tickets of 23 Nov, which are real messages and correctly remain.
- **Clients:** Billing status column (Paying, Per lead, Past due, Paused, Cancelled, Not set up) and a Paying card;
  clicking it lists active clients not paying. Live on the day: 15 / 19 (Jeff Cook, Momentum paused; Rise Tujunga,
  SERHANT. NJ past due).
- **Portal:** Setup wizard tag "My Agents"; the Location filter keeps ≥ 5 result rows, chips scroll (92px), popup up to
  600px.
- **Answered, no code:** portal edits and the chat's "Ask for a person" both post to the client-portal-updates
  channel (SLACK_CHANNEL_PORTAL), including Prospects adds and removes.

**Live checks (read-only as admin, writes blocked):** Clients 1440 + 1280, Commissions, Tickets (open, unassigned,
mine), Location filter with 24 places, Billing tab, portal Manage billing, served wizard code, Campaigns: 23/23; logs
clean. Gabriel's Billing view was checked only locally (prod sign-in as a teammate is refused).

---

## 0.20 A delivered hand-off is an introduction — 20 November

**LIVE 20 Nov 17:57 UTC (7addc52, Railway a7e75e23)** on the user's "yes deploy hand off change". Before: last deploy was ours (1d7a14ac), main unmoved, 3,891 tests, tsc clean. After, read only: logs clean; live hand-off page in Chrome (writes blocked) 4/4, 59 rows, CRA "Label Introduction", Homebase "Add at Interested", nothing saved; no record waiting, no bell; 12 clients send for real (10 Label Introduction). **No real hand-off has gone since: watch the first** (record pipeline_action label_introduction and detail cleared; the conversation labelled Introduction by system; slack_interested before it; slack_introduction / n8n_introduction / fub_push done; one portal entry).

**Why (CRA, 20 Nov):** David Kerner's automatic hand-off was emailed to Mike and Jamal (delivered), but he wasn't in CRA's portal or tagged Introduction: for a client whose Pipeline entry is "Introduction", the hand-off only emailed. The user: "these automatic hand off agents should be automatically labeled as introduction and added to the client portal pipeline and all the actions after". (A hand-off always starts from the Interested label, set by the AI; the old "Pipeline entry" setting was never a trigger.) Amy labelled David by hand at 15:42 UTC: entry made, n8n / Slack introduction / Follow Up Boss done.

**What it does:** once a LIVE hand-off has really gone, for a client whose Pipeline entry is Introduction, the conversation is labelled Introduction through applyLabelToThread (actor "brokerage hand-off", assigned_by system; never announces twice): the label's trigger makes the Pipeline entry, Client Health counts it, and the usual alerts go (n8n, Slack introductions, Follow Up Boss, text). It first waits for the Interested Slack alert (which posts only while the conversation says Interested; David's went 3 s before his hand-off), at most 10 minutes. A conversation a person has relabelled since, or that already carries Introduction, is left alone. A failure rings the bell once and is retried every minute for a week (same machinery as the Interested model's Pipeline entry). Practice never labels. The Interested model (clients billed per lead) is unchanged; per-lead billing counts every conversation EVER marked Interested, so the label swap removes no billed lead. The settings column now reads "After the hand-off" with "Label Introduction" / "Add at Interested" (same stored values). Code: `relay/handoff-introduction.ts` (when), `handoff-introduction-io.ts` (the label), `relay.ts` settleIntroduction, `interested-alerts.ts` interestedAlertSettled.

**Who it affects (20 Nov):** live + automatic on Introduction: Momentum, The Toll Group, BrokerStaffer (its own recruits too: its portal, Slack, FUB), CRA, Rise, Properties & Estates, LIV Indy, PRG, Bastion, ChuckTown. Only David has gone so far.

**Tested:** full suite 3,891; relay 222 incl. labelled once, waits for the alert and labels after 10 minutes without it, relabelled left alone, already-introduced not announced again, failure bell + retry with no second email, practice never; the REAL label call on the in-memory database (Introduction replaces Interested, announcement queued once, second call silent); the settings page in local Chrome at 1440/1280, nothing saved, 12/12.

---

## 0.19 Inbox health rules on Add to campaigns and Assign — 20 November

**Status: LIVE 21 Nov (2be7e46, Railway 59e19820), with the Renew rules (fix/renew-health-rules) and every attach
path. Live read-only check: Assign "ALL" pool → 1,533 healthy; Add to campaigns, 30 picked → 19 go on.** (Was: BUILT.) It sits on `fix/renew-health-rules` (93168fc: Duplicate & Renew keeps only inboxes under 2% bounce, never Dead, warm-up score 90+), also not deployed, so deploying this deploys both.

**Asked (BrokerStaffer, Section 3, and the team's 20 Nov tweaks):** the same health rules Duplicate & Renew uses on every other way an inbox goes onto a campaign. An inbox goes on only when it is connected, not tagged Dead, its bounce rate over 30 days is under 2% (judged once it has sent 100) and its EmailBison warm-up score over 14 days is 90 or more (judged once it has sent 20 warm-up emails); one with too little sending to judge goes on, as in Duplicate & Renew. The 90 is our recommendation, still to be confirmed by the team.

**Where:** Inboxes page › Add to campaigns (the window shows how many will go on and lists each one left out with its reason; `POST campaigns/inboxes/add/check`, Campaign Management switch) and Campaigns page › Inboxes (Assign: the pool counts are of healthy inboxes, the left-out ones listed, `GET campaigns/inboxes?pool=…&health=1`). The server judges again before every attach, whatever the window showed (add/run once per window run; Assign once over the ticked pools' union), and attaches nothing when the health can't be read (098 missing, warm-up list unreadable). Removing inboxes is never checked. Instantly pools are assigned as a live tag, so nothing per inbox is checked there. Code: `lib/tools/analytics/campaigns/attach-health.ts` (rules, pure), `attach-health-io.ts`, `health-reads.ts` (warm-up scores and 098, shared with Duplicate & Renew's io.ts).

**Verified:** full suite green (3,901 after merging main); tests for the rules, the reads refusing, the add route (healthy only, none healthy, unreadable, one judgement per run) and Assign (union, refusal, remove unchecked, no unchecked attach). Real data read only, 20 Nov (connected → healthy): ALL 1,844 → 1,525; Outlook 1,600 → 1,077 (523 warm-up under 90); Google 521 → 490; Nicole Pool 20 → 13 (7 Dead); Peeker Prewarm 700 → 700 (all too new to judge). Local Chrome on main + both branches with every write refused, nothing confirmed: Assign on Google "490 will start sending … 31 left out: 16 bounce, 9 warm-up, 7 Dead", button "Assign 490"; Add to campaigns on 30 inboxes "17 will be added … 13 left out". First check of the day ~5.5 s (warm-up list), then ~1.5 s.

**Independent review, 20 Nov, fixed (65ac3f2, d6fd0a7):** the warm-up cache never kept anything (the cache's 12 s in-flight limit dropped reads that ran longer): now 120 s, proven on real data (2,298 inboxes = EmailBison's total, 154 pages, 5.2 s; second call 0 pages); the list must be complete against EmailBison's own total (read again once, else refused) and an empty score stays unjudged, never 0; Assign's check answers 503 on failure, the window shows it with Check again and only ever uses an answer for exactly the ticked pools from this opening (a failed check had left "Assign 490" enabled). **Tested 20 Nov with no EmailBison write at all** (local server, every attach caught and recorded): Add on 30 inboxes sent exactly the window's 19, all healthy on re-check; Assign of Nicole Pool sent its 13 healthy and none of the 7 unhealthy; with 098 broken nothing was sent and both windows said why; Duplicate & Renew's review on LIV Indy shows the rules (1,519 healthy of 1,769, 250 left out). **Every other attach path, on the team's answer (20 Nov: "apply the same inbox health requirements across all campaign operations"), built (ef48a16, c8c580c, 354b52f):** For multiple clients (fan-out), Re-campaign, a new client's first campaign (prospect-sync setup) and the onboarding connector all pass the inboxes they copy through `healthyOnly` (attach-health-io.ts): only healthy ones go on, the campaign is still made, and unreadable health puts none on with a note to add them with Assign. Re-campaign's result and each For-multiple-clients row say what was left out; the checkbox reads "Use this campaign's healthy inboxes" with the rule on its own line (a long rule beside the never-wrapping checkbox had pushed the window wider than itself; the notes no longer split into columns). **Tested:** 3,919 suite; new tests for each path (attach-paths.test.ts, connector-bison-health.test.ts, setup-campaign.test.ts); Chrome 15/15 (wording, no sideways spill at 1440/1280), screens 21/21, no-write attach 16/17 + Renew review 2/2.

---

## 0.18 Billing-cycle auto-pause — 20 November

**Status: LIVE 21 Nov as a DRY RUN (2be7e46, Railway 59e19820) on the user's "deploy"; 0054 run by the user 21 Nov
(verified: both tables, `required` numeric). OS_CYCLE_PAUSE unset: the sweep only logs. First run: "dry run · 1 at
target · Properties & Estates: 5 of 4 since Nov 6, due Nov 20, reached Nov 20, before the switch-on: left to the team".
Live read-only check 9/9 (with Step 2). To switch on: OS_CYCLE_PAUSE=1 on the os service.** (Was: BUILT, not deployed.) Deployed, it is a dry run until `OS_CYCLE_PAUSE=1` is set on `os`, and it cannot act until migration `0054_cycle_pauses.sql` is run (Master Inbox database).

**Asked (BrokerStaffer, "Campaign Activation, Deactivation & Billing Cycle Management", Section 2; team answers 20 Nov):** the target is per client, shared by its campaigns; use Client Health's Intros / Billing (required introductions per billing cycle, Stripe or record dates); when reached, pause ALL the client's active campaigns; they stay paused until someone resumes them, even into a new cycle; Deactivate: disregard; no billing-cycle notifications. Defaults we chose, to confirm with the team: clients billed per lead are left to Lead caps; a campaign linked to another client too is left running; "required" means introductions (their answer 1 said "unique new prospects contacted", which contradicts answer 3 and the main goal).

**How it works:** every 15 minutes on Railway (`instrumentation.ts`, `[cycle-pause]` log lines). Rules in `lib/tools/client-health/cycle-pause-model.ts` (pure, tested), the sweep in `cycle-pause.ts`. A client is acted on when its OS status is Active, it isn't marked paused on Client Health, it isn't billed per lead, it has a billing date and a target, and its cycle's introductions reach `cycle.required` (target plus carried shortfall: exactly the "due" of Intros / Billing). It pauses through Client Health's own Pause (`campaign-toggle.ts` pauseListed: live statuses, the held list Play resumes, `campaign_toggle_log` with actor "billing cycle target"). Once per cycle: the row in `os_cycle_pauses` (unique per client and cycle, written BEFORE pausing, so the insert is the claim) means a campaign a person resumes keeps running for the rest of that cycle. Nothing restarts by itself. A failed pause, or a status that couldn't be read, is tried again each run until the cycle ends. It refuses to act on seed data, an unread per-lead list, unread Stripe dates (the loader's 4 s cap; `datesUnsure`), a Client Health client two OS clients point at, or no table.

**Screens:** Client Health's Intros / Billing cell gets "Paused at target" (or "Target reached · dry run" while off; "Pause incomplete" if something is still to retry), hover lists what was paused, left running and why. Campaign Management's Client column gets "4 / 6 intros · due Dec 1" under the client, with the same chip. Both read `GET /api/tools/client-health/cycle-pauses`, under Client Health's path, so only people with the Client Health switch see either.

**Verified:** 32 tests (rules + the sweep end to end on the in-memory database with fake campaigns); full suite green. Read-only dry run on real data, every write refused (20 Nov): Stripe dates read, 17 Active clients judged, none at its due today, so nothing would pause; numbers identical to Client Health's Delivery view for every client (LIV Indy 9/10 due Nov 20, The Toll Group 2/4 due Nov 29, ...). Skipped: 36 churned, 2 paused, 1 onboarding, 2 per lead.

**Screens checked 20 Nov** (local Chrome, main + this branch + the inbox-health branch, every write refused; the cycle reply rewritten in the test browser only, since no client is at its due): "Paused at target" and "Target reached · dry run" beside Intros / Billing with the hover, not clipped; Campaign Management "N / M intros · due <date>" inside the Client column.

**Hand-offs don't count (found 20 Nov, Carolina Realty Advisors):** a client on the automatic Brokerage hand-off with Pipeline entry "Introduction" gets its agents by email but no Introduction label, and Client Health's intro dates come only from that label (Corofy /api/clients/intros). Such a client never reaches its due here, so this pause never acts on it. Whether a hand-off counts as an introduction is Eddy's decision.

**Independent review, 20 Nov, fixed (3630bbc):** the due is stored as numeric (14-day billing of an odd monthly target gives x.5; the integer column refused it, so such a client would never have been paused); a record covers the cycle it was MADE in (reached_at within (start, end]), so a Stripe date moved earlier can't carry last cycle's pause over; a retried campaign since linked to another client is left running; a campaign that keeps refusing is tried 8 times, then left listed ("Pause incomplete", hover says pause it by hand); saves retried. **Tested 20 Nov:** 39 unit/sweep tests; 0054 run twice on local Postgres (2.5 accepted, same cycle refused 409); LIVE-mode run on REAL data with every pause and Client Health write caught (LIV Indy pushed to 10/10 in memory): one pause call for its one sending campaign, the cycle recorded once, not re-paused while it runs (= a person resumed), two runs at once pause once, a refused pause retried and cleared, 17/17 three times (one run refused on a slow Stripe read, as designed). Properties & Estates genuinely reached 5/4 (none running: nothing to pause). Screens in local Chrome at 1440 and 1280: 21/21 with Step 2's.

**The team's answers (20 Nov), built (0da8ae9):** the target is the introductions due per cycle (as Intros / Billing), per-lead clients stay on Lead caps, and **only clients that reach their due AFTER the pause is switched on are paused**: "I'll manually review and handle any clients who have already reached their billing cycle target". When a client reached its due = the introduction that made the cycle's count reach it (counted exactly as billing.ts counts). The switch-on time lives in `os_cycle_pause_state` (one row, also in 0054): written by the first live run, and again when the last live run is over an hour old (switched off and on, or a long outage: a client reaching its due meanwhile is left to the team, never paused late). A dry run writes nothing and measures against the server's start. Client Health shows such a client as **"At target · team to review"** (amber; hover says when it reached it). Shared campaigns: unanswered, left running (our default). **Tested:** 53 rule/sweep tests; 0054 twice on local Postgres (single-row state enforced); real data live mode 19/19 with every write caught (first live run: nothing paused, switch-on written; switched on since midnight: LIV Indy's noon 10th intro pauses its campaign); screens in Chrome incl. the new chip at 1440/1280.

**To switch on (only on the user's word):** run 0054, deploy, read a few `[cycle-pause] dry run` lines, then set `OS_CYCLE_PAUSE=1`. Note: every client already at its due in the current cycle pauses on the first live run.

---
## 0.17 Tickets — client emails in the team's Gmail, shared and tracked — 20 November

**LIVE 20 Nov 15:10 UTC (7358626, Railway 176b50d3)** on the user's "Yes, deploy it". Go-live: 0053 run by the user;
Tickets' own Google OAuth client added by the user in Railway (TICKETS_GOOGLE_CLIENT_ID / _SECRET, a different client
from Onboarding's); OS_TICKETS_TOKEN_KEY generated and set by a script, never printed (64 chars; never change it: every
stored Gmail token is sealed with it). Before the deploy: OS-look pass (Connected inboxes uses the OS PageHeader, the
nav leaf is "Client email", chips ellipsise, the header shows when the client first wrote, Reply in Gmail says who
received the email); 3,881 tests; local Chrome 77/77. Live check read only as admin@outreachify.io, nothing pressed,
11/12 (the miss was the test's own selector; the screenshot shows the sidebar right): both pages open, Connect is
enabled, it sends to accounts.google.com with Tickets' client, redirect_uri
`https://os.brokerstaffer.com/api/tools/tickets/google/callback`, scope gmail.readonly + openid email profile only,
the state cookie set, and Google ACCEPTS the app and the return address (sign-in page, no redirect_uri_mismatch).
**Nobody has connected yet.** The admin "One-time Google setup" notice now shows only while a setting is missing
(178dc6c, Railway 1d7a14ac, 20 Nov, the user: "remove this yellow setup note"; live check 13/13). The user turned the
Tickets switch on for Eddy, Amy and Gabriel (20 Nov). If the consent screen was set up as Internal (the setup steps said so; not seen from here), only brokerstaffer.com
Google accounts can connect (Eddy, Amy; not a gmail.com or outreachify.io address); External in Testing would expire
each connection after 7 days. Never sign in as Eddy or Amy to test: they connect their own.

**Asked** (the user): "one tickets section in OS where I can see emails that come in our team's inbox (brokerstaffer
team like eddy, amy and more team members) … emails that come from our clients so that every team member can see
those emails", top-notch UI/UX. Then, mid-build: **"make sure we only see emails that came from client's email
addresses. no other emails should be shown here, this is very important."**

**Status: BUILT, NOT LIVE.** Branch `feat/tickets` in `~/wt/os-tickets` (based on 7886082; rebase onto main before
any deploy). Not merged, not pushed, not deployed. **The user, 20 Nov: "make sure you do not deploy anything."**

**THE RULE (sync.ts, client-match.ts, quote-trim.ts).** An email is kept only when (1) its From header holds exactly
one address, (2) that address EXACTLY equals one the OS holds for a client — contacts 1-3, more contacts, point of
contact, the portals' sign-in and team lists (billing-emails.ts sources) — and (3) Gmail verified the sender
(mx.google.com's Authentication-Results: DMARC pass, or DKIM/SPF pass aligned with the From's domain). Even then
only the CLIENT'S OWN WORDS are stored: quoted replies and forwarded mail are cut before storing (never shown,
never searched; the email says so). No company-domain guessing, never To/Cc, never our own domains, never internal
records. A teammate's reply in a tracked conversation, ADDRESSED TO THE CLIENT, is a dated MARKER only (sender +
time: no subject, text, recipients, files or ids) so the ticket moves to Waiting. Everything else — personal mail,
vendors in a client thread, forwards to vendors, out-of-office, newsletters, internal forwards, forged senders — is
never stored, and nothing about it is written anywhere.

**Independent review (20 Nov), all fixed and pinned by tests:** an RFC 2047 encoded comma in the From name could pass
a stranger off as a client (addresses are now split before names are decoded); one message with a NUL byte could stop
a mailbox for good (NULs stripped; per-message failures skipped and counted, only outages retry); reusing the
Onboarding OAuth client could carry gmail.send/modify via include_granted_scopes, and its revoke would end the
Onboarding Gmail link (Tickets now REQUIRES its own client; no include_granted_scopes; any scope beyond read-only is
refused and revoked); quoted history and forged senders (above); reopen lost after a refill or a Done pressed before
the sync (a client email the team hasn't answered now always reopens); a teammate's replies missed when the client's
email was first stored from another inbox (that inbox's thread is read on first link); overlapping runs (one run per
process, claim heartbeat, conditional updates on updated_at so nobody's change is overwritten); forwards counted as
replies (a reply must go to the client); Enter, draft loss on search, frame resizing, Show more, download errors in
the screen; tokens bound to their mailbox and sealed with their own key (OS_TICKETS_TOKEN_KEY, not AUTH_SECRET).

**How it works.** Each teammate connects their own Gmail at Tickets › Connected inboxes (OAuth, `gmail.readonly`,
refresh token AES-256-GCM-encrypted with a key derived from `OS_TICKETS_TOKEN_KEY` or `AUTH_SECRET`). The sweep
(instrumentation.ts, every minute, Railway only, off with `OS_TICKETS_SYNC=0`) does a first fill of the last 30
days (Gmail searched for client addresses only), then `users.history.list`; a 404 refills since the last good run.
One ticket per conversation, the same email in two inboxes stored once (RFC Message-ID) with a copy per inbox.
Open / Waiting / Done (+ Not a ticket, Snooze): a client's new email reopens and keeps the assignee; a teammate's
reply moves Open → Waiting; conversations quiet 7+ days import as Done. Notes with @mentions, presence ("Amy is
looking at this"), Reply in Gmail (only when the email is in the viewer's own inbox), outside pictures blocked until
"Show pictures" (tracking pixels), attachments fetched from Gmail on demand (never stored), Remove from Tickets
(blocks the conversation from ever coming back). Own Team access switch `tickets` — off for everyone but admins until
Eddy turns it on. Rail badge = open tickets. Assistant/Claude connector tool `tickets`.

**Google (checked 20 Nov).** There is NO service account. The Onboarding app's OAuth client (Google Cloud project
675296613069) must NOT be reused (review: shared grant and revoke). Tickets needs ITS OWN OAuth client — type Web
application, consent screen Internal, authorised redirect URI `https://os.brokerstaffer.com/api/tools/tickets/google/callback`
— created by someone with access to the BrokerStaffer Google Cloud. (Redirect-URI probe of the Onboarding client:
only the orchestrator's Railway address is registered; Google's mismatch hides in a base64 `authError`.)

**To go live (only on the user's word):** (1) run `migrations/0053_tickets.sql` in the Master Inbox Supabase project
(idempotent; 7 tables, RLS on, no policies); (2) create Tickets' OAuth client; (3) set on the `os` service:
`TICKETS_GOOGLE_CLIENT_ID`, `TICKETS_GOOGLE_CLIENT_SECRET`, `OS_TICKETS_TOKEN_KEY` (32+ random characters; changing it
later means everyone reconnects); (4) rebase onto main and deploy; (5) each teammate connects at /tickets/inboxes;
(6) Eddy switches Tickets on per person in Team access. Optional: `OS_TICKETS_SYNC=0` stops the sweep.

**Tested (20 Nov).** Unit: matching, Gmail parsing (incl. the encoded-comma attack and Gmail's sender verdict), quote
trimming, sync (incl. every review finding), lifecycle, token sealing, email rendering, access (proxy + route).
Local end to end: real Chrome against the local build, the ticket tables in a local Postgres with 0053 run twice
(and once more over an earlier draft: the upgrade path), every other read from production with every write refused,
a fake Gmail with three real clients' addresses and nine kinds of noise (personal, unlisted person at a client's
domain, vendor in a client thread, out-of-office, internal forward, newsletter, the encoded-comma spoof, a forged
client sender, a forward to a vendor) plus a client reply quoting our secret reply text → 77/77: none of it appears
on any page or in the database. Full suite 3,878/3,878. NOT yet tested against a real Gmail mailbox (needs the
OAuth client).

**Reading pane redesign (21 Nov) — LIVE 21 Nov (20c4c85, Railway 6de41125; live read-only check 17/17 on the real tickets at 1440 and 1280, every write blocked).** After Amy connected her inbox, a long
real conversation (Kevin Toll, 11 emails) was unreadable: the timeline is a flex column and every email card shrank to
a sliver. Root cause fixed (`.tk-timeline > * { flex: none }`) and the pane made simple, like Gmail: older emails are
one-line rows (who · first words · date) that open on click and close with Close; the newest is open; the team's own
replies are one quiet line ("Amy replied from Gmail", "wrote" for the first); a thread of more than 8 hides its middle
behind "Show N earlier messages"; status changes and assignments moved out of the conversation into "Show activity"
under it. Smaller fixes: an email's frame is measured from its body (no gap under a one-line email); a hidden picture
is a small chip with its name, never a broken-image icon; when the email isn't in your inbox, no greyed-out Reply
button, one line says who replies ("Amy replies in Gmail"); list rows show an envelope with the email count; the
header says "Started <date>". Tests: seed step 7 adds a long conversation shaped like the real one; tk-thread.mts
29/29 at 1440 and 1280; tickets-ui.mts 77/77; LEAK CHECK clean; Tickets unit 59/59. On a phone the whole OS draws its
desktop-width page (by design, workspace.css), so a phone screenshot of Tickets is that page scrolled sideways.

## 0.16 Duplicate & Renew Campaign — 19 November

**20 Nov: inbox rules TIGHTENED (branch fix/renew-health-rules, NOT DEPLOYED — the user: "make sure you do not deploy
anything").** The team asked: only inboxes with a bounce rate BELOW 2% are added (2% or more left out, the old
campaign's own included; nothing is "added with a warning" any more); inboxes tagged Dead ALWAYS left out; and the
EmailBison warm-up score as an extra check — at least 90 over the last 14 days (judged once 20 warm-up emails were
sent; MIN_WARMUP_SCORE in inbox-health.ts), on our recommendation pending their confirmation. Measured 20 Nov on 2,805
connected inboxes: the score is ~ the share of warm-up mail landing in the inbox (90-94: 7% rescued from spam; 85-89:
13%); 776 inboxes score under 50 (almost all warm-up mail in spam). Real reviews read only: LIV Indy #1277 keeps 1,533
of 1,769 (216 warm-up, 14 bounce, 6 Dead left out; no pool); C21 #401 keeps 29 of 833 (804 warm-up under 90) and takes
83 same-group pool inboxes for its 1,000/day. Warm-up scores: EmailBison's warm-up list, 200 pages read 25 at a time
(6.5 s cold, held 30 min); unreadable = the review stops with a reason.

**Asked (BrokerStaffer spec, 19 Nov):** one button that renews a campaign round: the campaign takes the next number ("LIV Indy Realty 6 + Indianapolis Metro + ZF NS4 (EST)"), a copy with the original name gets the leads In Sequence or Sequence Finished, only healthy inboxes, the ZF / NO-ZF tag, the same settings and schedule, a review window first, and stays paused. **The team's answers:** keep Re-campaign and put this beside it; inboxes = the old campaign's healthy ones first, topped up from the wider pool (healthy, connected, with capacity). Not answered yet, built on the defaults we gave them: In Sequence leads are MOVED (as they do by hand), leads busy in another campaign are skipped, portal choice and Prospects picks follow the new campaign.

**Where:** Campaigns page (one EmailBison campaign ticked) and a campaign's Sequence tab, beside Re-campaign. Route `campaigns/[id]/renew` (GET review / `?job=` progress; POST `{token, poolIds, confirm}`, Campaign Management switch). Code: `lib/tools/analytics/campaigns/renew/` (naming, inbox-health, leads, links, links-store, renew, io, jobs), `components/screens/analytics/renew-dialog.tsx`.

**Follow-up the same day (the user, 19 Nov):** (1) "show if we cannot duplicate and renew any campaign little faster": the review now runs the cheap checks first (status, earlier round, no emails, an unfinished renewal: four small reads) and stops there — a refusal shows in ~1.5 s instead of ~30 s, with just the reason, a link to the series' current campaign, and Close (`preview.checked = "quick"`); drafts and archived campaigns grey the button out before any click, on the list and on the campaign's page (`renew/status.ts`). (2) The pool top-up rule: pool inboxes are added only when the kept inboxes' daily limits fall short of the campaign's own daily limit, and only the difference (`poolNeeded`); no limit set = the left-out capacity as before. Replacing the left-out capacity had added 234 inboxes to C21 #363, whose kept inboxes (3,503/day) already covered its 3,000/day — the Not connected ones it "replaced" were never sending. Now #363, #401 and LIV Indy get none, and the review says why. **LIVE 19 Nov 17:45 UTC (4a3c6d4, Railway 76a8e242)** on "yes change the top-up rule and deploy both"; live check read only 11/11 (C21 round 1 refused in 1.5 s with the link to #363; draft #1104 greyed out on both pages) and 27/27 (LIV Indy review, "No inboxes needed from the wider pool").

**Second follow-up (the user, 19 Nov): every lead goes.** "I want 'in sequence' and 'sequence finished' leads added to this new campaign whether they are present in any other campaign or not." Leads another campaign is emailing are no longer left out: adds and moves send `allow_parallel_sending` (they get both sequences; the review counts them). MEASURED on throwaways: a move WITH that option is a copy — the lead lands on the new campaign and stays In Sequence on the old one (still so after 4 minutes). So the run moves, waits, then `stop-future-emails` on the old campaign for exactly the leads confirmed on the new one (they read stopped_manually; their other campaigns untouched), re-reads, stops once more, and halts BEFORE renaming the old campaign if any is still being emailed there. A lead that never arrived is never stopped. With all its In Sequence leads moved, EmailBison marks the old campaign completed (as when the team moves leads by hand). The "How it decides" paragraph below describes the first version: leads busy elsewhere are now included. **LIVE 19 Nov 18:17 UTC (ff88f32, Railway d98c1b63)** on "deploy it"; live check read only: LIV Indy review 27/27, fast refusals 11/11, C21 #401 shows 8,143 leads with 3 "also being emailed by another campaign (added anyway)" 4/4.

**How it decides (all measured on throwaways, 19 Nov):** rounds = campaigns whose name minus one 1-3 digit number in the FIRST part is this name (an old round is refused and points at the current one; another campaign with the exact name is a warning). Leads by each lead's own status (a paused campaign's leads read `sending_paused` and EmailBison's status filter files them as never contacted): In Sequence → EmailBison Move, Sequence Finished → copied; a lead In Sequence on any other campaign (drafts count, paused don't) is left out BEFORE the move — Move would stop it on the old campaign and not add it (it would drop out of both) — and re-checked just before moving. Inboxes: connected and 30-day bounce rate under 5% (2-5% added with a warning; judged after 100 sends; rate = bounced ÷ (sent + bounced) because a bounced send loses its send row); the capacity of the left-out ones is made up from the pool (under 2%, not Dead/Warm up, not the intro sender, spare capacity from the last 24 h, same inbox group first; each re-checked live before adding). EmailBison's Duplicate carries sequence, settings, schedule and limits, drops tags/inboxes/leads; a name-only rename keeps every setting. The copy is a draft. A hand-pinned analytics client (6 exist, e.g. Hetherington #1214) is pinned on the new campaign once the sync lists it (the job retries for an hour).

**Safety:** order copy → name → tag → inboxes → copies (any failure here deletes the copy: nothing changed) → move (from here never undone, always told) → old campaign renamed last → links. The run re-reads everything and refuses if names, tag or the old campaign's inboxes changed since the review. Audit rows `duplicate-renew-started / -copied / duplicate-renew` all on the OLD campaign; a run that did not finish and whose copy still exists BLOCKS the next review (so a restart mid-run never makes a second copy). One run per campaign at a time, as a server job (survives a closed window).

**Analytics 098 (`098_os_inbox_recent_bounces.sql`, Analytics repo; read-only, service_role only): RUN by the user 19 Nov.** Verified on production: identical to direct counts of the same tables for 7 inboxes; all 2,998 live inboxes in 5.4 s. Without it the review says the health check is not switched on and refuses to run.

**Verified:** 3,803 tests (95 for renew, incl. every finding of an independent review); 098 on a local Postgres (edge cases, 40-60 ms at production volume, anon refused). Live on throwaway campaigns only (Saturday-only schedule, example.com leads, EmailBison's forecast checked 0 before real inboxes went on, every write behind a guard, all deleted): EmailBison behaviour probes, the real code end to end 42/42, the pool 12/12, an interrupted run blocking the next review 7/7, local Chrome through the UI 32/32 (review, confirm, close mid-run, reopen, result, refusal to renew twice). Real campaigns only read: LIV Indy's plan matched EmailBison's own counts exactly (2,506 / 1,892 / 254 / 10). **LIVE 19 Nov 17:04 UTC (c2ce76a, Railway 09f4eba5)** on the user's "deploy it". Live check as staff with every write blocked, nothing pressed: LIV Indy's review from the Campaigns page and from its Sequence tab, round 6, 4,396 leads, 1,769 inboxes, ZF, limits, no blockers; two campaigns ticked = disabled; Cancel/Escape; phone width fits; 29/29, no page errors. No campaign has been renewed for real yet: watch the first one (audit rows `duplicate-renew*` on the old campaign). Before the deploy, with the real 098, read only: LIV Indy's review in 16.4 s (round 6; 2,455 to move + 1,941 to copy; 1,769 inboxes all connected, 0 left out, 20 warned at 2.4-2.5%, no pool needed; no blockers), and in local Chrome 26/26 with every write blocked (nothing pressed). 

---

## 0.15 Inboxes: Bounce rate, Sync with EmailBison, deleted inboxes; Instantly switched off in Campaign Analytics — 19 November

**Asked (client, 18 Nov):** a Bounce rate (%) column on Inboxes like the Domains view; a manual sync button; inboxes under the ALL tag shown disconnected while EmailBison shows them connected. **Then (user, 19 Nov):** "remove instantly from the sync button in this inboxes work and from the analytics tool. they have stopped using instantly. make sure you do not delete the code as we can use that later."

**Inboxes (964b77b):** Bounce rate column (Bounced ÷ Sent, all time, as Domains counts it; added to saved column choices, prefs v3). "Sync with EmailBison" button (`POST /api/tools/analytics/inboxes/sync`, Inboxes switch) runs `sync-senders` and re-reads warmup at most every 10 minutes; the list re-reads fresh (`cachedGet` `fresh=1`). **The disconnected ALL inboxes:** `sync-senders`' archive step read the live `sender_emails` rows in one unpaged select, capped at 1,000 of 3,482, so the 484 inboxes deleted in EmailBison were never archived (all 61 ALL-tagged "Not connected" ones among them; EmailBison returns 404 for each). Now `sync/reconcile.ts` pages the whole table (also used for Instantly accounts). **At the next sync after this deploy (scheduled every 3 hours, or a Sync press) the 484 are archived**: the list drops 3,482 → 2,998 and "Not connected" ~596 → ~177. Archived only: an inbox that reappears in EmailBison comes back.

**Instantly switched off in Campaign Analytics (98b427e):** BrokerStaffer's last Instantly send and reply were 8 Sep 2026, yet its 14 sync jobs ran ~620 times a day. `src/lib/tools/analytics/instantly-switch.ts` holds `ANALYTICS_INSTANTLY_ON = false`; set it to `true` and deploy to bring everything back (no code or data deleted). Off: the `sync-instantly-*` jobs stay registered and scheduled but are never dispatched, are left out of sync health, and the run route answers 409; every figure is EmailBison's, history included (the user's choice: 90-day and all-time totals and client lifetime sent drop Instantly's share); Attribution counts EmailBison and Direct outcomes (Instantly's 967 leave totals, coverage, list and counts); no Platform filter, no Instantly campaigns, inboxes or Estate switch, no "EmailBison only" notes; the Assistant/connector tools follow. **Not switched** (separate tools): Master Inbox, Client Health, lifecycle campaign pauses, portal DNC blocklists still call Instantly.

**Verified:** 3,708 tests (the old Instantly tests pin the switch on and keep guarding the kept code; flipping it fails 10 new checks). Local Chrome against live data with database writes faked: the sync would archive exactly the 484; every analytics screen loads with no Instantly, and the server read no Instantly table, function or API. Live Chrome 36/36 as staff, writes blocked, Sync not pressed; no Instantly run since the deploy; logs clean.

---

## 0.14 New portal: Switch portal, for a client on more than one portal — 19 November

**Asked by a client:** "Can a user have access to two portals? Would they need to use the one-time login to access each?" Already yes, and no: a portal sign-in belongs to the email (`os_portal_sessions.email`), `allowedPortals(email)` returns every portal that email is listed on, and `/portal-signin/done` sends someone with two or more to the "Choose your portal" list. The sign-in lasts 30 days. What was missing was a way back to that list from inside a portal.

**Built (46c5120, Railway 32d4deb1):** a "Switch portal" link beside Sign out (`switchesPortal` and `SWITCH_PORTAL_HREF` in crm-preview/model.ts), shown only to a client listed on more than one portal; it goes to `/crm-preview`, the list. Staff are unchanged (they have the preview bar's portal dropdown). On a phone it sits in the slide-in menu.

**Verified:** 3,663 tests. Local Chrome 13/13 with a made-up client sign-in (never stored) listed on the Demo Portal and BrokerStaffer's own: one sign-in, the list, both portals, Switch portal in each, phone menu, one portal = no list and no link, an unlisted portal still Not found, no write tried. Live Chrome 7/7 as staff with writes blocked: the live code carries the link, staff see their bar and no link, desktop and phone, no page errors. The client's view was not signed into on the live site.

**Reply sent to the client (draft given to the user):** one sign-in opens both portals; pick one from the list, "Switch portal" next to Sign out goes to the other.

**Inboxes work:** deployed 19 November, see 0.15.

---

## 0.13 Hand-off page: the two-click Save is red and reads Confirm — 18 November

**Reported:** "I was able to set up LIV, but the save button has gone inactive since I set Rise to on." Rise Real Estate Tujunga's switch-on had saved (17 Nov 19:09 UTC, Practice), so its Save was grey with nothing left to save. The real fault showed once a row is set to Live: Save becomes a two-click button (`ConfirmButton`, settings/ui.tsx), and os.css sets every `.btn`'s colour, border and background with `!important`, so its inline red was thrown away and it rendered plain white beside the blue Saves. After one click its label ("Click again: … can receive real emails", 393px) was cut off in the 80px column and it disarmed after 4 seconds.

**Fix (353adae, Railway 96b11ee5):** the red is in mi-settings.css (`.mis-confirm`, selectors that beat os.css), so every two-click button on the Master Inbox settings pages is red as designed; the hand-off row's armed label is "Confirm" (the full sentence is the hover text); the column is 96px.

**Verified:** local Chrome 16/16 with live sending switched on and every write refused; live Chrome 13/13 as admin@outreachify.io with writes blocked, Rise only changed on screen and never saved (still on, Practice); logs clean.

**Also found:** LIV Indy Realty is Live with Mode "As set above", and the page-wide mode is One click, so LIV is not automatic. Told the user.

**Deployed 19 November (see 0.15), was on branch `feat/inboxes-sync-bounce`:** Inboxes Bounce rate column, Sync with EmailBison, and the fix for deleted EmailBison inboxes staying on the list (the archive step read 1,000 of 3,482 rows; 484 deleted inboxes still shown, 419 "Not connected"). Deploying it archives those 484 at the next sync.

---

## 0.12 The Assistant for Gabriel Castillo, scoped to what he can see — 18 November

LIVE as `91b7fa3` (Railway 2addf560). The user: "give access to the AI assistant on the OS to Gabriel Castillo"; asked,
"Only what he can see" (the Assistant had been admins-only since Eddy's 5 Oct rule).

- **Opened by name**: `identity/named-pages.ts` → `assistant: [gabo075823532@gmail.com]`; `canUseAssistant` (admin or
  named) guards the page and all three chat routes. Chats are per person, as before.
- **Scoped tools** (`tools/assistant/viewer.ts`): each tool needs the Team-access switch of the screen showing the same
  data. Money (`client_billing`, `billing_overview`) is the Billing tab's people only; `commissions`, `team`,
  `notifications`, `data_consistency`, `reply_agent_status` are admins only; a tool with no rule is admins only.
  The model is offered only the person's tools (`toolSchemaFor`) and the turn refuses any other (`handlersFor`);
  `runTurn` requires who is asking. `client_report` leaves out Stripe and scrapes, `client_overview` its scrapes,
  `workspace_home` its Performance client counts — each says so, never zero. The model is told, in people's words,
  what is closed (without it "agents in Dallas" looped on conversation search). Admins and the Claude connector: unchanged.
- **Proof.** 3,662 tests; 6 deliberate breaks caught. The real engine, model and data as Gabriel (read only, no chat
  stored): billing, commissions and the agent database refused in one line with nothing read; reports without money;
  Interested replies, rankings, Home and a client overview answered; an admin still gets MRR. Local Chrome as Gabriel,
  Amy and the owner 12/12; live (as the owner) 4/4 + smoke 7/7. An independent review found no leak.
- **Raised, not changed:** the Clients list's MRR and Total spend columns come from
  `/api/workspace/clients/stripe-summary`, which checks no person — anyone with the Clients switch sees them.
- **18 Nov ~14:40 UTC the agent database (Supabase project for `AGENT_SEARCH_SUPABASE_URL`) answered 503 to every
  request** ("Could not query the database for the schema cache"); a market load had already timed out at 14:09.
  Not caused by this deploy. It answered normally again by 14:51 UTC (re-checked).

---

## 0.11 Brokerage hand-off: Practice or Live per client, Amy, its own menu entry; Bounce rate on Domains — 18 November

LIVE as `122effa` + `a31f3fa` (Railway c3432e70). Eddy and Amy asked how to turn on automatic hand-off and to make the
setting easy to find; Amy's link had opened Labels (the tab was admins-only and she isn't an OS admin).

**Practice or Live per client** (the user: "we do not want to make changes each time for new clients in railway").
Each row of Master Inbox › Brokerage hand-off has a **Sends** choice, stored as `os_clients.relay_settings.live` (jsonb,
no migration; written only once chosen). `deliveryMode` needs it for "live" at all three checks — the decision, the
re-check before a send, and the release of a reply held over a cap. Never chosen is Practice (it said "follow the
server list" only while `OS_BROKERAGE_RELAY_LIVE_ONLY` existed, so the switch-over sent or stopped nothing by itself).
A practised hand-off says `practised: this brokerage is set to Practice`. Choosing Live keeps the two-click
confirm. **The Railway variable `OS_BROKERAGE_RELAY_LIVE_ONLY` is deleted** (it was brokerstaffer.com,
myrehomebase.com, hetheringtonteam.com); BrokerStaffer, Homebase and Hetherington were set to Live on the page first.
A new client: switch On (starts in Practice), review with View email, set Live — no Railway step. Setting the variable
again would act as an extra fence on top, as before.

**Amy** and, from 21 Nov on the user's word (Gabriel asked, to manage hand-offs and introductions), **Gabriel
Castillo** (gabo075823532@gmail.com) have the page by name (`identity/named-pages.ts` → `brokerage-relay`; its five routes behind
`auth/require-relay.ts`: admins and the named people). **Menu entry** Master Inbox › Brokerage hand-off
(`/inbox/brokerage-relay`), shown only to whoever may open the page (`NavLeaf.page`, `canSeeLeaf`; the search
palette too). The page's saves now say so when the server can't be reached.

**Bounce rate on Domains** (Hassan Ahmed): Inboxes › Domains gains Bounce rate — bounced ÷ sent, all time, over the
inboxes that report both; "-" when unknown; sorts. Cherry-picked from his repository (github.com/HassanAhmedShaik/
OS-project) as `a31f3fa`, his authorship kept. **He had deployed it by CLI before pushing**, and a deploy from `main`
replaced it for about an hour: check who made the live deployment (`railway deployment list --json`,
`meta.cliAgentSessionId`) before any OS deploy, and push before deploying.

**Proof.** 3,651 tests; 8 deliberate breaks caught. Local Chrome as the owner, Amy and a teammate (26/26, palette 2/2,
Sends column 12/12). Live, writes blocked: the page 6/6 (exactly the three Live, the rest Practice, the list gone),
Domains Bounce rate 5/5, smoke 7/7, logs clean; a read-only run of every client's decision with the live settings:
only BrokerStaffer, Hetherington and Homebase would send for real.

---

## 0.10 Market: Avg. sales price filter and column, 17 November

The user asked for a filter and a column for average sales price on the new portal's Market. LIVE as `910fb72`
(Railway ba7d5480).

**What it is.** The agent database's own `avg_sale_price` — "LTM Avg Sale Price", the last 12 months, the figure
the Database app calls "Avg. sales price". In a market scoped per MLS the database uses, for the filter, the row and
the sort alike, `sum(coalesce(avg_sale_price, 0) * coalesce(units, 0)) / nullif(sum(units), 0)` over the market's
MLSs (fn_agent_where 0126, fn_filter_search 0119); otherwise the agent's own column. Bounds are inclusive; the
order is `nulls last, a.id`. About 15–25% of agents' averages are not volume ÷ units, so the column shows the
database's figure, never a quotient. Agents with no sales show "–" (scoped) or $0 (not scoped, as sales volume).

**Where.** Market's filter bar ("Avg. sales price", quick picks $250K+ … $1M+, or a Min – Max) — the same bar is on
Prospects and the Setup wizard; a sortable column after Units; the export's columns (`Avg. sales price`, the
agent's own figure, as sales volume and units already are). Query keys `minPrice` / `maxPrice`, sort `price`.

**Memory (market-memory.ts).** The price filter and order are answered from memory only after their own proof
(`provePrices`: 12 real queries both ways, including each row's price to the cent), run once the market itself is
proven (`priceReady`). Until then, or if it differs, those requests go to the database and the rest of the market is
unaffected. Scoped prices are summed exactly as whole numbers (`PriceSums`); a price that can't be exact keeps the
filter and order on the database but still shows in the column (independent review). A proof the database couldn't
finish is tried again after 5 minutes, when a price is next asked for (`requestPriceProof`); one that differs waits
for the copy's 30-minute refresh. Logs: `[market-memory] …: average sales price ready in N s — 12 checks matched`.

**Layout.** One more column: between 761 and 1439px the Market headings may wrap and the brokerage column narrows
(preview.css), so the table still fits at 1280px. 1440px and wider are unchanged; a phone scrolls the table.

**Proof.** 3,635 tests; 9 deliberate breaks caught. Real-data parity on six markets (Demo, Keyes, Douglas Elliman Las
Vegas, Rafeh — scoped; SERHANT. NJ, Howe — not): totals, order and every price identical. Live, every write blocked:
Demo Market 45/45 (every filter, range, sort, page 2 and combination row-by-row against the database; ~0.3 s round
trip from India once warm), Prospects 5/5, List sort + Setup 4/4, real portals 7/7 (Keyes 20,915; BrokerStaffer's own
43,315 on the database path; Keyes's Prospects), smoke 7/7, logs clean. Right after a deploy a price change takes 2–5
s for about 80 s, until the market and its prices are proven.

---

## 0.09 Demo Portal card links to the new portal, 17 November

The user asked for the Demo Portal card at the top of **Client Portals** to carry the new portal's address instead
of the old `portal.brokerstaffer.com/portal/demo-portal-…` link. LIVE as `2284755` (Railway a3bc0fd9).

- The card shows and **Copy link** copies `https://os.brokerstaffer.com/crm-preview?client=<Demo id>`; **Open demo
  portal** opens `/crm-preview?client=<id>` in a new tab. Helpers `newPortalUrl` / `newPortalPath` in
  `lib/tools/master-inbox/portals/public-url.ts` (tested).
- **It opens after sign-in only** (OS staff with portal access, or the Demo's testers: admin@outreachify.io, Eddy,
  Amy). The old link opened for anyone, so it can't be sent to a prospect the way the old one was. The old link
  still works; it is just no longer on the card.
- Every real client's row is unchanged (its own old link).
- Checked live, writes blocked: the card at 1440 / 1280 / 390 px, Copy link with the real clipboard, the link
  opening the Demo in the new portal, 60 real rows unchanged, logs clean. The card's layout is exactly as before
  (it is as wide as the client table, inside the page's own sideways scroll).
- After this deploy the Market view threw one React #418 on its first load, then 0 in 3 reloads: the same
  first-load-after-deploy blip seen 29 October, not this change.

---

## 0.08 Billing page on a shared card, 17 November

**Asked** (BrokerStaffer, moving Douglas Elliman Las Vegas to the new portal first): Las Vegas's Billing page said
"handled by our team, because it shares a payment method with another account". One Stripe customer ("Douglas
Elliman Real Estate") pays for two clients: Las Vegas's subscription and Los Angeles's (churned in the OS). Every
invoice on it belongs to exactly one of the two subscriptions.

LIVE 17 Nov (`6cf2f1f`, Railway `961ba129`); live check 37/37 with the Campaigns one (Las Vegas desktop and phone: its
8 invoices linked, no Manage billing, the note; an invoice link opens at Stripe; every live portal's data answers and
only Las Vegas is on a shared card).

**Now** (`billing-pick.ts invoiceScope`, used by `billing-page.ts`): on a customer that is the client's alone,
nothing changes. On a shared one, the page lists only invoices of the client's OWN subscriptions (owned by a link,
the record, or the OS having made it; never a guess, never one another client lists); "Manage billing" is hidden
(Stripe's page would show the other client's subscription and let it be cancelled) with a line saying card and plan
changes go through our team. Every subscription client's invoice numbers now link to Stripe's page for that
invoice (view, PDF). Checked read only on every live portal: only Las Vegas changes (8 periods, VGSY6AIO-0002 to
-0016, its even numbers); everyone else identical plus links; browser 24/24 desktop and phone.

**20 Nov: Manage billing turned ON for Las Vegas anyway** (the client asked for the button; the user: "Turn it on
anyway, if one person manages billing for both offices"). `SHARED_BILLING_OPEN` in `billing-pick.ts` lists the
clients whose shared Stripe customer may still open Stripe's billing page, by **os_clients id** (Las Vegas =
`7fb537e9-…`; the portal id `20b335bf-…` is a different id and does nothing there). Stripe's page shows the whole
customer, so Las Vegas also sees Los Angeles's (paused) subscription: accepted. The invoice list stays Las Vegas's
own. Los Angeles, Discover Phx, JPAR Iron Horse, Raintown and Discover Flag (all on shared cards) stay refused. LIVE
20 Nov (`e3c8b9b`, Railway `25d732a4`); live browser check 29/29 desktop and phone (button shown, not clicked).

## 0.07 Campaigns: clients edit their own emails, 17 November

LIVE 17 Nov on the Demo Portal (`ea98ca0` + `5e1e282`, Railway `961ba129`; migration **0052** run by the user first).
Real portals stay "Coming soon" until `OS_PORTAL_CAMPAIGNS` names them. Live check 17 Nov: Demo list, editor, a real
save on the Demo's sample and back (row identical after), phone; real portals Coming soon and their data a bare 404.
Save bar alignment fix `5423c17` (Railway `d5973aef`): live 78/78 across 10 widths (1920 to 360), folded sidebar,
keyboard, long emails, reduced motion. **Only on the Demo Portal, checked live on all 61 other portals** (switched on
or off): Campaigns page Coming soon with the Soon badge, list and campaign data a bare 404, a save POSTed straight at
the server a bare 404. `OS_PORTAL_CAMPAIGNS` is unset on Railway.

**Asked** (Slack, 16 Nov): clients edit their campaigns' emails on the portal's Campaigns tab (Eddy: "we purposely
left a campaign tab with coming soon"), any time, with no approval, because the copy must fit rules: at most 125
words, no links or images (Amy). They may change the number of emails and the days between them; edits go live
straight away; every change is posted to #portal-update.

**Who sees it.** The Demo Portal always. A real portal only while `OS_PORTAL_CAMPAIGNS` names it (`all`, or portal
ids, comma separated); otherwise its page stays "Coming soon" and the API is a bare 404. Staff on a real portal can
edit too (staff act on every portal), unless it is switched off or held for an unpaid invoice.

**Whose campaigns.** The client's own EmailBison campaigns, by the prospect sync's rule: the strict mapping in
Analytics (`campaignsOfClient`) plus the ones made at setup; for a client with several portals, only those routed to
this portal (`os_campaign_portals`). Every read and save re-checks. Finished campaigns are read only and folded
behind "Show N finished campaigns".

**What a client can do** (`lib/crm-preview/campaign-copy.ts`, pure; the browser runs the same code): change wording
and subjects, the days between emails (1 to 30), whether a follow-up is a reply in the same thread, add emails at the
end (10 at most; a longer campaign the team made can still be edited), remove an email that hasn't been sent and has
no A/B versions (never the first), edit each A/B version. **Rules, on what they change only:** plain text; no links,
web or email addresses, images, formatting (also when split across choices: `acme{.|.}com`); at most 125 words (each
choice at its longest); subjects at most 60 characters; only fields the campaign can fill ({FIRST_NAME},
{SENDER_FIRST_NAME}, {SENDER_FULL_NAME}, and any the campaign already uses). An email they don't touch is never
rewritten, even if it breaks a rule. The team's 2,155 emails were run through the rules: no false link flags.

**The save** (`lib/crm-preview/campaigns.ts`): refused if the campaign changed since the page read it (a fingerprint
of every step); removals first (a refused one stops the save, nothing changed), then changed steps, then new ones;
read back and returned. **EmailBison facts, checked live 17 Nov on throwaway campaigns that could not send:** a
running campaign's steps can be updated, added and deleted with no pause; deleting an email renumbers the ones after
it by itself; A/B versions keep their own numbers and are NEVER renumbered by us (doing so shifts emails); a version
needs `variant_from_step_id` on update (the field the Sequence tab's 26 Oct failures lacked); a version must be created
in the same request as its email; a reply goes out as "Re: <the subject that agent got on email 1>", whatever subject
the reply step stores; `{{FIRST_NAME}}` sends like `{FIRST_NAME}`. Each save writes one `portal-edit-sequence` row to
Analytics `campaign_audit_log` (steps as they were, to restore from) and posts to #portal-update with a link to the
campaign in the OS.

**Tested:** unit 3,609/3,609 (rules, plan, saves with a fake EmailBison, routes, the portal's guard tests); live
round trip on a running throwaway campaign 17/17 (8 throwaway campaigns 1287–1294 made and deleted, none could send);
browser (local build, every outside write guarded): Demo 65/65 and 37/37, real portals read only 22/22 (22 portals,
88 emails, 35 versions), Coming soon unchanged with the switch off 5/5. Three rounds of independent review; every
finding fixed and re-tested (links split across choices, the gap before a turned-off email, edits kept on a failed
save, nesting capped at 3 and counting made linear — hostile input answers in under 15 ms, exact word counts, the
Back button). The team's 2,155 emails pass except 9 old ones that really break a rule ({firstName} in lower case ×8,
one of 186 words).

**Not changed, found on the way:** Campaign Management's Sequence tab can't save a campaign with A/B versions
(EmailBison wants `variant_from_step_id`, which the editor drops — the 26 Oct failures). Adding the field alone would
be unsafe: that editor also renumbers versions among the emails, the move that shifts a sequence. It needs its own
fix (keep versions' numbers) and a live test.

**23 Nov — LIVE ON EVERY PORTAL (f1aa90a + OS_PORTAL_CAMPAIGNS=all, Railway cee63f2f; live checks: 8 real portals
34/34 read-only as staff, Demo round trip 19/19).** (The user: "make campaigns page live for all the clients".)
**Hotfix same day (2e53f6b, Railway 0c196c75):** the two Campaigns routes were missing from `proxy.ts`
CLIENT_PORTAL_PATHS, so a signed-in CLIENT got 401 on Campaigns for ~40 minutes (16:33–17:16 UTC) while staff were fine;
the go-live checks ran as staff. A test now requires every route under `src/app/api/crm-preview` to be on that list. Before the switch:
a read-only audit of all 63 real portals with the page's own code (391 campaigns, every one opens; none in two clients'
portals; list and live status agree; 196 have A/B versions; 39 portals switched off show read-only); the local build
with `OS_PORTAL_CAMPAIGNS=all` driven in Chrome on every portal (saves blocked in the browser, every server write
refused); the live Demo round trip (rules, confirm, save, reload, restore). Fixed with it: the portal chat's guide and
Help's "Can I change my emails?" said to ask a person — both now follow the switch, as the tour already did
(chat-tools.ts CAMPAIGNS_HELP, static-pages.tsx faqFor).

**Names hidden from clients (23 Nov, the user: "client should not see the campaign names in the campaign page in new
portals").** A client gets "Campaign 1", "Campaign 2"… (oldest first by EmailBison id, among the campaigns shown;
finished ones listed newest first) and never EmailBison's name — not on screen and not in what the browser receives
(campaigns.ts `named` at the edge of list / read / save; the routes ask for the real name only for `viewer.kind ===
"staff"`, shown to our team in small grey "only our team sees this" text). The history row and the #portal-update post
keep the real name. Also: the page no longer sends a lead's `campaign_name` to the browser (nothing showed it), and the
portal chat's pipeline_agent tool no longer returns it. Tests pin all of it (a deliberate leak failed 6 of them).

**24 Nov — SENDING ONLY, NAMED BY MARKET (e8717fc, Railway 558f3b55).** BrokerStaffer: "Only show Sending Campaigns
on the Campaigns Tab. Clients shouldn't see paused or finished campaigns. Campaigns shouldn't say 53, 54 etc." The
user picked the market name, and that our team sees the same list as the client. `onPortal(status)` (active, queued,
launching) gates the list, opening one by id (404 "isn't sending right now") and a save (409 `not-sending`, refused
before anything is written; the live status is checked too). The label is `marketOf(EmailBison name)`: the first
" + " part after the client's that isn't a copy code (ZF, NS1, "… Copy", Prospects, N-CI), the sender "Nicole" or a
time zone; "Your campaign" when there is none; the same market twice is "East Bay" and "East Bay (2)", oldest id
plain. The list is A to Z. The "Show N finished" toggle is gone; the empty state says no campaign is sending. The chat
guide and the tour say the page shows sending campaigns. On the day: 15 campaigns sending across 23 open portals;
about 11 portals show the empty state. Live checks read-only as staff 34/34 on every open portal; a fake client
cookie reaches the route (404 from the route, not 401 from the proxy). Not checked with a real client sign-in.

**To ship (done 23 Nov):** run 0052 → deploy → check the Demo Portal's Campaigns tab → later set `OS_PORTAL_CAMPAIGNS` (start with
BrokerStaffer's own portal). Before real clients: Eddy to approve the Help answer "Can I change my emails?" (still
says "ask support"); campaign names show as named in EmailBison (internal codes like "ZF NS1" included).

## 0.06 Pay per lead: the portal's Billing page, and prospect adds EmailBison never applied, 16 November

LIVE 16 Nov: `17fb37c` (Railway `eb9fad33`) and the phone layout `c3fab06` (Railway `844af186`).

**The audit that found both** (16 Nov, read only, Homebase and Hetherington): the lead numbers agree everywhere a
person reads them: Master Inbox, the client record's Billing tab, the lead cap, Client Health, the portal pipeline.
Homebase: John and Ram (4 Nov) billed and paid, $500, WEMAGCSG-0002; Daniel waived; current period 0; cap 2/2.
Hetherington: Anne Sena (10 Nov), period Nov 5 to 18 = 1; cap 1/4. **The one wrong screen was the portal's Billing
page**, which read "No billing periods yet" for both.

### The portal's Billing page for a pay-per-lead client

It was built for subscriptions (`billing-periods.ts`: a Stripe subscription invoice's service period, introductions
counted). A pay-per-lead client's invoices are the OS's own, one line per lead, with no service period. Now
(`lib/crm-preview/billing-per-lead.ts`, pure and tested; read by `billing-page.ts`):

- **Which clients:** pay-per-lead settings in **live** mode (`modeOf(settings) === "live"`). A test row bills no one,
  so it keeps the subscription page. If the settings can't be read, the subscription page is shown, never an error.
- **Periods:** every `every_days` from `anchor_date` up to today, newest first, at most 12, exactly as the Billing tab
  has them.
- **The number:** a charged period shows what was charged (`lead_count` on its record), never a recount. The running
  period counts leads so far (`periodLeads`, the Billing tab's own count: Interested labels, waived leads and
  corrections left out). An ended period with no record is counted the same way. One the automatic run previewed
  shows the preview's count.
- **Statuses the client reads:** paid → Paid, charged → Due, failed → Unpaid, draft → Being billed, running → In
  progress, ended with leads and not charged (or voided) → Not billed yet, ended with 0 → No charge. A voided
  invoice's number is never shown.
- A period whose leads can't be counted just then shows a dash, never a wrong 0. The page is cached 2 minutes per
  client (`ttlCache`, shared store `crm-preview-per-lead-billing`).
- **On a phone** each period stacks: dates, then invoice and status, the count large on the right with its unit.
  This applies to subscription clients' Billing too (`mobile.css`, `.crx-bills`). Desktop is unchanged.
- **Manage billing** opens the client's one Stripe customer. Checked live for both clients: it is the same customer
  the per-lead invoices are on.

Two design notes, not changed: once a client is live per lead, its older subscription invoices are no longer listed
on this page (they stay in Stripe, behind Manage billing); and periods start at `anchor_date`, so an anchor set
earlier than go-live would list periods before it (as "No charge" or "Not billed yet").

Verified live in Chrome (GET only, writes blocked): 46/46 checks for Homebase and Hetherington at 1440px and 390px,
plus The Toll Group (subscription) unchanged at both widths.

### Prospect sync: an add EmailBison didn't apply was recorded "Added"

**What happened:** on 6 Nov a market change on Hetherington removed 482 leads from campaign 1214 (EmailBison applied
482) and re-added 502 two minutes later; EmailBison applied **0** of them (`campaign_audit_log`). The sync still
recorded all 502 "Added", because `judge` checked with EmailBison's **global** lead search
(`findLeadsByEmail`), which still listed the leads in 1214. That search lags a removal.

**The fix** (`prospect-sync/run.ts`): an add counts as done only when **the campaign's own lead list** shows the lead
(`searchCampaignLeads`, through `onCampaign` / `membershipOf`). A global-search claim that the lead is already in one of the
client's own campaigns is checked the same way before it is believed. When EmailBison can't confirm either way
(error, timeout, or more hits than the one page it returns), only that lead is retried next run ("EmailBison didn't
confirm it is in … — trying again"); the rest of its batch is decided. Other clients' campaigns are still read from
the global search (they decide "in another sequence", which parks a lead for the weekly retry). 83 sync tests,
including the 6 Nov sequence.

**The repair** (the user's word, 16 Nov): Hetherington's shown prospects (DNC'd agents left out) that were in no
campaign, **23 agents**, were queued through `recordProspectChanges` (the route a client's own move takes) after
the fix was live. The live run: 23 claimed, 23 done, each confirmed on 1214's own list. 1214 went from 469 to 492
leads and is **still paused**: Gabriel paused it by hand on 10 Nov, and the lead cap only restarts campaigns it paused
itself.

**Other clients, checked the same way (read only):**

- Since 25 Oct, EmailBison applied fewer adds than were sent on 1103 (Homebase), 1104 (Homebase Boston, not a sync
  campaign) and 1213 (Premier), all on 3 Nov. No shortfall since the fix went live.
- **Homebase:** 212 shown prospects are recorded "Added" but are in neither campaign. 190 of them are explained:
  Gabriel removed 190 from 1103 through the OS on 4 Nov (`remove-leads`, applied 190). The audit log does not record
  which leads, so the other ~22 can't be told apart by name; they may be this same bug. Left alone (team decision on
  the 190).
- **Premier:** churned since 3 Nov; its skips ("no longer a client") are correct.
- Campaign 1214 also holds **3 leads that never went through the sync** (added directly in EmailBison). None is on
  Hetherington's DNC list. Left alone.

## 0.05 Inboxes: replies and positive replies, by inbox and by domain, 14 November

The client: "add to Inboxes the domains and inboxes that get the most replies
and positive replies. Positive replies are always the ones we tag as
Interested on Master Inbox, not what Bison tags as Interested."

**On the page** (Inboxes, `/analytics/inboxes`): three columns first after
Email, shown by default — **Replies (Master Inbox)**, **Positive replies**,
**Positive rate** (positive ÷ replies) — sortable and in the Numbers filter; a
**Domain** filter; and a **Domains** view (switch under the title, or
`?view=domains`): one row per sending domain adding up the inboxes the
filters leave (Inboxes, Sent, Replies, Positive replies, Positive rate), most
positive replies first. A domain's name opens its inboxes. People who had
picked their columns keep their choice and gain the three
(`column-prefs.ts`, version 1 → 2). Columns and Loading moved from the filter
bar to the count line (the bar no longer wraps at 1,366px and up).

**The definitions** (`lib/tools/analytics/inbox-positives.ts`, every number
below measured 14 Nov):

- **Replies come from Master Inbox, not the platforms' Replied.** Instantly's
  Replied on this page is only what the sync stored (one inbox: 9 replied,
  32 positive), so a rate over it exceeded 100% on 274 inboxes. A reply is a
  Master Inbox conversation — one per lead and campaign; each exists because a
  lead replied — not in Trash, not labelled only OOO / OOO Sequence /
  Automated Response now. Master Inbox holds replies from May 2026. 13,622
  replies.
- **Positive = ever labelled Interested or Introduction** (`label_history`,
  migration 0080), unless any label it carries now is a correction (Not
  Interested, Not Qualified, Do Not Contact, Unsubscribe, Broker/Owner —
  pay-per-lead billing's list, a test keeps them equal; 434 conversations
  carry two labels, all are read). Interested is mostly Master Inbox's AI
  labeller's (443 of 650 on record), which the client's "the ones we tag as
  Interested on Master Inbox" includes. Introduction counts because before
  14 Oct the team mostly introduced straight from the reply and the
  Interested label was not kept: 629 conversations were ever Interested, 1,430
  more introduced without it. **This inclusion is our reading of the request —
  confirm it with the client.** 1,847 positives.
- **Which inbox: the one the lead's first reply was addressed to** (its
  "To"), then our first email's sender, then the conversation's
  `outbound_sender_email`. That last one follows the newest email we sent, so
  after an introduction it names Nicole's brokerstaffer.com inbox — it would
  have held 247 positives; it holds 13 (campaigns really sent from it). 31% of
  positives and 4.7% of other replies were elsewhere than the recorded inbox.
- One mailbox can be an inbox on both platforms (533 addresses): a reply
  counts on the platform it came through. If Instantly's list cannot be read,
  its replies are set aside and the note says so, never moved to EmailBison.
  413 replies (49 positive) went to addresses that are no longer an inbox on
  either platform; the note says that too.

**Reading** (`inbox-positives-load.ts`, read only): label history, every
conversation and its labels now, every inbound message's recipients (~17,300),
and our first email on the positive ones — about 50 requests, every large one
paged by id (not offset, so a label changed mid-read cannot repeat or skip a
row). Fresh 5 minutes, then served stale for up to a day while a fresh read
runs; warmed once 12 s after boot (`instrumentation.ts`, not periodically). The
route waits at most 25 s: a slow read shows a dash and "reload the page in a
minute" (the read carries on and is kept); an unreadable Master Inbox shows
dashes and the reason, never zeros.

**Opening a domain** adds a history step (`?domain=x.com`), so the browser's
Back — or "← All domains" — returns to every domain with the Domain filter as it
was; a link to `?domain=` from elsewhere switches views instead of leaving the
page. The Domains count line counts addresses (346 mailboxes are on both
platforms), as the Inboxes column does.

**Also fixed:** both tables brought back an old page when a filter was set and
cleared again (the page was remembered per filter combination).

Proof: 3,517 tests (new: rules 16, loader 9 against a database that caps at
1,000 rows, domains 6, prefs 5, model 3, route 5 incl. the 25 s limit); 32/32
deliberate breaks caught; an independent review, every finding fixed or
answered (the corrections list deliberately matches billing's); the real
route on real data (totals reconcile exactly: rows + unattributed = every
reply; no inbox has more positives than replies); real Chrome on a local build
reading real data with every write refused, 85–86 checks at 1,280 / 1,440 /
1,920 wide (every figure against the route, sorts, filters, opening a domain
and Back / Forward / links, saved columns, paging, keyboard, layout).

---

## 0.04 A stop label from the selection bar stops the person, 14 November

Since 8 Oct, labelling ONE conversation Hostile, Unsubscribe, Do Not Contact or
Add to Blocklist stops the person everywhere: their address (and any other
address they replied from under the same name) goes on the EmailBison and
Instantly blocklists, and their EmailBison conversations are unsubscribed by
reply id (`inbox/apply-label.ts` → `inbox/dnc.ts stopThreadPerson`). Hostile
also marks the lead do-not-contact on the conversation's own platform. Applied
to several conversations from the selection bar, the same labels were only
saved: `threads/bulk/route.ts` never called the stop, so the people stayed in
every other campaign.

The bulk route now runs the same stop for every selected conversation once
the labels are saved, after the response, one conversation at a time (each is
several provider calls; a selection can hold 500). One person's failure does
not stop the rest. Log lines `[dnc] bulk stop: N conversation(s)…` and
`…finished N` bracket the run; a start with no finish means a deploy cut it
short, and the rest need the label applied again. Removing a stop label stops
no one, as before. The standalone Master Inbox's bulk route still has the gap
and was left alone by the user's decision: the team no longer uses that app.

Exposure found on 13 Nov, read-only: since 8 Oct no stop label had been bulk
applied (12 applied by staff, all one at a time, all 12 people on both
blocklists today). 46 people were bulk labelled Unsubscribe between 26 Aug and
21 Sep, before any label stopped anyone; they belong to the one-time DNC
clean-up still awaiting approval, and none has replied from another campaign
since. In a single conversation, clicking the label it already carries
REMOVES it, so "apply it again" is not a way to re-run the stop there; the
selection bar now is (it re-saves and stops).

Proof: `threads/bulk/route.test.ts` (8 tests: the stop after the answer, one
at a time; Hostile's do-not-contact first; every stop label; no stop for other
labels, removal or a failed save; one failure never ends the run), 7/7
deliberate breaks caught, 3,473 tests. `scripts/apply-port-fixes.mjs` FIX 5
warns if a re-sync from the standalone app loses it.

---

## 0.03 Stripe: a new client's customer found, and new payments in the bell, 6 November

Eddy: how can we easily identify customers' IDs, new customers and subscriptions, and auto-assign a payment to a client?
The user: **a payment never creates a client** (clients are only made with Onboard client); after onboarding the OS finds
the client's Stripe customer "using email or anything"; check Stripe **every 5 minutes**; and, after three independent
reviews kept finding money paths an automatic match leaked into, **what is found by email counts only after one click
to confirm it**. Stripe's payment links are unchanged (not approved).

**Who owns what is exactly as before** (billing-model.ts: links, the record, owned subscriptions, the automatic name
match). Measured on the real data on 6 Nov: every one of 59 clients' billing, the subscriptions list, months paid, the
totals and the not-tied list are identical to the code on main. So a pause, churn, delete, Cancel, Go live, a portal
block and the client portal's Billing link act on nothing that wasn't already the client's.

**Found by email** (`emailSuggestions`): a customer nobody has whose email is on exactly one client, from its record (three
contacts, extra contacts, point of contact) or its portals' sign-in lists (`billing-emails.ts`; a portal is the client's
by `ownerOf`, and an address on a portal that can't be placed matches no one). Never an address on two clients, never a
non-client (BrokerStaffer, Demo Portal), never our own domains (`OWN_EMAIL_DOMAINS`), never a client someone said Not
theirs for. None at all while the sign-in lists (every page) or the links can't be read. On the client's Billing tab:
"Found in Stripe by email · not counted yet" with the customer's name, email, ID (one press copies it), what it paid and
its subscriptions, and, for admins, **Yes, it's theirs** (a link: from then it is the client's like any link) and **Not
theirs** (an exclusion: never suggested again). "Yes, it's theirs" is refused (409) if the customer changed since the
page was opened (linked elsewhere or ruled out). **Not this client** on a linked customer now leaves an exclusion too
(before it only unlinked, and a name match or this list could bring it straight back); on the record's own customer it
is refused, with a word to change the record's Stripe fields instead. Others see
"An admin can confirm it." The totals at the top of the tab are read again after any of these. On 6 Nov it finds three:
Hetherington (Lorene, $500), Premier Home Team ($0 subscription) and Wagner ($1). Go live finds Lorene's card once she is
confirmed (or pasted, as today).

**The company email domain is only a hint** (compass.com, kw.com are shared by agents who aren't the client): in
Performance → not tied to a client, "Found by email: X, confirm →" or "Likely: X →", and in the bell. On 6 Nov "Likely"
names Cain Realty Group for Ricky Cain ($401) and FAST Real Estate for Moli Jordan ($1).

**The bell** (`stripe-payment-alerts.ts` rules, `stripe-payment-watch.ts` every 5 minutes on Railway and a minute after an
onboarding with Stripe and the sign-in lists read again; a payment for a customer the copy of Stripe hasn't seen reads it
again, once per id; `OS_PAYMENT_WATCH_ENABLED=0` switches it off). Read-only on Stripe, writes only os_notifications,
each said once (ref), nothing said while the links or sign-in lists can't be read:

- `stripe_payment_unmatched`: a Checkout paid in the last two days no client has and no email finds. Who, what, answers,
  the ids, and how to tie it: paste the sub_ into Onboard client's Stripe subscription box, or link it on the client's
  Billing tab.
- `stripe_found`: found by email for a client: confirm it. Each once, the first pass after deploy says the three above.
- `stripe_counted`: a customer counted by an automatic name match, while the customer or the client is new (30 days).
- `stripe_new_subscription`: a subscription started in the last two days and counted for a client, unless an alert
  already in the bell named it.
- `stripe_no_customer`: a client onboarded in the last week (after 15 minutes, and only on a Stripe read made after
  that) that nothing counts or finds, while payments no client has are waiting: up to three, the likely one first.

Eddy and admins see them; Amy sees them by name (`billing-access.ts`). An alert about a client has **Open Billing →**
(`/roster?client=…&tab=billing`, the tab parameter is read once and removed). The Billing tab lists each counted customer
with its email, its ID and how it counts in words.

---

## 0.02 Don't bill a lead, and holding replies over the cap, 6 November

Homebase was sent one interested reply past its cap of 2 (Daniel Passalacqua: the AI labelled it OOO, a person changed it
to Interested on 5 Nov, and the automatic hand-off emailed it to Ron and Joe). Amy: Homebase must not be charged for it.

**Holding replies over the cap is on** (`OS_LEAD_CAPS_HOLD=1`, the user's word, 6 Nov). A pay-per-lead client at its cap
no longer gets a new interested reply: it goes to Keep Warm, isn't sent and isn't charged, the bell says so, and it waits
for a person to press Send to client (billed from that moment). Before this, the cap only paused campaigns.

**Don't bill.** On the client record's Billing tab, "Leads this period" lists the running period's leads and the last
ended period's while it isn't charged. "Don't bill" keeps one lead off the bill for good, with a reason; "Bill it" puts
it back while the period isn't charged. Only the people named in `billing-access.ts`, and only in the OS: the client
portal has no such button and can't reach the route (`waivers-portal.test.ts` pins both). Needs migration
**0050_usage_billing_waivers.sql**. A waived lead is out of the preview, every charge, the automatic charge and the lead
cap (`model.ts dedupeLeads`, the one place every count goes through). It fails closed: a waiver list that can't be read
stops the charge. A waiver made at the moment a charge claims its period: the charge lets go and nothing is charged.

## 0.01a Inboxes onto campaigns, 6 November

Gabriel: add inboxes to all campaigns at once, or to a selection. The user: beside Remove from campaigns on the Inboxes
page, then tick or untick campaigns there. Tick inboxes (or a tag and Select all), press **Add to campaigns**, pick
campaigns (search, All / Active / Paused / Draft, Select all shown), Add. One request a campaign
(`campaigns/inboxes/add/run`, Campaign Management switch), counted by the campaign's own count before and after, in the
audit log as `attach-inboxes` from the inboxes page. Rules in `lib/tools/analytics/campaigns/inbox-add.ts`, measured
6 Nov on two draft test campaigns (deleted) and read from the 220 attaches in the audit log:

- **Any open campaign, nothing paused.** 25 logged attaches were made while the campaign was sending; none was ever
  refused for its status. An active campaign starts sending from the new inboxes straight away.
- **At once**, paused or not (a removal from a paused campaign lands 2 to 3 seconds later).
- **Some already on it:** the rest go on. **All already on it:** refused, "These emails already exist", = nothing to do.
- **One unknown id refuses the whole call** (422): dropped and sent again.
- Only **Connected** EmailBison inboxes are sent (as the Campaigns page's Assign); the dialog says how many are left out.

## 0.01 Inboxes off campaigns, and Active inboxes, 5 November

Two client requests.

**Remove from campaigns** (Inboxes page). Tick inboxes, or use the Tags filter and Select all, then press Remove from
campaigns. It reads which campaigns hold them, shows what would happen to each, and changes nothing until confirmed.
Needs the Campaign Management switch as well as Inboxes (`campaigns/inboxes/removal/*`, family `campaigns`). The rules
are in `lib/tools/analytics/campaigns/inbox-removal.ts`, and they come from what EmailBison does:

- **Only draft or paused campaigns can lose inboxes.** "The campaign must be in a draft or paused state to remove sender
  emails". Active ones are behind a tick, off by default: pause, remove, start again. Only what the run paused is started.
- **Never empty.** EmailBison archives a paused campaign with no inboxes, and later deletes it. A campaign these inboxes
  would empty is left alone, and said so, and it is checked again against a fresh count at the moment of the change.
- **A paused campaign's removal lands 2 to 3 seconds later** ("sent for deletion. This may take a moment"), the same for
  1 or 250 inboxes; a draft's is at once. Each call is waited for by the campaign's own count before the next, and before
  an active campaign is started again.
- **A list is 15 rows a read** and `per_page` is ignored: 1,630 inboxes is 109 reads, and all 66 open campaigns about
  4,700. Up to 30 inboxes are asked about one by one instead (about 20 reads each); more, and the campaigns are read.
- Each campaign is its own request, one after another, so a run can stop between two and has changed only what it
  reported. `campaign_audit_log` holds the inbox ids, so they could be put back.

**Active inboxes** (Campaigns page). Beside All connected inboxes: Connected inboxes on at least one active campaign, each
once, with their daily limits added up. Read from EmailBison and kept an hour in the process
(`lib/tools/analytics/campaign-inboxes-load.ts`), about 1,085 GETs a read; nothing in the database records which inboxes
a campaign holds. A campaign paused since just stops counting, with no new read. Instantly isn't in it.

## 0.1 BrokerStaffer OS for Claude, 15 October

**What was asked.** "An API for BrokerStaffer OS so the client can access
everything via Claude … it should have knowledge of each and everything."
Built as an MCP connector: `https://os.brokerstaffer.com/api/mcp`. Commit
`5c33da2`, deployed to Railway `os`. No migration, no new setting.

**Connecting (each admin, once).** In Claude: Settings → Connectors → Add
custom connector → name "BrokerStaffer OS", URL
`https://os.brokerstaffer.com/api/mcp` → Connect. Claude opens the OS login
(the normal one), then "Connect Claude" → **Allow**. Custom connectors need a
paid Claude plan; on Team/Enterprise an owner adds it for the organisation and
each person then connects with their own OS login. It then works in claude.ai,
Claude Desktop and the mobile apps.

**What Claude gets.** Every Assistant tool (44) plus `os_guide` — the
Assistant's briefing (products, vocabulary, which tool answers what, every
release note), sent both as the server's instructions and as that tool.
One set of tools: a tool added to the Assistant (`TOOL_SCHEMA` + `HANDLERS`
in `lib/tools/assistant/engine.ts`) is in Claude on the next deploy.

**Rules.**

| Rule | Where |
|---|---|
| Read-only — every tool runs through the Assistant's write-refusing guard and is marked `readOnlyHint` | `lib/mcp/tools.ts`, `tools/assistant/read-only.ts` |
| Admins only (the Assistant's rule), re-checked on EVERY request: deactivated, admin removed, password changed (`token_version`) or "log everyone out" (`SSO_SESSIONS_NOT_BEFORE`) → refused at once | `lib/mcp/access.ts`, `oauth.ts authenticate` |
| Sign-in = the OS login + an Allow page; Claude never sees a password | `app/oauth/authorize/page.tsx`, `app/api/oauth/authorize/route.ts` |
| OAuth 2.1: discovery (RFC 9728/8414), dynamic registration only for Claude's callbacks and loopback, code + PKCE S256 only, refresh tokens | `lib/mcp/oauth.ts` |
| Tokens stateless, signed with per-kind keys derived from `AUTH_SECRET`: a connector token never opens the OS as a cookie, nor the cookie the connector. Access 1 h, refresh 30 days, code 5 min | `lib/mcp/tokens.ts` |
| Open at the proxy: only `/api/mcp`, `/api/oauth/token`, `/api/oauth/register`, `/.well-known/*`. The Allow page and its POST need the OS session; Allow from another site's Origin is refused | `src/proxy.ts` |

**Reading it in production.** Railway logs of `os`: `[mcp] <email> <tool> ok|failed <ms>`
for every tool call, `[mcp-auth] <email> connected <client>` for every Allow,
`[mcp-auth] token … refused: <why>`. To cut everyone off at once: set
`SSO_SESSIONS_NOT_BEFORE` (it logs everyone out of the OS too).

**Verified.** 22 unit tests (21/21 deliberate breakages of the security rules
caught); 1,980 tests in all; production build; on a local build against live
data, the whole sign-in and use as Claude performs it (26/26: discovery,
registration, login redirect, Allow, PKCE exchange, 45 tools, four real tool
calls, refresh, every refusal); the Allow page in Chrome as an admin, a
non-admin and at phone width (6/6). Then the same 26 checks against
production after the deploy (deployment `1320cb61`): 26/26, `client_report`
3.6 s, `list_clients` 0.6 s. Not yet done by a real Claude account — the first
admin to connect is that test.

### 16 October: the agent database in Claude (and the in-OS Assistant)

"For mcp, we need to check the database project supabase as well (onboarding
and scraper project uses same supabase project) … example of question: How
many agents are there in, let's say, Dallas?" That Supabase is the one the OS
already calls Agent Search (`AGENT_SEARCH_SUPABASE_*`, same host as the
Database project's `NEXT_PUBLIC_SUPABASE_URL`); it was only missing tools.
Three new tools, one extended — 48 in the connector:

| Tool | Answers | Reads |
|---|---|---|
| `search_agents` | agents (or offices) in a city/county/state/zip, with MLS, brokerage, office, sales volume, transactions, has email, emailed or not, replied, one client's lists; optional top N (no contact details) and top brokerages | the Database app's own `fn_filter_search`, `fn_search_options`, `fn_facet_options` — STABLE, so the count is the one its Agent Search screen shows |
| `agent_places` | cities/counties/zips of a state, states, or brokerages nationally, ranked | `location_options` (the place index its Location filter lists; refresh time returned) |
| `onboarding_records` | the onboarding app's own status, stage, copy status, sender, intro log per client | `orch_*`; its Stripe and campaign fields are left out (all "unpaid"/empty on 16 Oct — not true) |
| `find_agent` (extended) | now also the campaigns an agent is a lead in, replied/bounced | `v_agent_campaigns` |

A place matches an agent's office, home OR most-transacted location (as the
Database screen defaults); the answer gives each separately too. Without a
state, the largest place of that name is counted and the others listed —
Dallas = Dallas, TX 15,484 agents (11,667 by office), Dallas, GA 972. Live
figures on 16 Oct: whole database 1,188,261; Dallas County, TX 22,568; Texas
138,863; NTREIS 57,084. Parsing and the filter are pure and tested
(`assistant/agent-query.ts`); the tools are `assistant/tools-phase10.ts`.

The read-only guard now also refuses the agent database's writers
(`fn_update_*`, `fn_set_*`, `fn_rebuild_*`, `fn_rollup_*`) and its `_timeit`/`_t2`
helpers, which run whatever SQL they are given.

### Also 15 October: account managers get Client Portals

Asked by the user. The **Account manager** role on Team access now brings
Client Portals with it, the way it already opens the Clients page — a rule
(`src/lib/identity/role-grants.ts`, applied in `identity/store.ts
findByEmail`), so the session token carries it and the proxy, menu and APIs
follow unchanged. Team access shows that switch On and locked ("Comes with the
Account manager role"); inviting an account manager no longer requires another
tool. Taking the role away removes it unless Client Portals is also switched on
for them. Deleting a portal stays admins only. Commit `d0a3546`, deployed;
verified on production through each account manager's real session refresh
(Amy, Gabriel, and Eddy as admin: Client Portals granted, `/portals` 200), and
in Chrome on a local build (10/10).

### Also 15 October: one correct introductions count (and migration 0078)

Asked by the user: 54 Realty showed 34 introductions in the OS and 50 in its
portal. Both were wrong in a different way — the true figure is 53:
- the OS counted only conversations labelled Introduction, so it missed the
  portal's introductions that have no Master Inbox conversation (history
  loaded when the portals opened — 19 of 54 Realty's, 413 overall);
- 123 labelled introductions (27 portals, May–Sept 2026) never reached the
  portal: the label trigger skips a conversation with no client and nothing
  revisited it when the client was set.

Fixed: `src/lib/tools/master-inbox/portals/intro-counts.ts` (and the same file
in the standalone app) counts our portal entries (not the client's own "Client
Entry" candidates) plus labelled conversations with no entry; the client
record says "N not in the portal". Every introductions figure in both apps uses
it. **Migration 0078** (standalone repo) creates the portal entry when a
labelled conversation gets its client later — for introductions from 15 Oct
on. **No backfill** (user decision): the 123 old ones stay out of the portals
and are shown as "not in the portal". Known gap: an entry created late this way
sends no SMS / Bison / Follow Up Boss notification. OS `0df2a54`, standalone
`3fb860e`, both deployed; 0078 is run by hand in the Master Inbox database.

### Also 15 October: every page and product has its own switch on Team access

Eddy: "All products should be on settings and I can choose who sees what."
Team access now has ten switches, grouped as the menu is — Workspace:
**Clients, Commissions, Performance**; Products: Master Inbox, Client Portals,
Client Health, **Campaign Analytics, Campaign Management, Inboxes**, Agent
Search. Before, Clients and Commissions followed the Account manager /
Salesperson roles, Performance was admins-only, and one switch opened all of
Campaign Analytics, Campaign Management and Inboxes. Roles no longer open
pages (Commissions still shows a non-admin only their own payouts). Team
access itself, the Assistant, Consistency, Reply agent and the Claude
connector stay admins-only. The 14 Oct "account managers get Client Portals"
rule is gone; Client Portals is an ordinary switch.

- New tool ids appended to `ALL_TOOLS` (`roster`, `commissions`,
  `performance`, `campaigns`, `inboxes`); every URL is unchanged.
- The three analytics sections are still one tool: the proxy picks the switch
  by section (`tool-paths.ts grantsForRequest`, any-of). Inboxes' data needs
  Inboxes; reading campaign data needs Campaign Analytics or Campaign
  Management; **changing a campaign needs Campaign Management**; Campaign
  Analytics' own settings need Campaign Analytics. A test fails when a new
  write route is added without a decided switch.
- Clients, Commissions and Performance are decided by `nav.ts canSeePage`
  (page and page guards). Clients' billing pause/resume and inbox rows follow
  the Clients switch.
- `switch-transition.ts`: sessions signed before the deploy were read as they
  were meant until they renewed, so nobody at work was sent Home by it. Its
  cut-off was moved to 16:00 UTC (`7b62fa5`) so Eddy's own changes applied at
  once; it is inert now and can be deleted in a later clean-up.
- Data: to keep what they had, Amy and Gabriel had Clients, Commissions,
  Client Portals, Campaign Management and Inboxes switched on at the deploy.
  Eddy did not want that and set them himself at 16:21 UTC (Commissions off
  for both, Inboxes off for Amy). **Rule from this: never switch new access on
  for anyone by default — leave it off and let Eddy decide.** (The Commissions
  page only ever showed a non-admin their own earnings.)

Commit `d50aa4f`, deployed. Verified: 2,025 tests, 18/18 mutations caught,
38/38 in Chrome on a local build (three widths, seven access profiles, a
pre-deploy session), 41/41 on production.

### 16 October: the client's portal redesign, as an Owner-only preview

The client sent a redesign of the client portal ("BrokerStaffer CRM": 56
mockup screens, README, tokens). The user: "we do not change our current
client portals. first we need to see and experience this for few clients",
then: "make sure clients cannot see this and client portals do not get
broken … not all team should see this … do not add this to product switch …
only we should be able to see this".

**`/crm-preview`** draws the design on any client's real data — pick a client,
then every page of the design's sidebar: Pipeline (board and list, stage and
tag chips, the five time ranges, search, the agent panel, the read-only
conversation, notes, Manage stages opened read-only), Reports (All market and
Interested only), Campaigns (a coming-soon page in the design too), Market,
Prospects, My Agents, DNC List, Team, Integrations and Help — and since the
evening of 16 Oct every one of the handoff's 55 screens: its pop-ups (Add
agent, Upload CSV, Edit lead with Add field, My Agents / Team / DNC add and
import), ticked-row states (the bulk bars, Move to, Assign to, Select all),
Market's row menu, selection bar and no-results state, Prospects' empty state,
the support chat, and the six-step Setup wizard (top bar › Setup wizard;
`view=setup&step=1…6`, on the client's real team, lists, market and
prospects). Fields take typing and menus open; every Add, Save, Import, Move,
Delete and Send is inert. Only Billing (a link to Stripe) is not drawn.

**21 October — the Demo Portal works; everyone else stays read-only.** The
user: make it "fully working (real saves …) for the Demo Portal ONLY". On the
Demo Portal (`lib/crm-preview/demo.ts`, fixed by id on the server) the
pipeline's add, edit, stage pill, Move to, Add tag, Assign to, notes, copy,
export and delete save, and so do My Agents, DNC and Team add / edit / delete
/ export and Team's Active switch — through one route,
`POST /api/crm-preview/demo`, which refuses any other portal. It writes the
same rows as the live portal but sets off NOTHING the live portal does around
a save (a survey found those reach real clients: a DNC company goes on the
EmailBison/Instantly blocklists every campaign shares and is never removed, a
DNC agent is unsubscribed across every client's campaigns, My Agents emails
are blocked workspace-wide, Slack posts, and Introductions text Eddy, Ryan and
Amy) — `demo.test.ts` pins the imports; new team members are saved with texts
off. Still drawn only on the Demo: Integrations, and the Setup wizard's
"Who we email" and "Your offer" steps (below).
Market and Reports show the design's sample market (C21 Results' MLSs, FMLS +
GAMLS — the user, 21 Oct); Prospects stay unavailable (a real client's own
lists). Tested in a real Chrome against a local server (42/42; every test row
removed).

**23 October — everything on the Demo works, tested with a real mouse.** The
client, using the Demo: "unable to move records", "unable to reorder the
stages", Market's Move to "not built yet on demo portal", and an empty
Prospects. Found and fixed:
- **Moving cards on the board**: the design has no drag on the board (moves
  were only List → tick → Move to). Cards now drag between columns
  (`board-drag.tsx`, pointer events: the name follows the pointer, the column
  lights up, the card shows in its new column at once and a failed save puts
  it back; a click still opens the agent; the board scrolls near its edges).
- **Reordering stages**: the browser's own drag and drop never started on the
  handle in a real Chrome (an earlier test had fired drag events from script,
  so it passed). Now pointer events, followed on the window — pointer capture
  is lost when the row moves in the page, which stopped a drag after one row.
  Arrow keys still work.
- **Market Move to** (the bar, each row's List menu, "Select all that match"
  up to 1,000) → Prospects / My Agents / DNC List / Remove from all lists. An
  agent is on one list (DNC > My Agents > pipeline > Prospects), so a move
  takes it off the others. **No email from the agent database is copied onto
  a list** (My Agents and DNC show and export emails — the no-scraping rule):
  moved agents are saved by name, brokerage and phone ("From Market") and still
  placed by name.
- **Prospects on the Demo**: a real client's are its campaign leads in the
  agent database; the Demo has none, so it keeps its own list — **migration
  `0041_demo_prospects.sql`** (agent ids only). Its Prospects page filters and
  sorts those agents as Market does (`demo-market.ts`). Until 0041 is run, a
  move to Prospects says so and changes nothing.
- **Setup wizard**: step 2 — Office / Brokerage / City / Years filters work
  (Office uses the agent database's office names; `office` in the market
  query) and "Add N to My Agents" adds the ticked agents; step 3 — Brokerage
  filters the list (a DNC entry records no office or city: those two say so);
  step 4 — "Add N to prospects" and the row ticks work, leaving out My Agents,
  the DNC List (people and company domains) and the pipeline, as the step says.
  Moved rows change at once; the reload from the agent database then confirms.
- **Edit form**: Tags (the portal's tags, or none) and custom fields (changed,
  cleared, added → `custom_fields_overrides`, as the live portal keeps them)
  save. **DNC page**: companies can be ticked.
- **Off on purpose, each saying why** (`k.ts off`, never "Not built yet"):
  Market/Prospects Export (agent data can't be downloaded) and Import CSV (not
  set up), Follow Up Boss connect (the Demo never connects), Help articles and
  the tour (not written).

demo.ts stays the preview's only writer (access.test.ts) and never upserts;
demo-market.ts only reads (the agent database through `readOnly`). Real Chrome
with real mouse and keyboard input, 54/54 (`demo-full-tail.mjs`): board drags
(ghost, lit column, saved, kept after reload, a click still opens, its own
column saves nothing), stage reorder (two rows, saved, kept, columns follow,
arrow keys back), List Move to, Market bar / row menu / select-all / the
1,000 cap / a real client refused, the wizard's filters and adds, Edit tag and
field, DNC companies, and a sweep clicking every off control on every Demo
page (22 — each says why). The Demo's rows were snapshotted first and restored
exactly after each run.

**22 October — CSV imports and Manage stages work on the Demo.** Imports
(Pipeline, My Agents, DNC, Team): the browser reads the file with the live
portal's own parser and header matching (`portals/csv.ts`) and sends the rows
as one save; each row is checked again on the server with the live import
routes' rules (5 MB, 5,000 rows), and a row that can't be saved is skipped and
named in the toast ("row 5: "x" is not a valid email") instead of failing the
file. Duplicates are skipped as live (My Agents by email, DNC by email or
domain, Team by name + email — a shared inbox is allowed since MI 0076).
Nothing a live import sets off happens (blocklists, stop, Slack, Introduction
texts, Follow Up Boss). Manage stages: the live portal's own save (MI
`/api/portal/[token]/stages`, behind `manage_stages` — a flag only the Demo
has) with its rules — every pipeline stage stays exactly once (rename, move,
hide; never remove), Introduction and Hired always shown, a removed custom
stage or tag first sends its agents back to their pipeline stage (only
`custom_stage_key` is cleared, never `stage`, so no Introduction or Hired is
set off). Tags added here are custom stages keyed `custom_tag_…`
(`model.ts CUSTOM_TAG_PREFIX`); the old portal shows them as custom stages.
Built-in tags (the pipeline's three, the two no-show tags) rename only. Each
section (stages, tags) saves on its own; reorder by drag or the arrow keys.
Real Chrome: imports 24/24, Manage stages 31/31; the Demo's stage list was
snapshotted and put back exactly, every test row removed.

The Setup wizard on the Demo (22 Oct): its own lists save as the pages do —
the team (Add member, edit, remove, the Active switch), My
Agents and DNC (Add agent / Add company, Import CSV, tick and Remove
selected). Ticking agents from the MARKET is on the page only, never saved:
they are real agents (the Demo's sample market), and a DNC address would also
stop the reply agent answering that person for every client — the user, 22
Oct: "Show only, don't save". "Add to My Agents" there says so. "Who we email"
(prospects — the Demo has none) and "Your offer" stay as drawn: the offer
answers have nowhere to be kept yet, in the old portal or the OS (asked the
user, 22 Oct — open). Real Chrome 25/25; the Demo's lists back to their size. Also 21 Oct: the page no longer hands any
client's portal token to the browser (a token alone opens that live portal) —
the conversation panel reads `/api/crm-preview/conversation` by id.

**22 October — the portal's Billing page, and the client's offer saved.**
- *Billing* (Eddy, 21 Oct: "leads received in each billing cycle"; the user,
  22 Oct: count "the introductions that came from masterinbox (our side)", and
  a small Billing page rather than the Reports page). Eddy's design has
  Billing open Stripe directly; now the sidebar's Billing opens a page: our
  introductions in each billing period (every entry we put in the client's
  portals, never their own "Client Entry" candidates), newest first, 12 at
  most, with the current period on top. A period is what an invoice PAYS FOR
  — its line's service period (`billing-account.ts servicePeriod`), not the
  invoice's own period fields — so a client billed every 14 days sees 14-day
  periods; draft and void invoices are not periods. Counted across every
  portal of the client (one subscription covers them: Properties & Estates
  Boston + Florida). Same customer rule as the Billing link
  (`billing-pick.ts` — a shared card shows "handled by our team"). "Manage
  billing" on the page is the old link (the client's own Stripe page, real
  changes). `lib/crm-preview/billing-periods.ts` (+ test), `billing-page.ts`,
  `GET /api/crm-preview/billing-periods`. Checked on every portal with the
  live Stripe data; C21's current period (Oct 14–27: 9) matches a direct
  count. Locally the Stripe key comes from `~/.brokerstaffer/stripe.env`.
- *The offer* (the wizard's "Tell us your offer"; the user: "yes please save
  the data"): migration **0039** (`os_portal_offers`, one row per portal) —
  saved by "Finish setup" on the Demo Portal (the only portal that saves
  until launch), shown read-only in the OS on the portal's page (Client
  Portals → the portal → "Their offer"). Only the design's eight choices, a
  reason (≤ 1,000 characters) and an optional "never say".

**22 October — the bot check on client sign-in (Cloudflare Turnstile).** The
client created the Cloudflare account and sent the keys (22 Oct). The keys live
ONLY in `~/.brokerstaffer/turnstile.env` (and, at deploy, Railway `os`:
`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) — never in git, never in
`.env.local` (the client's widget is tied to their hostnames, so it would
fail on localhost). The check is ON only when both are set. Then "Send link
to log in" and the code form each carry a widget (`portal-signin/forms.tsx`
HumanCheck — usually passes by itself) and the routes verify its token with
Cloudflare before doing anything (`lib/portal-login/turnstile.ts`): no token,
a failed check, a token from the other form, or Cloudflare unreachable → the
same refusal for every address ("Please complete the security check, then
try again") — fail closed. The secret was checked valid against Cloudflare
(a dummy token is refused as `invalid-input-response`, not
`invalid-input-secret`). Tested locally with Cloudflare's published TEST keys
(1x… pass, 2x… fail): 8/8 + 7/7, and the full sign-in suite 18/18 with the
check off and on. **The client's widget must list `os.brokerstaffer.com`
(where the sign-in page is today) — and later the portal's own address —
under Hostname Management in Cloudflare**, or the live widget errors.

**Market, Prospects and Reports** (added later on 16 Oct) read the agent
database — the Database project's Supabase — through two Owner-only GET routes,
`/api/crm-preview/market` and `/api/crm-preview/report` (`lib/crm-preview/market.ts`):
- *Market* = every agent in an MLS on the client's record
  (`os_clients.mls_codes`; Areas are free text and not used). A code the agent
  database lacks is named, never guessed — 5 of our 35 codes (ECOAR, realMLS,
  CHMLS, REcolorado, SEFMLS; the database has ECAOR, CHSMLS, SEFMIAMI). 14
  clients have no MLS, so no market. C21: 115,720 agents.
- *Prospects* = the agents in the client's lists in the agent database — the
  Database app's own client filter (its campaign leads). C21: 12,100.
- The List column: DNC List, My Agents, In your pipeline, Prospects or Not on
  a list — matched by email, by full name only where the list entry has no email.
- Counts are the Database app's own (`fn_filter_search`, `fn_facet_options`,
  both STABLE), so they equal its Agent Search screen. Reports' brokerages are
  its exact brand counts (it lists the largest 50, so the card says "Top 8 of
  50+ brokerages"); office cities are its Location view by office, city level —
  every city's agents and how many cities (C21: ~1,450; the agents with no
  office city are "Unknown"). A report's counts run four at a time and are kept
  30 minutes. "Years licensed" is recorded for ~1 agent in 80 — its menu says so.

| Rule | Where |
|---|---|
| **Owners only** (`ADMIN_EMAILS`), **plus Eddy and (20 Oct) Amy by name** as its reviewers (16 Oct — Eddy asked to review before any launch; the user chose to open the preview to him, not to every admin; 20 Oct the user added amy@brokerstaffer.com: `PREVIEW_REVIEWERS`). Not other admins, not account managers. Anyone else gets Not found. Owners fail closed when `ADMIN_EMAILS` is unset | `lib/crm-preview/access.ts`, `app/crm-preview/page.tsx` |
| Not a product: no menu item, no Team access switch, no grant, nothing in the proxy | test `access.test.ts` |
| **Read-only**: reads what the portal reads (`portal-data.ts`); every add/edit/delete/save is drawn exactly as the design draws it (not greyed) and is inert — `RO` in `k.ts` marks it, the preview's frame catches the click and says "read-only" (what the design itself shows disabled, like the bulk bar, stays disabled); the browser's requests are GETs only (the conversation feed and the two data routes). A test fails on any write call in the preview's files | `access.test.ts`, `components/crm-preview/k.ts` |
| The live portal (portal.brokerstaffer.com, the standalone app) is untouched — no code, URL, stage or lead changed | — |
| The Follow Up Boss key never reaches the browser, only whether one is saved | `page.tsx` |
| The two data routes: Owners only, checked first, GET only, a bare 404 for anyone else; the agent database only through the read-only guard and only its two search functions | `api/crm-preview/*`, test `access.test.ts` |
| **19 Oct — Billing works** (the user chose "Full Stripe page now"): the sidebar's Billing opens the client's own Stripe customer portal in a new tab — invoices, update the card, cancel at the end of the paid period (REAL changes). Stripe settings created 19 Oct, labelled `metadata.os_purpose=crm-client-portal` (they are the account's default). Only on a real click (`fromOwnClick`), capped per person; never a card another client shares (Raintown + JPAR → "handled by our team") | `api/crm-preview/billing`, `lib/crm-preview/billing-pick.ts`, `billing-portal.ts` |
| **19 Oct — the chat works**: answers from ONE client's portal (Pipeline, My Agents, DNC, Team) plus market TOTALS only (counts by brokerage/city/bands, never an agent). Its tools take no client or id — the server loads the one portal and the tools read only that. OpenAI with the workspace key (same as the OS assistant), its own call and tools. Reads only; "Ask for a person" gives `SUPPORT_EMAIL` (nicole.c@ — confirm with the user). Capped per person a day | `api/crm-preview/chat`, `lib/crm-preview/chat.ts`, `chat-tools.ts`, test `chat-tools.test.ts` |
| The design's CSS is generated from the handoff with every class prefixed `crx-`, so it and the OS's `.app`/`.rail`/`.card` never meet. Re-run on a new handoff: `node scripts/crm-preview-css.mjs <folder>` | `app/crm-preview/crm-preview.css` (generated), `preview.css` (the preview's own) |

How the design is read on today's data (`lib/crm-preview/model.ts`): the
forward stages (the client's own names, Interview Scheduled only where the
client has it) are columns; **Nurture, Not a Fit and No Response are tags**,
as the design asks. Today they are stages, so such an agent has no forward
stage: as Eddy approved (16 Oct), the preview places them at the **furthest
forward stage on record** before the tag (`pipeline_outcome_events`), else the
first stage, with the tag under the name. A stage chip
counts everyone at the stage, a tag chip shows that tag's agents in their
columns. Nothing is moved — read, not written.

**Fidelity (audited 16 Oct, screen by screen against the handoff's 55
screenshots):** every fixed text of the design is on the preview and nothing
else is (copy compared both ways by script), every element's computed style
was compared with the handoff's in the same browser, the handoff's own pages
and the preview were compared pixel by pixel in the same browser (the
sidebar, headers, toolbars, Reports, My Agents, DNC and Team identical), and a
second reviewer compared the screenshots independently. The preview uses the
handoff's own font files (Inter Tight 400/500/600, `app/crm-preview/fonts`),
not Google's newer cut. `scripts/crm-preview-css.mjs` merges all 55 screens'
stylesheets: four families define a few names differently (`.dlg`, `.ov`,
`.drop`, `.bulk`, `.sec`…), so each family's are renamed (.adlg/.aov/.adrop/
.abulk for the list pages, .sbulk/.ssec/.snx/.sacts for Setup, .mmenu/.mlnk for
Market, .rlg for Reports) and its element rules are scoped with `:where()` so
they keep the handoff's specificity. The OS's global styles
(Tailwind's reset, workspace.css, ds.css) had leaked into the design — line
height, box sizing, form controls, table header and row borders, antialiased
text; `preview.css` puts the design back on the browser's defaults (icons
excepted — reverting an SVG's attributes erases it). Two quirks of the design's
own CSS are reproduced, as delivered: on its board screens the sidebar's
collapse button shares `.col` with a board column (the collapsed sidebar's big
gap), and on Reports its legend's `.lg` draws a faint line under the logo. The
preview adds nothing the design lacks except, to fit real data: the dark
preview bar on top (with, on Market and Reports, what "market" means for this
client); the board scrolls sideways to every column (the mockup clips at four)
and holds to the window's height; a picked chip is highlighted; long tables
(My Agents, DNC) page 50 at a time with the design's own list footer; DNC
companies are listed under the agents (the design only counts them); an email
is shown as text from its HTML part without the quoted history; the chat's
example conversation is marked "Example conversation" (the design: "Today"),
since no chat exists; the Setup welcome line shows the client's areas (the
design: "Done For You · Atlanta" — no plan is on record). Not drawn: Billing (a
link to Stripe). The audit drove a real Chrome, GETs only.

**Data protection (17 Oct).** The user: "no one should be able to extract
data from this new client portals" — the agent database behind Market,
Prospects and Reports is the sensitive part (C21's market alone is 115,720
agents). Nothing on a screen can be made uncopyable by hand; bulk extraction
is refused by the server and noticed (`lib/crm-preview/data-guard.ts`, tests
`data-guard.test.ts`):
- only the page's own fetch is served — a request without the browser's
  same-origin fetch headers (curl, a script, a scraping tool, even one holding
  a copied session cookie) gets 403; signed out gets 401 at the proxy;
- per person, for our own team: requests a minute (120/min). The staff
  cap of 60,000 agents a day was removed 3 Dec (the user: "remove the cap")
  after it stopped Gabriel mid-way through his clients. **Clients are never refused for how much they read**
  (21 Oct, the user: "we should not pause any funtionality in the client
  portal. just alert in OS should work") — see *Usage alerts* below;
- one search goes 1,000 agents deep at most (`MAX_ROWS`, 20 pages of 50) —
  past that, narrow the filters;
- a market agent's or a prospect's email never leaves the server; only
  agents already on the client's own lists (My Agents, DNC, its pipeline) carry
  one, and only in the Setup tables;
- every data response is `no-store` and `noindex`; every request is logged
  (`[crm-preview] data`), every refusal warned (`[crm-preview] refused`).

**Usage alerts (21 Oct; migration 0038, `lib/portal-usage/usage.ts`).** Every
served Market/Prospects page, report, chat message, Billing opening and
conversation is counted in `os_portal_usage` — per day, per person, per
portal — after the answer has gone (`after()`), so it never slows a page.
Nothing is refused, paused or slowed; the OS bell (admins) rings instead:
- **Heavy use today** (warning), once a day each, when a person or a whole
  portal passes the day's usual amount: agents viewed 2,000 / 5,000, reports
  20 / 50, chat messages 60 / 150, Billing openings 10 / 20, conversations
  500 / 1,500 (person / portal; `HEAVY_USE`);
- **Looks automated** (critical), once a day per person: 25 Market pages
  inside 5 minutes — faster than anyone reads.
Our own team is counted, never alerted on — so today, in the preview,
everything is counted and nothing rings; the client build passes
`role: "client"`. 0038 was run 22 Oct (verified: the table answers, the
function is listed). Should a count ever fail, it is skipped and logged
(`[portal-usage] record failed`); nothing else changes.

Must-haves before ANY client sees the new portal's Market / Prospects: every
person signs in (no data behind a shareable link, unlike today's portals —
built 21 Oct, `lib/portal-login`); usage counted with alerts to staff (built
21 Oct, above; **no automatic lock** — the user's decision); no export of the
market or prospects (exports only of the client's own lists); a bot challenge
on sign-in (Cloudflare Turnstile — BUILT 22 Oct, see below). Canary
agents: **no** (the user, 21 Oct). An anti-scraping clause in the client
terms: **not added** — it is not in Eddy's design (the user, 22 Oct: "if no
then do not add please").

Eddy's decisions (16 Oct, two rounds): stages → tags **yes**, and a tagged
agent stays at the furthest forward stage on record — **approved** (of 971
agents in the three today, 90 went past Introduction; the other 881 have only
Introduction on record, history being kept since 3 Aug). Pipeline entry: a
**per-client switch** — existing clients keep Introduction, new clients enter
at Interested, via **Postmark** (confirmed; until the portal side is built,
0036 keeps every client at Introduction — see the relay section below). Text
alerts: yes, where enabled.
Prospects: added to live campaigns automatically; DNC **and My Agents** removed
from campaigns — approved (My Agents never has been; a change to live
campaigns). Billing: clients can update, cancel and see paid invoices; a
client who cancels in the Stripe portal is marked **Churned**; and clients
should be able to **pause until a date** on the portal (new). **"Do not launch
this new CRM until we've reviewed it on Demo Portal or on a staging
environment."** None of this is built for real clients; the preview reads only.

### 16 October: a portal's URL can be changed from the OS — the old link keeps working

Amy could not change Jeff Cook's portal URL: the OS refused any change to
`clients.portal_token` (`assertPortalUrlStable`), because a portal's URL IS its
token and a new one killed every link the client already had. The user: "we
need a system to control things from here".

- **Master Inbox migration 0079** — `portal_token_aliases` (old token → portal)
  and a trigger on every change of `clients.portal_token`, from either app:
  keeps the old token, refuses a token that is another portal's old one,
  and a portal going back to its own old token makes it current again.
  Additive; tested on a local Postgres (10 cases) before it was handed over.
- **The portal app** (`beba2ed`): a token that finds no portal is looked up
  there and forwarded to the portal's current link (its front page — every
  link we send is the front page). Off / Unknown portals stay "not found" on
  old links too. Without the table: "not found", exactly as before.
- **The OS** (Client Portals → Portals → pencil): the change is allowed only
  when 0079 is in (otherwise a clear refusal, nothing written); the OS
  records the old token itself before changing, as well as the trigger;
  "Keep the old link working" is ticked by default and can be unticked on
  purpose (the old link then stops at once). Anyone with the Client Portals
  switch, as before. The inbox-row rename still never touches the URL.

Order used: portal app, then OS, then the migration — nothing could change a
URL before old links forward.

### 16–17 October: Interested replies → the brokerage, by Postmark — DEPLOYED 20 Oct, OFF, NOT LIVE

The approved client plan ("Interested replies, straight to the brokerage").
**State (21 Oct): deployed, not live — migrations 0035/0036 run 20 Oct,
`POSTMARK_SERVER_TOKEN` set on `os` (server 21106882, for test sends to
admin@outreachify.io), `OS_BROKERAGE_RELAY_LIVE_SEND` unset. Nothing has ever
gone to a brokerage.** Built 16 Oct; reviewed and hardened 17 Oct (below). Practice is
the default everywhere; a send needs every lock below opened by a person.

**20 Oct — test sends and the email's look.** The user: "do not make this
live… test properly with our own email address like admin@outreachify.io. no
testing with clients". Settings → Brokerage hand-off → *Send a sample to
admin@outreachify.io* (made-up words) and *Test copy* on a prepared hand-off:
to `TEST_RECIPIENTS` only (the transport refuses anything else), needs only
`POSTMARK_SERVER_TOKEN` — never the live switch — and changes no hand-off,
slot or cap (`relay/test-send.ts`). Postmark: domain leads.brokerstaffer.com
verified (DKIM + Return-Path), account approved on server **21106882** (its
token is the one on Railway `os`; an earlier token was for an unapproved
server). The first sample reached Gmail **spam** with SPF/DKIM/DMARC all PASS
("similar to messages identified as spam") — so on 20 Oct the email was made
a "notification" (its own subject, a line from BrokerStaffer on top, nothing
quoted). **21 Oct: undone.** That change was never agreed with the client.
Eddy: "Basically, agent's reply will be sent to the brokerage automatically
with same subject and reply with full conversation … is what we agreed on" —
"The whole point was to continue the conversation in the same thread. With
same subject." The email is again exactly plan §2: the conversation's own
subject (`Re: …`), the agent's words first, the earlier messages of that
conversation quoted underneath, nothing added on top. Two things kept from the
review: our quoted emails are attributed by NAME ("Nicole wrote:"), never by
the sending inbox's address — no outbound message stores a sender name, and
our campaign domains must stay out of the brokerage's copy — and they are
quoted from their HTML, which keeps the paragraphs the plain-text copy loses.
Inbox placement is to be tested on Gmail and Outlook (plan §5) before the
pilot; if a filter flags it, options go to Eddy before anything changes.

**Eddy's answers (17 Oct):** sending address "either way — just make sure it
doesn't land in spam" → `agents@leads.brokerstaffer.com` (a subdomain keeps
this mail's reputation apart from the everyday @brokerstaffer.com mail);
"automatic after, but let's pilot first" → **one click** during the pilot
(global default), automatic afterwards (global switch, or per brokerage);
recipients = "the brokerage's introduction contact for that market, same as
today" → the Introduce button's territory routing (`routeIntro`); the
one-address-per-brokerage option stays off.

When a conversation is labelled **Interested** or **Meetings Booked** (AI or a
person, either app), a minute sweep (`instrumentation.ts`, like the Slack alert)
decides, records and — only when live — sends the agent's own reply through
Postmark: From `"<Agent> via BrokerStaffer" <agents@leads.brokerstaffer.com>`,
Reply-To the address the agent wrote from, To the brokerage's people, subject
`Re: <conversation subject>`, the agent's words then this conversation's earlier
messages quoted (nothing on top, tracking off; In-Reply-To/References when the
provider stored the agent's Message-ID, so the brokerage's answer lands in the
agent's same conversation).

| Rule | How (`src/lib/tools/master-inbox/relay/`) |
|---|---|
| Brokerage from the CAMPAIGN, never the inbox | `resolve.ts`: team's answer (`os_relay_campaigns`) > campaign → portal (0025) > campaign name (derive.ts's own matcher). A tie between clients, or a conversation filed under another client, is HELD |
| Unknown campaign → short list | Held; Settings → Brokerage hand-off lists them by campaign; an admin assigns (or "not a brokerage campaign") and they are checked again. Never writes `os_campaign_portals` |
| Active only; never Demo Portal; billing block | `os_clients.status = 'active'`; `os_portal_blocks` mode `blocked` |
| No OOO / auto-reply / unsubscribe | Stop labels (Unsubscribe, Do Not Contact, OOO Sequence, Not Interested…), EmailBison's own `automated_reply` flag on the reply, subject/body patterns (curly apostrophes read as straight), `looksLikeUnsubscribe` plus a few relay-only "stop" phrases. The reply handed over is the agent's newest one a person wrote — an out-of-office after the real "yes" does not hide it |
| Brokerage's DNC | The WHOLE `client_dnc_entries` list of all its portals (every page; a short read or > 50,000 rows → held), matched the DNC tool's way: any entry's address; a COMPANY entry's domain (normalised like `normalizeDomain`, sub-domains count — an agent entry's domain is not a block); full name (`sameName`: accents, "Jr." ignored) on any person's entry, with an address or without (21 Oct). Also skipped: on its My Agents list (by address or full name), one of its own team (by address), already introduced (Introduction label or in its pipeline) |
| No old conversations | The agent's reply must be ≤ 14 days older than the label (`isStaleReply`) — an AI re-label or a tidy-up of old threads is not handed off |
| Once per conversation; once per agent per brokerage; once per send | Unique `dedupe_key`; primary key of `os_brokerage_relay_agents` (practice and live kept apart); the move to `sending` is a compare-and-set on (status, attempts), so a double press, two tabs, two replicas or a press racing the sweep send once |
| A press does what it said | "Send to brokerage (practice)" never sends for real: if the locks opened since it was prepared, it is prepared again and needs a new press. "Check again" (held) never sends in one-click mode. "Try again" only after a definite refusal (4xx) |
| Recipients | `routeIntro` — the Introduce button's territory routing — or one address per brokerage (off) |
| Hourly cap per brokerage | Default 5 (global, per-brokerage override); over it → held, goes next hour |
| Recorded on the conversation | One line under the toolbar: "Sent to Angela at 10:42 AM" (with the date when not today; Eastern, like the rest of the OS), "Practice — would have gone to…", "Held — …", a send with no answer after 10 min says so |
| Bounces | GET /bounces (every page) every 10 min while something was sent that week → hand-off marked, OS bell (`os_notifications`, kind `relay_bounce`); an out-of-office / delay is not a bounce; a spam complaint is titled as one |

**Locks — a send needs ALL of them:** `OS_BROKERAGE_RELAY_LIVE_SEND=1` and
`POSTMARK_SERVER_TOKEN` on Railway `os` (the token is set for test sends; the
live switch is unset); Settings switch on and
practice mode off (`os_relay_settings`, default off / practice); the
brokerage's own switch (`os_clients.relay_settings.enabled`, default off); in
one-click mode (default) a person pressing **Send to brokerage**. The transport
re-checks the env lock before it builds a request. `OS_BROKERAGE_RELAY=0` stops
the sweep. Optional: `OS_BROKERAGE_RELAY_FROM` (must be @leads.brokerstaffer.com),
`POSTMARK_MESSAGE_STREAM` (default `outbound`).

**Plan §7 open questions, built as settings with the cautious default:** one
click (Eddy: pilot first); intro contacts by territory (Eddy: as today);
later replies not relayed; a hand-off is not an introduction (recorded only);
no pilot brokerage chosen yet.

**Who may press Send to brokerage (review decision, 17 Oct):** anyone with
the **Master Inbox** switch — the proxy's grant for every
`/api/tools/master-inbox/*` request, the same switch that sends a reply or
presses Introduce on that conversation (which already emails the same
brokerage people). A signed-in address is required and recorded. No new
grant, nobody switched on. The switches, brokerages' settings and campaign
answers are admins only. Pinned by `relay-access.test.ts`. If Eddy wants the
pilot's presses limited to admins, it is a one-line `requireAdminSession` in
`threads/[threadId]/relay/route.ts` POST.

**Pipeline entry (review decision, 17 Oct):** `os_clients.pipeline_entry`
(0036) is `introduction` for EVERY row, existing and new — the draft's default
flip to `interested` for new clients was removed, because the portal side
("enter at Interested") is not built and new clients would silently differ.
An admin can set a client to `interested` in Settings; the only effect is
`pipeline_action` recorded on each hand-off. Ship the default flip with the
portal side (the statement is in 0036's comment). Nothing in the relay writes
a Master Inbox table, a portal, Follow Up Boss, EmailBison or Instantly — only
`os_*` (the four relay tables, `os_notifications`, and `os_clients`'
`relay_settings`/`pipeline_entry` from Settings).

**Review, 17 Oct — what was found and fixed** (each with a test; 18/18
reverted fixes caught by a failing test): a double press / two tabs / two replicas / a press racing
the sweep could send twice (send lock); a practice button could send for real
after the locks opened, and Check again could send in one-click mode; DNC
missed "Jr."/accented names (raw last-word query, 200-row cap), un-normalised
company domains, and read an agent row's domain as a company block; old
threads relabelled would be handed off (stale-reply rule); EmailBison's
`automated_reply` flag was ignored; the Message-ID search could pick our own
scheduled email's id; a short reply kept a quote header with our cold-email
sender address; a Postmark 5xx / unreadable 2xx counted as "refused" (freed
the slot → possible duplicate on Try again); out-of-office "bounces" marked
hand-offs bounced; capped pages everywhere (labels 200, re-checks 25 with
starvation, later replies 100, campaign answers 100, bounces 100, held list
500, and the campaign → portal routes behind every decision); `From` accepted
`x@y.com@leads…`; the broadcast stream could be configured; the conversation
line had no date; a failed read of a later reply's hand-off skipped it for
good. Load: a quiet minute is now reads only (it used to upsert every label in
the 30-minute window).

**Migrations (Master Inbox database), in order:** `0035_brokerage_relay.sql`,
`0036_client_pipeline_entry.sql` — both run 20 Oct. Both purely additive
(pinned by `relay/migrations.test.ts`). Tests: `relay/*.test.ts`, every write
asserted to be `os_*` and no request to any other host.

**Review, 21 Oct — found and fixed** (each with a test that fails on the old
code): a sweep's stale copy could turn a SENT hand-off back into ready/held, so
it went twice (every decision is now a compare-and-set on the row it read, and
re-reads the record first); the switches were read once per sweep, not right
before the send; "Check again" held by the cap was later sent as if Send had
been pressed; later replies still went after their switch was turned off; a
reply that was only a quote forwarded our outreach; one failing sweep step
stopped the rest, bounce alerts included; Postmark's 406 (inactive address)
with several recipients counted as "nobody got it" (now unconfirmed — no
retry, check Postmark first); the test send's Reply-To check read only the last
`<…>` and From was not rebuilt from the checked address; a failed read of
billing blocks, campaign answers, campaign routes or client columns read as an
empty list (now stops the sweep; every migration they need is run); a team
answer could never clear a campaign conflict; curly apostrophes hid
out-of-office and opt-out phrases; names (mailbox guesses like "Info" or
"Jsmith1985", hidden right-to-left characters); a stale Settings tab
could silently undo the kill switch or practice mode (saves now send only
what changed, with the version seen; 409 if it moved).

**Open follow-ups (not built):** an admin "not sent — release" action for an
unconfirmed or stuck send (today: check Postmark's activity by `relay_id`,
then introduce by hand); with two replicas the hourly cap is count-then-write
and can be exceeded by one; "once per agent" is keyed on the lead's email, so
one person with two lead records could be handed over twice; Instantly's own
auto-reply flag is not read (text patterns only).

**The email, for deliverability ("make sure it doesn't land in spam"):**
text part + a plain HTML part with the same words (agent's text escaped, no
images, no added links, no tracking pixel — `TrackOpens: false`, `TrackLinks:
None`, also off on the Postmark server itself); From `"<Agent> via
BrokerStaffer" <agents@leads.brokerstaffer.com>`; Reply-To the agent; Subject
`Re: <conversation subject>` (as agreed — the 20 Oct notification subject was
undone on 21 Oct); In-Reply-To/References only with the agent's
real Message-ID (EmailBison `raw_message_id`, Instantly email `message_id`),
otherwise left out; Postmark's transactional `outbound` stream (broadcast is
refused). Known, accepted signal: Reply-To is often a free-mail address
(gmail) while From is ours — some filters score that a little; good
authentication outweighs it, and it is how the plan's Reply works.

**DNS, as read on 17 Oct (read-only `dig`):** brokerstaffer.com is on
name.com; MX Google Workspace; **DMARC exists: `v=DMARC1; p=quarantine;
rua=mailto:eddy@brokerstaffer.com`** — no `sp=`, so leads.brokerstaffer.com
inherits quarantine: mail from it MUST pass DKIM or SPF aligned, or it goes to
spam/quarantine. Google DKIM (`google._domainkey`) is set. **brokerstaffer.com
publishes TWO SPF records** (`v=spf1 include:_spf.google.com ~all` and `v=spf1
+mx +a +ip4:169.44.182.40 ~all`) — that is an SPF PermError for the everyday
mail; it is saved today by Google's DKIM. Not the relay's problem (its SPF is
on the Return-Path subdomain), but worth merging into one record.
leads.brokerstaffer.com has no records of its own (it answers only through the
`*.brokerstaffer.com` wildcard A record). Postmark server (`GET /server`,
read-only): "My First Server", delivery type Live, open/link tracking off, no
webhooks.

**DNS checklist (in order):** 1) Postmark → Sender Signatures → Domains → add
the DOMAIN `leads.brokerstaffer.com`. 2) Postmark shows two records; add both
at name.com (DNS for brokerstaffer.com — name.com's Host field is relative,
so drop the trailing `.brokerstaffer.com`): a **TXT** whose host is the one
Postmark shows, ending in `._domainkey.leads`, with the DKIM value it shows
(`k=rsa; p=…`); and a **CNAME** host `pm-bounces.leads` → `pm.mtasv.net`
(the Return-Path: Postmark's SPF `include:spf.mtasv.net` then covers the
subdomain, aligned with From). 3) Postmark → Verify both (DNS can
take minutes to hours). 4) Postmark → "Request approval" to leave test mode.
No DMARC change is needed (quarantine is inherited); do not add an SPF TXT on
`leads` for this; nothing on brokerstaffer.com itself changes.

**Before the practice week:** 0035 and 0036 are run (20 Oct); deploy the OS (`railway up --service os`, from a clean tree); in
Inbox → Settings → Brokerage hand-off switch **Hand-off on**, leave
**Practice mode** on, mode **one click** (or automatic, to have every
Interested reply practised without a press — still nothing is sent). No env
var is needed for practice. Review the log against what the team did by hand.

**Practice ON since 22 Oct 18:10 UTC.** Reviewing it (23 Oct, the user: "we
need full transparency so that we can check each and everything in practice
mode"): each line under *Recent hand-offs* shows **To** and **Subject**, and
**View email** opens the stored email exactly as Postmark would be given it —
From, To, Cc/Bcc (none), Reply-To (the agent), Subject, the message as the
brokerage's mail program shows it (sandboxed frame: no scripts, nothing
loaded from outside), the plain-text version, and the In-Reply-To/References
headers with Postmark's settings (stream, open and link tracking off, tag).
Read from the record, never rebuilt (`relayEmailView` in `relay.ts`,
`GET /api/tools/master-inbox/relay/email`, admins only, reads only). Audit
the same day: `OS_BROKERAGE_RELAY_LIVE_SEND` not set on Railway, no brokerage
switched on, all 4 records practice with no Postmark id, and Postmark's own
outbound log = 7 messages ever, every one to admin@outreachify.io (tests).

**The test address can be set on the page** (23 Oct, the user: "can we change
this email address for testing? … give me an option to set email address
here"): *Test with our own address → Send tests to*, up to three addresses.
Allowed: an @outreachify.io or @brokerstaffer.com address (exact domain) or
someone active on Team access — never an address on any brokerage's contact
list. Checked when saved and again at every send (someone who left Team access
is skipped); one TEST email per address, each to that address alone, Reply-To
that address. Stored in `os_relay_settings.test_recipients` — **migration
0040_relay_test_recipients.sql** (one empty column); until it is run, and while
nothing is saved, tests go to admin@outreachify.io as before. Saving it never
touches the switches or their version. **Portal sign-in emails are not
affected** — they keep the fixed `TEST_RECIPIENTS` (`isTestRecipient`).

Why so few lines (23 Oct): only replies labelled Interested AFTER the hand-off
was switched on are looked at (no backfill). Since 22 Oct 18:10 UTC there were
exactly 5; the team introduced 4 of them by hand afterwards (their label is
now Introduction). The week before had 6 Interested labels in all.
**Before a real send (pilot):** DNS verified + Postmark approved; on Railway
`os` set `POSTMARK_SERVER_TOKEN` and `OS_BROKERAGE_RELAY_LIVE_SEND=1`, then
redeploy; Settings: practice off (two clicks); switch on the pilot
brokerage(s) only (two clicks); mode one click; a first send to the team's
own test mailboxes is a send — only with the user's explicit go-ahead. Tell
the team not to press Introduce on a conversation that already shows "Sent to
…" (the two are not linked yet). `OS_BROKERAGE_RELAY=0` stops everything.

## 0.2 Interested leads → Slack, 14 October

**State, 14 Oct 2026.** Code LIVE: `a896bb3` on `main`, deployed to Railway
`os` (deployment `53c5b4a6`, SUCCESS 14:26 UTC) from a clean export, with
`MASTER_INBOX_SLACK_CHANNEL_INTERESTED=C0C941UQCHE` set. Migration 0033 was
run in the Master Inbox database the same day (confirmed: the table now accepts
the kind). The bot must also be in the channel — its membership cannot be read
(no `channels:read`). No test post was sent — the first real Interested lead is
the test, and its result is in the logs and in `side_effect_outbox`.

**What was asked.** Amy (via Eddy, in Slack): a channel that is told whenever
a lead is labelled **Interested** in Master Inbox. Eddy gave the channel:
`C0C941UQCHE`, #client-interested-updates, in the BrokerStaffer workspace.

**What it does.** When a conversation is labelled Interested — by the AI as a
reply arrives (that happens in the standalone inbox, which receives the
EmailBison webhooks) or by a person in either app — the OS posts one message
to that channel: the client, the lead's name, email and phone, their
brokerage, the campaign, the first 280 characters of their reply (quoted
history stripped), and a link to the conversation in the OS
(`/inbox/all-email/<thread id>`).

**The rules, all tested** (`interested-alerts.test.ts`, 9 tests;
`interested-alert.test.ts`, 7; 13/13 mutations caught):

| Rule | How |
|---|---|
| Once per conversation, ever | Claimed in `side_effect_outbox` as kind `slack_interested`, subject = thread. Its unique index (workspace, kind, subject) lets exactly one claim succeed — re-labelled, labelled in both apps, or seen by two sweeps, it posts once. |
| No backfill | Only assignments since go-live, `2026-10-14T02:00Z` (`INTERESTED_ALERTS_FROM`), and within the last 30 minutes. |
| Never Demo Portal | Checked by Master Inbox client name. |
| Label taken off or changed before the post | Re-checked just before posting; nothing is sent, the job is marked done with `no_longer_interested`. |
| Only "Interested" | Exact name, any case. "Not Interested" never matches. |
| Slack refuses (e.g. bot not in the channel) | The job stays pending with Slack's reason in `last_error` (`not_in_channel`), and the outbox drain the OS already runs retries it, up to five times. |

**Where.** `src/lib/tools/master-inbox/interested-alert.ts` (pure: rules and
wording) and `interested-alerts.ts` (the sweep and the post); started every
minute from `src/instrumentation.ts`, Railway only, never overlapped;
`outbox.ts` gained the `slack_interested` case so a failed post is retried
rather than marked done. **Why a sweep and not a hook:** Interested is applied
in three places across two codebases; `label_assignments` is the one table all
of them write, so reading it once a minute needs no change in either app.

**Switches.**
- `MASTER_INBOX_SLACK_CHANNEL_INTERESTED` on Railway `os` — unset = off.
- Migration **0033** (`migrations/0033_outbox_slack_interested.sql`, Master
  Inbox database) lets the outbox hold the new kind. Until it runs, the claim
  is refused and **nothing is posted** — an alert that cannot be de-duplicated
  is not sent. The log line then reads `off: migration 0033 has not been run`.
- Token: the existing `MASTER_INBOX_SLACK_BOT_TOKEN` (bot "brokerstaffer_bot").
  The bot must be a member of the channel; it has no `channels:read` scope, so
  membership is only visible from the first post's answer.

**Reading it in production.** Railway logs of `os`, prefix `[interested-alerts]`
(a line only when something was claimed or failed). The record of every alert
is `side_effect_outbox where kind = 'slack_interested'` — `status`, `attempts`,
`last_error` (`excluded` for Demo Portal, `no_longer_interested`, or Slack's
error).

### Also 14 October: introductions are signed by Nicole

Asked by the user with a screenshot: an introduction sent From
nicole.c@brokerstaffer.com was signed "Best, Lydia Reed" — the name of the
campaign mailbox that first emailed the lead, because the macro's
`{{sender.name}}` was filled from the thread's own mailbox before From switched
to Nicole. Now the sign-off is the name on the mailbox the introduction goes
out from ("Nicole Collins"), in the Introduce button and in the reply agent's
handover, in BOTH apps (OS `130e09b`, standalone Master Inbox `69b3a30`).
`introSignOffName` in `inbox/intro-sender.ts`; the agent's run input carries
`introSenderName`, and runtime and the release sweep share
`handoverVariables()`. Unchanged: ordinary replies, the Templates picker (it
does not switch From), and Instantly conversations (Nicole's Instantly mailbox
is disconnected, so they go from — and are signed by — the campaign mailbox).
A draft saved before the change keeps the old name until Introduce is pressed
again. Verified in Chrome on a local build against the thread in the
screenshot, every save blocked: From Nicole, signed "Nicole Collins", wording
otherwise identical.

## 0.3 OS feedback batch, 13–14 October

**LIVE since 14 Oct 2026.** OS commit `28d910b` on `main`, deployed to Railway
`os` (deployment `ae108eb6`, SUCCESS 13 Oct 23:22 UTC) from a clean export of
the commit. The Reply agent change also went to the standalone Master Inbox —
`840094f` on its `main`, deployed to `alluring-ambition` — because THAT app
receives the EmailBison webhooks and runs the agent on inbound replies (the
OS receives none). No migration. Verified on production, read-only: the 164
browser checks of the batch, every write blocked in the browser; both
services' logs after the deploy; the first post-deploy agent run drafted for
an "Objection" reply (not Interested), as it should.

The batch was one message of ~45 items across the whole OS, with a 3-page
wireframe for Performance. What each item became:

### Shell, Home, Performance, Commissions, Client Portals

| Asked | Built | Where |
|---|---|---|
| Side menu broken when retracted | A retracted rail shows each item's name on hover, and a product's screens in a fly-out (mouse and keyboard). The choice survives a reload (cookie `os_rail`); under 1000px the rail is retracted by itself | `components/shell/rail.tsx`, `rail-state.ts`, `workspace.tsx`, `shell.css` |
| Home: drop Median Reply and the client counts; add Interested Reply, Interested Reply Rate, Reply Rate per Contact (keep per email) | Six tiles: Emails sent · Replies · Reply rate per email · Reply rate per contact · Interested replies · Interested reply rate. **Interested comes from Master Inbox** (threads labelled Interested or Introduction, one per thread), not EmailBison's "positive" | `lib/workspace/overview-model.ts`, `interested.ts`, `overview.ts`, `screens/overview-card.tsx` |
| Home graph = the campaign tool's graph | The same chart component as Campaign Analytics (series chips, Volume / Rates, Normalize) | `screens/analytics/chart.tsx` (`labels`, `only` props) |
| Performance wireframe | Date filter (This month / 30 / 90 / YTD default / All time / Custom) with Compare; three rows of tiles tagged RANGE / TODAY / ALL TIME; Active and Paused subscriptions open a side panel; a month expands to the clients added, paused and churned | `lib/workspace/performance-range.ts`, `performance.ts`, `screens/performance.tsx`, `lib/clients/billing-model.ts` |
| "$6,624 not tied to a client — what are these?" | The tile opens the list: every Stripe customer with money and no client | `unattributedByCustomer` in `billing-model.ts` |
| Commissions: closings per month; a Month column | A bar chart of clients closed per month beside the person's card, and a Month column (which month of service the client is in) — both only when ONE salesperson is in view | `lib/commissions/closings.ts`, `load.ts`, `screens/commissions.tsx` |
| Live portals should match active clients; Demo portal separate at the top | The page says "N live portals for M active clients" and names any mismatch; the Demo Portal is its own block above the list | `lib/tools/master-inbox/portals/live-vs-active.ts`, `portals-admin.tsx` |

Decisions taken where the wireframe had placeholders — **confirm with the
client**: *Signed* = first $1 Stripe charge, else the sign-up date entered, else
the onboarding date. *Customer lifespan* = months of service actually paid for
(a 14-day invoice is 0.46 of a month), averaged over clients signed in the
range. *Interested rate* = interested ÷ replies. *This week* = Monday to today.

### Campaign Analytics

| Asked | Built | Where |
|---|---|---|
| Metrics not showing | Positive, Positive Rate, Lead to Email and Bounces were a dash whenever Instantly was merely not filtered out. **An Instantly that sent and received nothing in the window is no longer treated as half the figures** | `lib/tools/analytics/instantly-idle.ts`, `kpis.ts` |
| Reply rate per email sent | The Reply Rate tile says "per email sent" and gives the per-contact rate under it; two decimals | `kpi-band.tsx`, `metrics.ts` |
| Today, Yesterday, This week | Three new quick ranges before 7d / 30d / 90d. A one-day range reads as one date | `query-params.ts` (`presetRange`), `format.ts` |
| Filter by Tag | A Tags picker beside Campaigns / Clients / Platform. A tag is an EmailBison campaign tag, resolved to campaign ids in ONE place and honoured by all eleven analytics endpoints. A tag that matches nothing shows nothing (`NO_CAMPAIGN`), never everything | `tag-filter-rule.ts`, `tag-filter.ts`, `filters.tsx` |
| Sending Capacity seems off; show capacity needed | **A platform with no active campaign is not counted** — 536 idle Instantly inboxes were a quarter of the headline. New tile: *Needed by active campaigns* = their daily send limits added up, with the gap. "How this is worked out" is on the page | `sending-capacity.ts`, `sending-capacity-load.ts`, `screens/analytics/volume.tsx` |
| Use the original tool's UI | The KPI band is two rows of six again (ds.css's auto-fit made it 7 + 5) | `os.css` `.kpi.kpi-band` |

### Campaign Management

| Asked | Built | Where |
|---|---|---|
| Launch tab on a campaign | **Launch** tab (EmailBison): six live checks — sequence, client fields, leads, inboxes, client, limits — and a two-step button that launches a draft or resumes a paused campaign. The checks run again on the server before the one call | `campaigns/launch.ts`, `launch-load.ts`, `api/.../campaigns/[id]/launch`, `launch-tab.tsx` |
| Area and Client Alias as merge fields | `{CLIENT_AREA}` and `{CLIENT_ALIAS}` in Insert field. **The OS fills them in, from the campaign's client, when a sequence is saved, copied in, or fanned out** — EmailBison would send the placeholder itself. A campaign with no client keeps them (a template); a campaign still holding one cannot be started | `campaigns/client-fields.ts`, `client-fields-load.ts`, sequence route, `copy-sequence.ts`, `fan-out.ts`, `actions.ts` |
| Several inbox groups at once | The pools in the Inboxes dialog are tick boxes. Counts are over the UNION of the ticked pools (an inbox carries several tags); the write stays one pool at a time through the existing function | `campaigns/inbox-pools.ts`, `inbox-assignment.ts`, `assign-inboxes-dialog.tsx` |
| Kill Copy dimension and Blueprint | Removed from the editor, the preview and the copy dialog. `/copy/tags` and the stored tags are untouched | `sequence-editor.tsx`, `email-panel.tsx`, `copy-sequence-dialog.tsx` |
| Volume needed for the active campaigns | One line above the Campaigns list: what they are set to send against what connected inboxes can | `screens/analytics/campaigns.tsx` |
| Schedule shows 15 of 22 | `/api/campaigns/sending-schedules` ignores cursor paging and answers with numbered pages; the walk stopped after page 1. `fetchAllPages` now follows numbered pages when the first answer is page-shaped | `emailbison/client.ts` |
| Instantly campaigns still showing | The Clients tab counted MAPPINGS, and a mapping outlives its campaign: every client read "12 on Instantly" after all 333 Instantly campaigns were archived. Only live campaigns are counted | `clients/campaign-counts.ts` |

### Client Health, Clients, Database, Reply agent, Inboxes

| Asked | Built | Where |
|---|---|---|
| Delivery: keep only the last row of tiles | The four summary sections are gone from Delivery | `client-health/biweekly.tsx` |
| **Wagner says Billing in 2 days; the Client says another date** | See "One billing date" below | `lib/clients/billing-align.ts` |
| Remove onboarding status everywhere | Onboarding status, stage and step progress removed from the Clients table, the record's Tools tab, the Database view and Agent Search → Clients. **Kept:** the lifecycle status "Onboarding" and the Onboarding date | `field-registry.ts`, `cells.tsx`, `master-list.ts`, `database/clients.ts` |
| Leads in review / Leads exported — kill if unused | Two flags only the retired Onboarding flow ever set. Removed from every OS screen; the Database columns are untouched | same files |
| Reply agent: all categories except Interested | Each agent has *Categories left to a person* (default **Interested**). A conversation carrying one is not drafted for and not sent to. Stored in the `qualification` jsonb as `skip_labels` — no migration. **The agent was not switched to Live** | `ai/agent-config.ts`, `runtime.ts`, `reply-agent-config.tsx` |
| New product: Inboxes | **Inboxes → All inboxes** (`/analytics/inboxes`, the Campaign Analytics grant): every sending inbox, sortable on every column, tick filters and number filters. Warmup (3 / 7 days) and Assigned are read from EmailBison in the background | `analytics/inboxes.ts`, `inbox-extras*.ts`, `inbox-ranges.ts`, `screens/analytics/inboxes.tsx` |

### One billing date (the Wagner item)

Two things were both called "the billing date": Client Health's **schedule**
(the billing anchor date on the record — or, with none, the start date —
stepped in 14- or 28-day cycles) and **Stripe's** actual charge. Nothing kept
them in step; the anchor is typed by hand. On 13 Oct, 18 of the 22 clients
billed through Stripe agreed to the day. Wagner had no anchor (cycle from its
start date: 13 Oct; Stripe: 23 Oct); Jeff Cook and SERHANT NJ were a few days
out; Rise's record says every 28 days while Stripe charges every 14.

`alignWithStripe` (pure) decides per client: **aligned** (nothing changes),
**follow** (same interval, different day — the cycle is re-anchored on Stripe's
next charge, IN MEMORY, so the billing date, the cycle window and its intro
counts move together), **differs** (a different interval, or subscriptions on
different days — left alone and said in red), **none** (no active Stripe
subscription). `scheduleFor` reads `stripe_anchor ?? billing_anchor_date ??
start_date`; the three loaders that build billing figures apply it
(`client-health/loadDashboard.ts`, `clients/master-list.ts`,
`clients/overview.ts`). Nothing is written: the anchor on the record still
shows what was typed, and the screen says "per Stripe".

**It never holds a page up.** A cold Stripe read takes tens of seconds; the
first build that waited for it made `/roster` miss the link audit's 25-second
limit. `stripeFactsByClient` waits at most 4 seconds (`STRIPE_WAIT_MS`); past
that the page uses the record's dates and the read carries on into the shared
cache, so the next load has it. On production the cache is kept warm, so this
only matters in the first minute after a restart.

The lasting fix for the three is to type the right anchor on their records
(a data write, not done); Rise needs its interval corrected by a person.

### The client record's Billing tab (LIVE 20 Oct — 313fc06, deployed with 4c84071)

Eddy, 17 Oct: "a centralized Billing section for each client … synced with
Stripe". A **Billing** tab on the client record (Clients → open a client):

- **Current billing** — plan (the record's) and the Stripe product, amount
  after any discount, frequency, next billing date (or the day a paused
  subscription resumes), payment status (Paid / Payment failed / Past due /
  Invoice open / Paused / Cancelled …).
- **Total billed** — paid less refunds (the same number as Total spend, to the
  cent), charged, refunded, failed payments, unpaid now.
- **Billing history** — every payment, failed payment (with Stripe's reason)
  and refund (on its own date, with the reason); filters, Show all, CSV.
- **Invoices** — every invoice with its period and status; *View* (Stripe's
  page) and *PDF* (download), plus CSV.
- Under them, **Subscriptions and Stripe** — the existing control (pause,
  resume, link, payment links) and the billing fields, moved from Record.

**Who sees it: admin@outreachify.io, eddy@brokerstaffer.com and (20 Oct, on
the user's word) amy@brokerstaffer.com, by name — nobody else**
(`lib/clients/billing-access.ts`, the user's rule of 19 Oct: "only
admin@outreachify and eddy's email address … no one else"; 20 Oct: "enable Amy
to see this section for all clients"). Not the
ADMIN_EMAILS list (an Owner added later does not get it), no role, no switch;
change the list only on the user's word. The page decides it on the server
(`[[...slug]]/page.tsx` → `ClientsScreen billingTab`); the tab's two routes
(`/api/workspace/clients/billing/history`, `/billing/document`) answer a bare
404 to anyone else (`billingTabUser`). Everyone else's record is exactly as
before: the Stripe control and billing fields on the Record tab, under
`billingUser`'s old rule (admins + the Clients page), and "Fix →" on a billing
check opens Record for them.

Read-only, except Refund (below, 22 Oct). Data: the shared Stripe snapshot (`billing-account.ts`, now also
refunds, products, invoice PDFs, card and receipt, and credit notes), shaped by
`clientBillingDetail` in `billing-model.ts` with the same ownership rules as
every other money figure. *Refresh* re-reads Stripe (not within 30 s of the
last read). Invoice and receipt links go through `/billing/document`, which
checks the document is the client's, reads the link from Stripe at the click
and follows only a `stripe.com` address.

Tested 19 Oct on a local build and again on production after the deploy (20 Oct, 28/28 + 8/8 access; background jobs off locally,
every browser write stopped): all 54 clients' totals agree with the Stripe
control; 46 clients' payments and invoices equal Stripe's own per-customer
lists (6 on shared cards checked by the ownership rules instead); screens for
paid, failed, paused, cancelled, shared-card and no-Stripe clients; filters,
CSV, Refresh, 700 px width; PDF/page/receipt redirects; another client's
invoice refused; admin@outreachify.io and Eddy see it, the two other team members with the
Clients page do not (no tab, routes 404, their Record tab unchanged). Tests:
`billing-detail.test.ts`.

#### Refund an invoice (built 22–23 Oct)

Eddy's plan, approved 22 Oct ("yes amy and I (eddy) can issue refunds.
everything else approved"). Each paid invoice on the Billing tab with money
left to give back has a **Refund** link, which opens a dialog:

- **Full** (everything left) **or part of it**, a **reason** (Service issue,
  Plan change, Duplicate payment, Fraudulent payment — Stripe's credit-note
  codes), an optional **note** (printed on the credit note), and **Email the
  credit note to the client** — unticked unless someone ticks it
  (`email_type: none` otherwise; Stripe's default would email them).
- **Review refund** asks Stripe for its own preview of the credit note
  (creates nothing). The confirm screen shows the amount, the card it goes
  back to, the invoice, reason, note and whether the client is emailed, and
  says the money usually shows in 5–10 business days and Stripe keeps its fee.
- **Refund $X** creates one **credit note** on the invoice with
  `refund_amount` (Stripe's recommended way for invoices). The credit note
  carries `metadata.os_refund_by` (who) and `os_client_id`. The history then
  shows the refund with the reason picked, the credit note's number and
  "by <email>"; the invoice row shows "$X refunded".

Who: the Billing tab's three people only (`billingTabUser`, bare 404 for
anyone else), from the OS's own page only (JSON + same-origin). The route
(`/api/workspace/clients/billing/refund`, `lib/clients/billing-refund.ts`)
checks the invoice is the client's by the tab's rules and has a payment, then
reads the invoice, its payments and its credit notes **from Stripe at that
moment** (`invoiceNow`: paid, less the larger of the payments' refunds — a
refund made in the Stripe Dashboard counts — and the credit notes) before
asking Stripe; Stripe refuses anything over what is left. **A live-key refund
is refused unless the server runs on Railway AND the request comes from
https://os.brokerstaffer.com** (Origin), so a local copy — even under
`railway run` — can never move real money. Every refund is logged
(`[billing] … refunded …`).

**Never twice by accident** (independent review, 23 Oct): the key made at
*Review* goes to Stripe as `Idempotency-Key` and onto the credit note
(`metadata.os_refund_key`). A retry whose refund already went through (its
answer lost to a timeout or a dropped connection) is answered with that refund
and nothing new is sent. When the answer is lost after sending, the dialog says
it may have gone through, re-reads the tab, and offers only *Close and check
the history* or the same refund again — no Back to a new amount. And another
refund of the same amount on the same invoice within ten minutes is refused at
*Review*, naming the credit note. Also from the review: the confirm screen
shows Stripe's preview amount (no Refund button if it differs); "1,50" is
refused rather than read as $150; an invoice row says "credited" rather than
"refunded" when a credit note gave a balance credit, not money.

Tested in **Stripe TEST mode only** (we never issue a real refund — Amy
finalises real ones): the Stripe calls 16/16 against Stripe's API (partial;
the key found on the credit note; a direct Dashboard refund counted; a repeat
with the same key = one credit note; over-refund refused; the rest);
unit tests in `billing-refund.test.ts`; and the whole flow in real Chrome
36/36 against a local server holding ONLY the test key (a test customer named
to match one client, nothing written to any database; deleted after),
including the answer cut off after Stripe refunded → *try again* (double
clicked) → the same one credit note.

#### Change where invoices go (built 12 Nov)

The client, for Jeff Cook Real Estate: "Could you add the ability to change to
whom the invoices are delivered? I need alma.nowatzke@… to receive Jeff Cook
Real Estate invoices once their billing resumes next week."

Stripe sends a customer's invoices, receipts and payment reminders to the
customer's **one** `email`. The API has no other recipients: extra CC
addresses exist only in Stripe's dashboard (Customer → billing emails), and the
API can neither read nor set them. So each row under *Stripe customers counted
for this client* gets **Change invoice email** (or *Add invoice email* when it
has none), which opens a dialog: the address Stripe uses now, a box for the new
one, then a confirmation with *From now on* / *No longer* / *Already sent: not
sent again*. Emails Stripe already sent are not re-sent. An invoice still in
draft takes the new address; one already finalized keeps the address it went to
(both proven in TEST mode: Stripe copies the address when it finalizes). A
customer counted only because its name matches gets a warning to check it is
really the client's. While any dialog is open over the record, ↑/↓ no longer
move to another client underneath it (this applied to Refund and Cancel too).

Who: the Billing tab's three people only (`billingTabUser`, bare 404 for
anyone else). The record's Stripe control is also seen by people with the
Clients page, so its GET answers `canChangeEmail` (`canSeeBillingTab`) and the
button is drawn only then. Route: `POST /api/workspace/clients/billing/email
{ clientId, customerId, from, to }`, `lib/clients/billing-email.ts`,
`client-billing-email.tsx`. Checks, in order: own page (JSON + same-origin) →
one real address (`cleanEmail`: trimmed, lower case, no lists or "Name
<address>", no invisible characters, letters/digits/hyphens in the domain, 254
characters at most) → the live-key guard (a live key changes a
customer only on Railway AND asked from https://os.brokerstaffer.com) → the
customer is counted for this client by the tab's ownership rules → Stripe's
address NOW equals `from`, the one the page showed (else 409, nothing sent;
Stripe already at `to` → answered as done). It sends `email` plus
`metadata.os_email_by` / `os_email_before` and nothing else, says *saved* only
when Stripe's answer has the new address, and says *may have gone through* when
the answer is lost (pressing again is safe: it sets the same address). The
shared Stripe snapshot is invalidated after a change, and whenever Stripe's
address differs from the OS's copy, so a refused change does not keep showing
the old address. Every change is logged (`[billing] … changed the invoice
email …`).

Ownership is untouched by an address change: counted customers are never
suggested to another client by email (`emailSuggestions` skips claimed
customers), and payment alerts match by email only for unclaimed payers.

Tested in **Stripe TEST mode only**: `billing-email.test.ts` and
`billing/email/route.test.ts` (the route run for real on the fake database and
fake Stripe; 24 deliberate breaks, all caught; an independent review, every
finding fixed); and real Chrome 57/57 against a
local build reading real data with every write refused except Stripe TEST-key
calls (a test customer named "Jeff Cook Real Estate", deleted after): Amy
changes it, bad and duplicate addresses refused, Back/Escape, ↓ with the dialog
open, a busy Stripe offering Try again, a change made in Stripe meanwhile
refused and the row then showing Stripe's address, a phone
width, Gabriel (Clients page, not the Billing tab) sees no button and gets a
bare 404, admin@outreachify.io sees it.

#### Pay-per-lead clients in Client Health (built 12–13 Nov)

Amy, weekly call 11 Nov: every client tracks well "except our two new clients …
Hetherington and Homebase"; their interested replies (1 and 3) didn't show, and
she asked whether picking minimum / production / partner at onboarding caused
it. It didn't. Client Health scores every client by **introductions** against
its monthly target (`billing.ts`), and a pay-per-lead client never gets an
introduction: its Interested replies go straight to it as leads. So both read 0,
Homebase "At Risk" with a phantom "+1 carried", while the Billing tab had them
right (Homebase 2 of its cap of 2, Hetherington 1 of 4). The plan only gave
them a "Production" badge.

A client with a row in `os_usage_billing_settings` (test or live, the same rule
as its portal's Interested column) is now measured by its **leads**, with the
Billing tab's own numbers. `usage-billing/caps.ts perLeadClients` reads each
28-day window exactly as the cap panel does (`leadsInWindow`: once per agent,
corrections, held and waived replies out, none billed before the window); an
older window that can't be read sets `countedFrom` so earlier weeks show "—",
never 0; the current window unreadable = "Not counted". Cached in
`client-health/per-lead-load.ts` (`perLeadByHealthId`, shared, 1 min + 5 stale,
warmed by the master list's 4-minute warm-up, cleared by every Billing-tab
change in the usage route). Pure rules in `client-health/per-lead.ts`:

| Where | A pay-per-lead client shows |
|---|---|
| Monthly / Status | leads this 28-day window (from the Billing tab's first day) / the lead cap (Monthly target, or the spend limit if it buys fewer). Done at the cap, On Track at an even pace, At Risk behind; nothing carried |
| Intros / Billing, Delivery | leads in the current billing period ("1 lead"), charged from the period's end; no "due", nothing left or owed |
| Last / Next billing | the Billing tab's periods (Hetherington Nov 5 → Nov 19, not Client Health's own Nov 6 anchor) |
| Intros This Week, Last Intro, Conv. Rate | its leads that week, its last lead, leads per 1,000 emails |
| Converted, Int → Intro | "—" (no introductions by design) |
| Plan, filter, By Plan | "Pay per lead" (its own plan filter; not under Production) |
| Summary cards | its status counts; its leads and cap are kept OUT of the introduction totals |
| Edit dialog | Monthly target labelled Lead Cap; the anchor/interval say they aren't used for it |
| Record header, Clients list, Performance, assistant | the same numbers and "Pay per lead"; `client_rankings` / `billing_cycles` mark `billedPerLead` |
| Onboarding | picking a pay-per-lead product sets the Plan aside ("Plan: not needed…"); the default plan is stored because Client Health's table requires one |

Every other client is unchanged: `healthSnapshot` hands them to `billing.ts`
as before (billing.ts not touched). Proof: 3,457 tests; 36/36 deliberate breaks
caught; an independent review (every finding fixed: per-window counting,
unknown never 0, assistant ranking, caches, labels); a real-data dry run equal
to the cap panel; and real Chrome A/B, today's main vs the fix, both local on
real data with every write refused (54/54): only Homebase's and Hetherington's
rows changed. The standalone Client Health app (clients.brokerstaffer.com) was
not changed and still shows them by introductions.

#### Prospects and Market: Shift-click, List sort; territories on the record (built 13 Nov)

Amy, weekly call 11 Nov (three asks):

- **Tick a run of agents** on the client portal's Market and Prospects tables
  ("the way it already works on the database"): the leads table's own hook
  (`analytics/use-range-select.ts`). Tick one, Shift-click another, and
  everyone between takes its state; or press on a tick box and drag. With
  "all that match" ticked, a run leaves this page's others ticked, as a single
  tick does. Ticking moves nothing; the Move buttons are unchanged.
- **Sort by List**, in Amy's order: Prospects, DNC List, then My Agents, the
  pipeline, and Not on a list last (`market-model.ts LIST_ORDER`; the second
  click reverses it). A list isn't an agent-database column, so
  `market.ts listOrdered` reads every agent the filters match by sales volume
  and orders them by `listFor` (sales volume kept inside each list). Prospects:
  the client's whole list (up to 10,000). Market: only from the in-memory
  market and the held campaign set; until both are ready the page shows sales
  volume with a note and asks again every 20 s (never mid-drag). A market never
  held in memory (BrokerStaffer's own, several titles) or a search the memory
  can't answer says so once instead. Pages, "Select all that match" and the CSV
  export all use the same order, kept a minute per search (`cache/bounded.ts`,
  newest 24) and started over by any portal save. **Limit:** the anti-scraping
  cap of 1,000 rows still applies, so on Market a client with 1,000+ prospects
  in view sees its DNC List only after narrowing the filters (or on its own DNC
  List page).
- **Territories, Introduce to tab** ("how am I able to assign people their
  specific territory?"): editing was already there (click a person: name, role,
  email, territory) but its Edit showed only on hover. It now always shows, a
  person with no territory reads "Territory: none, so every lead", and **Who
  each campaign goes to** lists every campaign and the people its leads go to
  by the Introduce button's own rule (`routeIntro`), updated as you edit. The
  same people and territories steer a brokerage hand-off.

Proof: 3,465 tests; 15/15 deliberate breaks (order rules, cache); an
independent review, every finding fixed (cache, retry, "never ready" wording,
Escape during a drag, the table's unreadable campaigns); a real-data dry
run on Hetherington (Prospects 492 in list order, its 2 DNC namesakes last
A→Z and first Z→A; Market 20,970, Prospects then DNC; pages never repeat;
"select all" in the same order); real Chrome on a local build with every write
refused 28/28 (the sorts, Shift-click and drag with real mouse input, the
market "getting ready" note then the order, Jeff Cook's Introduce to tab).

### Inboxes: where each column comes from

Daily limit, Sent, Replied (people who replied), Bounced, Status, Vendor, Tags,
Type: `sender_emails`, as the three-hourly sync stores them. **Warmup 3 / 7
days** and **Assigned to campaign** are stored nowhere, so
`inbox-extras-load.ts` reads them from EmailBison — about 700 GETs, three at a
time, under three minutes — the first time someone opens the page, and keeps
the answer for six hours in the process (a restart reads again). Assigned is
exact: one active campaign's inbox list is walked (the pool nearly all share),
then only the inboxes still unsettled are asked one by one. Until the read
finishes the table shows a dash for warmup and an estimate from the send
history for Assigned, and says so.

### What was NOT done, and why

| Item | Why |
|---|---|
| Password on the old products | Needs the client: which products, and the client portals are deliberately login-free |
| Re-sequence (info on the OpsLabs portal) | The spec is on a portal this work has no access to |
| Move the Database to db.brokerstaffer.com | **Half done 14 Oct:** the custom domain is added on Railway (project Database, service `web`). It goes live once two records exist at name.com, which hosts the DNS: CNAME `db` → `bwn3ladj.up.railway.app`, TXT `_railway-verify.db` → the `railway-verify=…` value `railway domain status db.brokerstaffer.com --service web` prints. Then set `NEXT_PUBLIC_SITE_URL=https://db.brokerstaffer.com` on `web` (a rebuild of Akeesh's service — ask first) and add the address to Supabase Auth's redirect list so invite and reset emails link there. The old address keeps working throughout |
| Type the right billing anchors; fix Rise's interval; add the two missing aliases | Real-data writes — listed for a person |
| Switch the Reply agent to Live | Emailing leads automatically needs an explicit go-ahead |

A finding, not caused by this release: the OS's 30-minute `sync-external-intros`
job (and the standalone's copy) reads the legacy introductions feed at
`web-production-d18b09.up.railway.app/api/masterinbox/intros` — Health Dashboard's
`web` service — and that feed answers **401** to an unauthenticated request. That
service was last deployed 1 Oct; the job has been failing quietly since then.
Either send it the credential it now wants or retire the job.

A finding for the Analytics database, not fixed (it needs SQL run there):
`analytics_kpis` counts **1 reply when none match** — `COUNT(*)` over a LEFT
JOIN counts the empty row — so a filter matching nothing reads "Replies 1". The
fix is `COUNT(r.id)` in the `reply_counts` CTE; the standalone tool shares the
function.

### Verified

Unit tests 1,932 / 1,932; `tsc` clean; a local production build. Real Chrome
against the local server behind the write guard (reads only — no Assign, Save,
Launch or Pause was ever confirmed): rail + portals, Home, Performance,
Commissions, Campaign Analytics + Volume, Inboxes, Campaign Management,
Delivery + record + Database view + Reply agent.

**Never exercised against the real platforms** (they write): saving a sequence
with client fields, copy and fan-out filling them, launching a campaign,
assigning several pools. Each is unit-tested against a fake EmailBison; do the
first real one on a throwaway campaign.

### Traps met

- **Turbopack dev keeps a stale module** for a server lib with a module-level
  cache (`master-list.ts`) after an edit: the route's chunk is rebuilt, the
  running instance is not. Restart `next dev`, or check on a production build.
- A `shared` ttlCache survives hot reloads — bump its key when a payload's
  shape changes (`home-overview-v2`, `performance-v2`).
- The global `.tip` class translates by −50%; the rail's tooltip is
  `.rail-fly-tip` for that reason.
- A browser test that navigates away from the sequence editor with unsaved
  edits hangs on the `beforeunload` prompt — press Cancel → Discard first.
- `~/Desktop` is an iCloud Drive folder: `.next` collects "name 2" conflict
  copies and the next build dies with `ENOTEMPTY`. `rm -rf .next` first.
- Most of the repo's older audit suites (client-health-ui-test,
  reply-agent-config-ui-test, settings-ui-test, parts of analytics-ui-test)
  fail on `main` too — they test screens as they were before earlier releases.
  Compare against a baseline build of `main` before blaming a change.


## 0.4 Campaign leads: search by office city, and a Location filter, 13 October

Campaign Management → Campaigns → a campaign → **Leads**. Two asks, the same
morning:

| Asked | By | Built |
|---|---|---|
| "Could we add the ability to search by office city in the search box" | Amy | The search box also matches the lead's office city |
| "add location filter (office city, home city and most transacted city)" | Eddy | A **Location** chip beside Sales volume: pick cities per field |

**Both are SQL, in the Analytics database — migration `097_os_lead_location_filter.sql`.**
The Leads tab is searched, filtered, sorted and paged on the server (a campaign
has thousands of leads; the Sales volume filter, analytics 096, is the precedent), so the
OS only passes what was asked for. 097 changes the two OS-only EmailBison
functions from 095/096 and adds one:

| Function | Change |
|---|---|
| `analytics_os_campaign_lead_rows`, `…_lead_ids` | `p_search` also matches the `office city` attribute; new `p_loc jsonb` |
| `analytics_os_campaign_lead_locations` | new — each field's cities in one campaign, with lead counts, as ONE json value |

Dropped and recreated in one transaction, never overloaded (two versions with
defaulted arguments make PostgREST's calls ambiguous). `p_loc` defaults to "no
filter". The standalone Analytics app calls none of these.

**The fields are lead attributes** (`lead_attributes`, the custom variables
EmailBison carries). The mapping is fixed in
`lib/tools/analytics/campaigns/location-filter.ts`:

| Field | Attribute | Data on 13 Oct |
|---|---|---|
| Office city | `office city` | on nearly every lead ("Valencia, CA") |
| Most transacted city | `top producing city` (the "Top city" column) | on most leads |
| Home city | `home city` | **none** — the lists are not uploaded with it |

Home city is wired end to end and offers nothing to choose until a list is
uploaded with a `home city` variable; then it fills in with no code change.

**The rule.** Cities ticked in one field are alternatives; fields combine (a
lead must match every field that has cities ticked). Exact city, any case —
the cities are picked from the campaign's own list, with counts, never typed.
A lead with nothing on file for a ticked field is hidden while the filter is
on. The filter holds across paging, sorting, the total and **Select all
matching** — the reason it was wanted: tick a city, select everyone in it,
remove them from the campaign.

**Order of release, and why either order is safe.**

| State | What people see |
|---|---|
| 097 run, OS not deployed | Search starts matching office city. Nothing else changes |
| OS deployed, 097 not run | Search as before. The Location chip opens and says "The Location filter isn't switched on yet." |
| Both | Everything above |

The OS sends `p_loc` **only when a city is ticked**. Before 097 the functions
have no such argument; sending it with every request would drop every Leads tab
to the fallback and lose the Introduced status and the Sales volume filter. With
a city ticked and 097 missing, the request is refused with that plain message —
never answered unfiltered. `leads/route.test.ts` pins all three.

**EmailBison only.** Instantly leads carry no attributes; the chip is not shown
and city parameters on an Instantly address are ignored.

**Also fixed.** With only a Sales volume range applied and nothing matching,
the table said "No leads recorded for this campaign yet"; any filter now gives
"No leads match that."

**How it was verified.** The SQL: 699 checks on a local Postgres holding a
copy of one real campaign (1,589 leads) — every result compared with an
independent reading of the same data in JS, 436 of them proving 096 and 097
answer identically when the new things are not used, and the copy itself
checked against production's current functions. The OS: 24 unit and route
tests, each rule broken on purpose and caught; a local build in Chrome twice —
against the live database before 097 (14 checks), and against the local copy
with 097 (32 checks). After 097 runs: re-check on production, read-only.

---

## 0.5 Client Portals as its own product, 13 October

Four pieces of feedback on Client Portals, and what was decided for each:

| Asked for | Decided (by the user, 13 Oct) | Built |
|---|---|---|
| "Add the ability to delete client portals" | **Admins only. "Portal only, client stays."** Ask for confirmation first | Delete button per portal; the client is never touched |
| "Add the missing SMS option" | Already done — §0.6 | — |
| "Make Client Portals its own standalone product" | **Its own switch on Team access; admins only to start** | Own menu section, own grant `portals`, own address `/portals` |
| "Client Portals should sync with Consistency" | The count mismatch: the page said 57 clients, Consistency said 54 | The shared count line; the page now counts *portals* |

**Its own product.** `portals` is a sixth tool id (`ALL_TOOLS` in `bs-auth.ts`),
a product in the menu (`nav.ts`) and a column on Team access (`GRANTABLE_TOOLS`
in `identity/admin.ts`). `os_tool_grants.tools` is a plain `text[]`, so there
was **no migration**.

| | Before | Now |
|---|---|---|
| The list | `/inbox/portals` | `/portals` |
| One portal | `/inbox/portals/<id>` | `/portals/<id>` |
| Client view (§8) | `/inbox/client-view` | `/portals/client-view` |
| Grant | `inbox` | `portals` |

The old addresses redirect (`app/[[...slug]]/page.tsx`), and are guarded by the
**new** grant (`tool-paths.ts`), so a bookmark moves for someone who has Client
Portals and is not a way in for someone who only has Master Inbox.

**Its routes did not move.** They still live under `/api/tools/master-inbox`,
because that tree is kept the same as the standalone tool's. The grant is
decided per route family in `isPortalsApi` (`tool-paths.ts`):
`/portals`, `/portal/<token>/…`, `/clients/<uuid>` and anything under it belong
to `portals`; `/clients`, `/clients/status`, `/clients/intro-stats`,
`/clients/intros` and `/clients/portals` stay with `inbox` because inbox
screens and token feeds call them. `tool-paths.test.ts` pins both lists; move a
route between them only with its callers in hand.

**Nobody was granted it.** That was the decision: admins hold every tool, so
they have it; everyone else gets it when an admin switches it on. On the day it
shipped that meant two people had Client Portals and two who used to reach it
through Master Inbox did not. A signed-in admin gains the grant at their next
token refresh (ten minutes at most, or on returning to the tab).

**Deleting one portal.** A portal is a row of Master Inbox's `clients` table.
`DELETE /api/tools/master-inbox/clients/[id]` with `{ confirm, acceptDataLoss }`;
the preview is `GET …/[id]/delete-plan`. Rules in
`lib/clients/delete-portal-rule.ts` (pure, tested), reading and writing in
`delete-portal.ts`.

| Rule | Why |
|---|---|
| Admins only — checked in both routes, not only in the page | The page only decides whether the button is drawn |
| **Demo Portal** and the **Unknown** bucket are never deletable, on or off | Standing rule: the demo portal backs the live demo |
| A **live** portal is refused — switch it off first | Somebody outside may be using the link; switching off is the reversible step |
| The portal's exact name must be typed; if it holds anything, a box ticked too; then a final "Are you sure?" | "Ask for the confirmation too" |
| Everything is re-read at the moment of deleting | A portal switched back on after the preview must still be refused |

What goes: the row and, by foreign key, its pipeline (with notes), agents,
do-not-contact list, team, custom stages, its list in the inbox's Clients panel
and its campaign routing choices (`os_campaign_portals`); plus its
"Intro Macro - <name>" template, by exact name. Conversations are kept and lose
the client tag. What the code does by hand, because no foreign key does:

* `os_clients.mi_client_id` — if it pointed at the deleted portal it moves to
  the client's other portal (lowest id) or is cleared. Never left stale.
* `os_client_tool_exceptions` (tool `master_inbox`) — written when the client is
  left with **no** portal, so Consistency shows "explained: its portal was
  deleted on <date> by <person>" instead of a gap.

**The client record is never deleted or renamed** — `delete-portal.test.ts`
asserts that no path writes anything to `os_clients` but that one link column.

**One consequence worth knowing before pressing it.** A portal's leads *are*
the client's introductions on record. Client Health recounts every week and
billing cycle from them on each sync (`sync/runSync.ts`, `runCorofy`), so
deleting a portal with 30 leads lowers that client's introduction numbers by
30, past weeks included. The dialog says so. For a client that should keep its
history, switch the portal off and leave it.

**The button's place.** A fourth icon would have made the page wider than a
laptop screen (the page is as wide as its table — `mi-portals.css`). Delete
takes the slot "Open live portal" leaves empty once a portal is off; the two
can never both apply.

**The count.** The page listed 57 rows and called them clients. They are
portals: 54 clients, two second portals (a client with two markets) and the
demo portal. It now leads with the same line as every other tool's client
screen (`ClientCountLine`, from the reconciliation Consistency uses), says
"57 portals" where it said "57 clients", and marks the three rows that are not
one more client. `omit` on the count line takes Master Inbox's "Unknown" bucket
off the arithmetic, because this page does not list it.

**Not changed.** The portals clients open (`portal.brokerstaffer.com`) are
served by the standalone app; no portal address, token, stage or lead was
touched. Clients → Delete (the whole client, at a chosen scope) is unchanged
and is still open to any team member — only the portal-only delete is
admins-only.

**How it was verified.** 1,639 unit tests; each rule broken on purpose and
caught (22 of 22); a local production build against the real data behind a
proxy that refuses every write, driven in Chrome as an admin, as a team member
without the switch, with it, and with Client Portals alone; the access matrix
for all six tools in both directions. **No real portal was deleted in testing**
— the final request was sent and refused by the guard, and the database was
compared before and after.

---

## 0.6 SMS alerts for introductions, 13 October

When a lead is introduced, the client's team can get a text. The standalone
Master Inbox built this on 8 October (commits `06d8530`, `c4b6b77`, Akeesh);
the OS did not have it. **Before this change an Introduction made in the OS
never sent a text** — not even for a client with SMS on.

**The moving parts, and who owns each**

| Part | Where it lives | Changed here? |
|---|---|---|
| **LoopMessage notifier** — receives `lead.introduction`, asks each person for a YES once, then texts them; honours STOP; paces sends | Its own Railway service in "Masterinbox + Client Portals" (source: branch `loopmessage-notifier` of `brokerstaffer/Masterinbox`, `services/loopmessage-notifier`) | No. Both apps post to it |
| **Per-client switch** — is this client texted at all | `clients.feature_flags.team_sms_notifications` (Master Inbox database). Set from the **Client Portals** page, the **SMS** column, in either app | **Yes** — the OS page now has the column |
| **Per-member switch** — who on the team is texted | `client_team_members.receives_sms` (migration 0077, default true). Set on the **Team** page of the client's own portal | No. The portal is served by the standalone app |
| **The sender** — decides what is POSTed to the notifier | `webhooks/n8n-introduction.ts` + `portals/team-sms.ts`, one copy in each app | **Yes** — the OS copy now has the rules |

**The rule, identical in both apps.** The notifier is POSTed to only for a
client with SMS on, with only the members whose switch is on (and active, with
a phone), and the body carries `"sms_enabled": true`. The notifier texts
nothing without that mark. SMS off, nobody switched on, or the switches
unreadable: **no POST at all** — which also means a client's team names and
numbers no longer leave the OS unless that client has SMS on. Bison's payload
is never affected. `sms_enabled` and `team_sms_notifications` are the contract
between the two apps and the notifier; `portals/team-sms.test.ts` pins both.

**The OS files are the standalone's files.** `portals/team-sms.ts`,
`portals/feature-flags.ts` (`withFeatureFlag`) and `webhooks/n8n-introduction.ts`
differ from `brokerstaffer/Masterinbox` `main` only in import paths. Keep them
that way: `diff` them against the standalone before changing either.

**The switch on the OS Client Portals page.** `PATCH
/api/tools/master-inbox/clients/[id]` accepts `{ sms_alerts }`. It rewrites
`feature_flags` with that one key changed and writes no other column. Turning
it **on** asks first (it starts texting real people; a workspace dialog where
the standalone uses `confirm()`); turning it **off** does not. The "Unknown"
client is refused. The OS's other writers of `feature_flags`
(`withStandardFlags`, used by onboarding and add-portal) only ADD absent keys,
so they can neither drop the flag nor turn it on.

**The page is as wide as its table.** `.mi-portals-wrap` is a centred flex
item, so it takes the table's natural width (1235px before), not the stage's.
A tenth column would have pushed it past a 1512px laptop. It is paid for out of
the six middle columns' padding (50px) and a 360px cap on the Client column,
which shortens exactly one name ("The RE Home Group of Douglas Realty", full
text in its tooltip). The table is 4px narrower than before. Below ~1500px the
page scrolls sideways, as it did before — untouched here.

**What is NOT in the OS, on purpose.** The portal's Team page and its
per-member switch (`PATCH /api/portal/[token]/team/[id]`): client portals are
served by the standalone app at portal.brokerstaffer.com. **That app has to
keep running for the portals to work**, whatever staff use for the inbox.

**How it was verified (before deploying)**

- 28 tests ported or added (`n8n-introduction.test.ts`, `team-sms.test.ts`,
  `client-sms-switch.test.ts`); each safety rule was then broken on purpose
  and a test caught every one.
- The OS's sender and the standalone's sender were run on the same 18 real
  introductions (9 clients), both pointed at a local catcher: **45 of 45 POSTs
  identical, field for field.** The OS's old sender on the same input: 54
  unmarked POSTs, 45 of them for clients with SMS off.
- The notifier's own code (a local copy, dry run) ignored the old OS body as
  `sms_not_approved` and routed the new one to the same three people as the
  standalone's.
- The page in a real Chrome with every write refused: 21 checks.

---

## 0.7 Master Inbox parity, 12 October

Twelve things the standalone Master Inbox does that the OS inbox did not, from
the client's side-by-side list. One release. Nothing in the standalone app,
the portals or any database changed; no migration.

| # | What was wrong in the OS | Now | Where |
|---|---|---|---|
| 1 | No `● 28 ● 9 ● 17` client counts | Strip under the panel's search box, from the status route's `counts` (clients on the master record, not lists) | `mockup/client-lists.tsx` |
| 2 | Opened rows as white as unopened ones | Read rows are `--mi-read`; a row greys on the click (`opened`, the tool's `optimisticSeen`). Same grey in the conversation's side list | `mockup/list.tsx`, `mi-inbox.css`, `mi-conversation.css` |
| 3 | Refresh / Filters in a short strip, Filters a big bordered button | The band gives up its padding, the tool's bar its border; Filters is a quiet button | `mi-inbox.css` (`.mi-filterbar*`) |
| 4 | Filter box only closed from its own button | Outside click and Escape (`useDismiss`). The draft rows survive closing | `master-inbox/use-dismiss.ts`, `filter-bar.tsx` |
| 5 | A conversation in Archive or Trash drew the list again | `folderView()` renders `ThreadDetail` for `/inbox/archive|trash/<id>` | `app/[[...slug]]/page.tsx` |
| 6 | Back from a conversation landed at the top | `useScrollMemory`, keyed by the whole list address, on the shell's `.scroll` pane | `mockup/list.tsx` |
| 7 | The Clients panel vanished beside a conversation | It stays — see below | `thread-detail.tsx`, `mockup/clients-*.ts(x)` |
| 8 | No hover / pressed states (bulk buttons, Bold/Italic, search results, menus…) | `--color-accent`, `--color-muted`, `--color-destructive` were never mapped, so Tailwind emitted none of those classes | `globals.css`, `inbox-theme.css`, `mi-skin.css` |
| 9 | "3 selected 3 selected" | Once (BulkActionsBar already prints it) | `mockup/selection-bar.tsx` |
| 10 | Ticked box was a blue square; a near miss opened the conversation | Tick drawn from `aria-checked`; its `::before` target is the whole left end of the row; select-all shows a dash for "some" | `mi-inbox.css` |
| 11 | "Delete forever" grey, its confirm a plain button | Red; the skin now matches the kit's real class (`bg-destructive/10`) | `mi-skin.css` |
| 12 | "Unknown" looked like a client | Grey outline when `client_slug === "unknown"` | `mockup/list.tsx` |

**The Clients panel beside a conversation.** The OS has a 264px navigation
rail the standalone app does not, so four columns do not fit everywhere. By
the width of the stage (a container query on `.mi-split-conv`, because
collapsing the rail changes it and the viewport does not):

- **1200px and up** — a real column. Under 1420px the thread rail goes to
  256px and the prospect panel is capped at 320px to pay for it.
- **Under 1200px** — out of the flow; the **Clients** button in the filter bar
  opens it as a drawer (closes on outside click, Escape, or choosing a client).
- The same button hides the column at any width. That choice is the cookie
  `mi_clients_panel` (`hidden` / `shown`), read on the server so the first
  paint is already right. The drawer's open state is never stored.
- **While the reply box is open at 1200–1420px the column steps aside**
  (`:has()` on the composer), so the reply box is exactly as wide as it was
  before this release (it is `min(600px, 92%)` of the conversation pane, and
  beside the column its footer no longer fitted on one line).

**Three things that are not obvious from the code**

- **`--mi-accent`, `--mi-muted`, `--mi-destructive` are new names on `:root`.**
  They must not be pointed at `--accent` / `--muted`: workspace.css owns those
  (brand blue; a TEXT grey). `:root`, not `.mi-theme`, because menus and
  dialogs render in a portal on `<body>`.
- **The panel is rebuilt on every navigation** — one catch-all route, so every
  tab, page and conversation remounts the screen. `remembered` (module level in
  `client-lists.tsx`) carries the last status, counts, unread pills and scroll
  position across, or the panel flashes folder icons and jumps on every click.
  Written only from effects, so it is empty on the server and on first paint.
- **The conversation page does not await `loadListUnseenCounts`.** It was the
  slowest of its loaders (~715ms against ~465ms for the next), so it is handed
  to the panel as a promise (`listCountsLater`) and the pills fill in after the
  page. `data-unseen-counts` on the panel says `pending` / `ready`.

**Two CSS traps this cost time on**

- The build rewrites `(width >= 1200px) and (width < 1420px)` in a container
  query to `… and not (min-width: 1420px)`, which is not valid CSS; the browser
  drops the whole block silently. Use `min-width` / `max-width`.
- `mi-skin.css`'s message-card rule (`rounded` + `border` + `bg-background`)
  also matches every bordered control in the inbox and, being unlayered, pinned
  their background — about twenty buttons with no hover. The rule after it
  gives the hover back.

**How it was verified.** Real Chrome on a local production build reading the
production databases, behind a proxy that refuses every write, refuses
`/inbox/reminders` (rendering it fires reminders) and serves a conversation
only if it is already read (rendering one marks it read): 145 checks. 35 other
screens compared pixel-for-pixel with production. Then the same checks against
production after the deploy. Note `scripts/conversation-ui-test.mjs` WRITES
(labels, archive, mark unread) — never run it against production unguarded.

---

## 0.8 Navigation clean-up, 9 October

From the client's "OS Feedback — Navigation & Cleanup" list. Shipped in four
releases, each tested in a real Chrome as an admin and as each account
manager before the next.

**Release 1 — renames and removals (no data touched, no access changed)**

| Change | What it means | Old links |
|---|---|---|
| Client Health **Weekly → Overview**, **Bi-Weekly → Delivery** | Labels only; ids `weekly` / `biweekly` and the URLs are unchanged | `/clients`, `/clients/biweekly` as before |
| Client Health **Client Success removed** | The screen only. `successRows` (views.ts) stays: the Assistant's `client_success` and `client_report` use it | `/clients/success` → Overview |
| Agent Search **Master List removed** | The screen and rail entry. The `/search/[id]/master` API and `merge.ts` are left, unused | `/search/master` → Search |
| Master Inbox Settings **Members, Personal removed** | Members managed logins for the old standalone inbox (OS logins are Team access); Personal was a change-password form (the Account page has it) | `/inbox/settings/members` and `/personal` → Labels |
| **Copy & Offer removed, with offers** | The Analytics tab, the campaign page's Copy & Offer tab (offer picker), the offer and copy-performance APIs (`/offers*`, `/copy`, `/copy/suggest`, `/campaigns/[id]/offer`) and the Assistant's `offer_performance`. The `offers` / `campaign_offers` tables are untouched. `/copy/tags` and `CopyTagsPanel` stay — the sequence editor uses them | `/analytics/copy-offer` → Campaign |
| **Campaign Management** split from Campaign Analytics | Analytics: Campaign, Volume, Infrastructure, Attribution. Management: Campaigns, Schedule, Clients, Client view. ONE tool and grant (`analytics`) in two rail sections: `NavProduct.key` gives the second its own identity (`campaign-management`), `idForPath` searches every section of a tool, `sectionOf()` says which section holds a screen. Team access calls the grant "Campaign Analytics & Management" | every `/analytics/...` address unchanged |

The repo's audit scripts (ui-audit, link-audit, interaction-audit, popover,
filter, nav-timing, full-verify, ui-test, the per-tool UI/API tests) no longer
visit the removed screens.

**Release 2 — Performance › Overview and Billing Calendar; Paused; Pause date**

- **Performance has an arrow** with Overview (`/performance`, id `performance`)
  and Billing Calendar (`/performance/billing`, id `billing-calendar`). Both
  admin-only (`ADMIN_ONLY_PAGES`). `NavPage.children` models it; the rail
  draws it like a product (`PageGroup`), except that clicking the name from
  outside Performance OPENS Overview too — it was a plain link before, and a
  collapsed rail hides sub-lists. `idForPath` matches two-segment page
  addresses first. One fetch (`/api/workspace/performance`) feeds both pages.
- **Paused column** in Client movement: each client counted once in each
  month it was paused. Sources: every change to Paused in
  `os_client_status_history` (since 13 Sep 2026; seeded rows excluded) plus
  **`os_clients.pause_date`** (migration **0032**), a pause entered by hand on
  the client's record for one before the history began. Never set
  automatically; nothing was backfilled. `MasterClient.pauseDates` (all known
  pause days) feeds it; `MasterClient.pauseDate` (the record's "Pause date",
  now editable) is the later of the entered one and the history's last.
  Shown as "—", not 0, when the status history cannot be read.
  `pauseUndated` counts clients paused now with no known pause date.
- Before 0032 runs the OS reads the dates without `pause_date` (no field
  goes missing); saving a Pause date then says the migration is needed.

**Release 3 — inbox Settings → Clients and Reply Agents moved, then removed**

- **A client's Master Inbox rows** (one per portal) are on its record:
  Clients → the client → Campaigns → **In Master Inbox** — name, spellings
  (aliases), conversation count, portal link. Admins rename a row and add or
  remove spellings there (account managers see it read-only):
  `lib/clients/inbox-row-edit.ts` (pure rules, tested) and
  `lib/clients/inbox-rows.ts`, via `/api/workspace/clients/inbox-rows`
  (GET; POST with `dryRun` for the "Review changes" step). Rules: a rename
  keeps the old name as a spelling (replies keep routing); the new name is
  added to the client's OS and Client Health spellings when the client does
  not answer to it (that is how the record finds its portal — Add portal does
  the same); never another portal's or another client's name or spelling;
  never the Unknown row; never the portal token. **Portal on/off by status
  matches names** (standalone `lib/portals/status-sync.ts`), so the dialog says
  a rename leaves the portal's state alone until Client Health's name matches.
  The tool's own PATCH `/api/tools/master-inbox/clients/[id]` is untouched
  (it also carries Client Portals' on/off switch). Demo Portal belongs to no
  client and is edited in the standalone inbox only.
- **Reply agents** — create, delete, provider, model, API key, prompt, tone,
  length, on/off — are edited on **Admin → Reply agent** ("Agents — model,
  API key, prompt and tone"), the tool's own `ReplyAgentsManager` unchanged,
  loaded server-side by the page (`has_api_key` only, never a key). The
  messages that pointed at the tab now point here.
- Master Inbox → Settings keeps **Labels, Templates, AI Labeling** (the last
  admin-only). `/inbox/settings/clients` and `/reply-agents` open Labels.

**Release 4 — the Onboarding section removed; its jobs switched off**

- **Gone:** the rail section (Pipeline, Stages, Templates, Settings, Client
  view), the per-client page `/onboarding/clients/<id>`, `screens/onboarding/*`,
  `tool-onboarding.css`, the Home card (connector off the registry), the
  Team access option, the Clients page's Onboarding tool view, and the
  Assistant's `onboarding_pipeline` / `onboarding_client`. Every `/onboarding…`
  address opens Home, for everyone (the screen prefix is no longer gated).
- **Jobs off:** `ONBOARDING_CRON_ENABLED` and `ONBOARDING_CRON_SECRET` were
  deleted from the Railway `os` service, so the in-process scheduler never
  starts and the cron routes answer 503. No more Gmail-broken / ready-to-launch
  / lost-booking Slack posts. The "Exported" flag on Database records no longer
  updates by itself (the user accepted this).
- **Kept on purpose — still live:**
  - The webhook receivers under `/api/tools/onboarding/webhooks/*`. The OS's
    own inbox posts every introduction to `…/webhooks/masterinbox`
    (`MASTER_INBOX_BISON_INTRODUCTION_WEBHOOK_URL`), which records it and
    **pauses a client's EmailBison campaign when it reaches its weekly
    introduction target** (`connector-bison.ts maybePauseOnTarget`) — that
    does not depend on the scheduler or the automation switch.
  - `lib/tools/onboarding/*` and its API routes: Stripe billing and payment
    links, commissions, client delete, status sync, Clients → Onboard, the
    Database view and the master list all use it. `ONBOARDING_STRIPE_*` stays.
  - The `onboarding` tool id and existing grants (they open nothing).
- Payment links: the Assistant's `client_billing` now lists a client's open
  Stripe payment links (it was the Onboarding tool's job).
- The Database view's client names open the client's record
  (`/roster?client=<id>`) instead of the Onboarding page.

## 0.9 What changed on 6–7 October

The client's feedback list (sections 2–8), built and deployed. OS commits
`e5e27c4` (Home, Client Health links, start date, speed), `e97f8d8` (profile,
billing, intros) and `ed4f98b` (assistant); Master Inbox `20f6af9` (intros,
portal billing hold).

**Migration 0030 (`migrations/0030_billing_profile.sql`) was run on 7 October**
(verified: the bell filled with 6 notifications, 2 dry-run block rows, 0 portal
differences). It is in the Master Inbox Supabase. Additive only — four tables
(`os_client_stripe_links`, `os_notifications`, `os_portal_blocks`,
`os_client_saved_views`) and one column (`os_clients.intro_variants`). Every
reader tolerates it missing: before it runs, linking Stripe customers or saved
views, the bell and intro variants say "needs 0030", and nothing else changes.

| Item | What was built | Where |
|---|---|---|
| Profile completeness | 22 checks → %, on the list (column) and the record (chip + "Complete the profile" with Fix → buttons that open the field) | `lib/clients/completeness.ts` |
| Saved views and leads | Database `saved_lists` matched to clients by name or the view's Client filter; link / "Not this client" on Campaigns (0030) | `lib/clients/saved-views*.ts` |
| Billing across subscriptions | every customer and subscription a client has; current = latest; a shared customer is split by subscription; links/exclusions (0030) | `lib/clients/billing-model.ts`, `billing-account.ts` |
| Pause / Resume per subscription | on the record's Billing; pause, churn and delete pause every collecting subscription. **Delay 7 days: not built — waiting on the client.** | `client-record.tsx`, `status-propagate.ts`, `delete.ts` |
| Failed payments | every Stripe attempt → a notification in the bell (admins); after 4 attempts (first + 3 retries) a portal block row | `lib/clients/billing-watch.ts`, every 15 min on Railway |
| Portal block | **dry run** until `OS_PORTAL_BLOCK_ENABLED=1` on the os service; threshold `OS_PORTAL_BLOCK_AFTER_ATTEMPTS` (default 4). Master Inbox shows a "paused — pay the invoice" page for `mode='blocked'` rows only; fails open, remembered 60 s, 1.5 s timeout. Paying lifts it. | MI `lib/portals/billing-hold.ts` |
| Sign-up date | the first $1 charge (replacing a card does not move it); flagged when after onboarding (same day OK); read-only on the record when it comes from Stripe | `lib/clients/signup.ts` |
| Performance | Total billed, MRR, ARR, active/paused subscriptions, growth (same days last month) on Overview; billing calendar (30 days) on Billing Calendar (its own page since 9 Oct) | `performance.tsx` |
| Lead and spend caps | Clients billed LIVE per lead only; a test row never acts. Lead cap = Client Health `monthly_target`, spend limit = `os_usage_billing_settings.spend_cap_cents` (0049); first reached applies, per 28-day window from the billing anchor. At the cap: campaigns pause (`os_cap_windows`), restart 9am ET on the next window, only what it confirmed it paused or a person added on the Billing tab; a campaign linked to another client too is left running with a bell. A campaign paused by hand gets a bell at the cap and on the new window's first day. Replies to emails already sent still go to the client and are billed, so a client can go past its cap (the user, 5 Nov: pause and resume only for now). Built but off behind `OS_LEAD_CAPS_HOLD=1`: replies past the cap held in Keep Warm (`os_cap_held_leads`, relay reason `over_cap`), not sent or billed; a person's Send to client bills it from when the hand-off really goes, and if it can't go at the press it is checked against the cap again; decided by place among the leads billing would charge. Alerts in the bell: admins, plus Amy by name for these only (`billing-access.ts`). Dry run unless `OS_LEAD_CAPS=1`; switched off with campaigns waiting, nothing restarts by itself (Play on Client Health does it) | `usage-billing/caps.ts`, `caps-model.ts`, `relay.ts` evaluate |
| Intro subject | "Intro: {lead first name} & {brokerage}", or the client's own (Clients → the client → Introduce to → Subject, `os_clients.intro_subject`, 0048; a lead missing a field it uses gets the standard one; not in `INTRO_ROW_COLUMNS`, because the relay sweep hard-stops on a failed read; **OS only**: the standalone app's first-pass agent, which handles inbound replies, still sends the standard subject, so port it before an agent goes Live) — button and agent handover; on EmailBison a changed subject is a new email (`/replies/new`) | `intro-macro.ts` (both apps, identical) |
| Missing phone / company | the sentence is rewritten, never left with a blank; covers the standard wording and the four phrasings in clients' own intros | `fitIntroToLead` |
| Wording by market or person | variants on the Introduce to tab, chosen by the lead's campaign name (or routed person) | `intro_variants`, `pickIntroVariant` |
| Opening line | opt-in "Line from their reply" after Introduce: one sentence from the lead's latest reply, refused for declines/removals and never a promise | `intro-opener.ts`, read-only route |
| Assistant | `profile_completeness`, `notifications`; record/billing/intro tools extended; prompt lists what exists (and that delaying a charge does not) | `tools-phase9.ts` |

**Verification.** 1,509 OS and 126 Master Inbox tests. Real Chrome (writes
blocked): record 17/17 and intros 22/22 on production. Every one of the 57
portal URLs answered identically before and after the Master Inbox deploy
(33 open → welcome 200 with the client's name; 24 off → 404). The assistant:
70/70 earlier questions and 16/16 new ones; 16/16 on production. The intro
rewrite was checked against all 54 clients' real intros (208 renderings).

**Found while checking, not changed:** Front Range Collective's custom intro has
a line holding only "." and Kelly + Co's a double space before the phone;
Rise Real Estate Tujunga has no saved view of its own (the only "Rise" view is
the churned Antelope client's) — link it on the record if it is theirs;
Chestnut Park West ($1,875) and DiGiulio Group ($1,545) have invoices still
open in Stripe after 9 attempts (the two dry-run blocks); 54 Realty's open $500 is
from May on its cancelled subscription and Stripe no longer retries it; Properties & Estates has no introduction
people on its record (its intro is a manual template to Jenn Tonucci, RE/MAX
Revolution) — add a person per market (territory "Boston" / "Florida").

## 0.10 What changed on 30 September

Deployed to `os` and verified on production (`69288cf` and after).

**Clients is the master client system (§23).** It is built from the document
line by line:
- `src/lib/clients/field-registry.ts` is the document as code:
  - every §6 field plus the §12 lifecycle dates, in the document's words and order;
  - for each field, the §7/§15 answers: definition, source of truth, who can
    edit, tools that use it, and sync;
  - the §8 tool views, as column lists in each tool's own order.

  The table, the record panel, the tool views and the data dictionary all
  render from it.
- `src/lib/clients/master-list.ts` reads every field for every client from the
  tool that owns it. Two values are derived here: the first billing date, and
  the pause / churn / reactivation dates. The list is cached, warmed at boot
  and every 4 minutes (`instrumentation.ts`), and served at
  `/api/workspace/clients/master`.
- The Clients page has:
  - a status overview;
  - **Master record** — all 40 fields, banded by §6 category;
  - **§8 views** for Client Health, Database, Client Portal, Onboarding and
    Analytics, plus a Commission Tracker placeholder;
  - the **§15 data dictionary**, with how many clients have each field filled;
  - CSV export.
- The record panel shows every field with the system that holds it, and edits
  in place through the existing edit route. Status asks before it changes.
- Each tool has a **Client view** in its own sidebar group: `/<tool>/client-view`.

**Status visuals (§10–§11).** There is one `StatusPill`: Onboarding blue,
Active green, **Paused orange**, Churned red. Every older status class is
restyled to the same four colours. Client Health's filters now use the
document's words: "Paused" and "Churned". Campaign filters no longer borrow
status words ("Campaigns running", "Campaigns paused").

**Look.** Geist is actually loaded now; the old `'Inter'` family never was, so
screens rendered in the system font. There is a grey canvas under white
surfaces, and every page header carries its mark.

**Verified on production:**
- 34/34 pages, plus the 5 Client views;
- 23/23 record-edit checks. Every save was intercepted in the browser, so no
  real data changed;
- Client Health still 0 differences against the standalone app.

**Second pass, same day (`fff8fa8`):**
- **Tool views open only their part.** A client opened from any tool's Client
  view shows only the fields §8 lists for that tool, under that tool's names.
  "Full record" opens the whole thing.
- **The record navigates.** ↑ / ↓ move through the list.
- **One platform.** `src/app/os.css` is loaded last and restyles every tool
  through the classes it already renders:
  - a mono kicker above each page title;
  - stat tiles as one hairline strip;
  - hairline panels and mono table headings;
  - tabs underlined in ink;
  - flat buttons and inputs;
  - colour only where it means status.
- **Verified on production:** 35/35 browser checks (writes intercepted), 34/34 pages.

**Third pass, same day:**
- **One Add Client button.** The one that creates a client is Onboard a
  client, on Clients. Campaign Analytics → Clients and Master Inbox →
  Settings → Clients lost their Add Client buttons; Client Health lost its
  link. Each points to Clients.
- **Account Manager = a Team access member.**
  - The client record offers a dropdown of the active Team access members.
  - `editClient` refuses any other name, and saves the member's exact name.
  - Onboarding's client page shows it read-only, with a link to the record.
    Its API refuses the field.
  - The Onboarding sync still mirrors the person into Onboarding's own row.
- **Commissions** (`/commissions`, Workspace). Built from the client's mockup:
  - The rep is the client's Account Manager.
  - Money is paid Stripe invoices on the linked subscription. A client with
    no Stripe link uses an admin-entered gross, estimated on its billing
    schedule and labelled Estimate.
  - Month 1 is the first 28 days of payments, at 70%. Later payments earn the
    rep's residual rate (15% or 25%). Nothing accrues from the cancellation
    date.
  - Each payment is paid out on the first run (the 1st or 15th) after it.
  - Scope is enforced server-side. Account managers see only their own
    clients; admins see everyone, can switch between people, assign clients
    and set rates.
  - **Migration `0019_commissions.sql` must be run in Supabase** before rates
    and manual grosses can be saved. Until then everyone is on 70% / 15% and
    only Stripe-linked clients count.

**Data gaps the page now makes visible.** These are data entry, not code:
Sender 0/50, Account Manager 0/50, Markets 0/50, Salesperson 2/50,
Onboarding date 0/50.

**Salespeople, several Account Managers, and the client's data sheet.**
- **Team access → Salespeople** (`os_salespeople`, migration 0020, which has
  been run). It is the client's list, "just for our records": add, rename,
  deactivate, an optional sign-in email, and a residual of 15% or 25%.
  - A rename is carried to every client that names the person and to
    Onboarding's person row.
  - Code: `lib/identity/salespeople.ts`, `/api/admin/salespeople` (admins
    only), and `/api/workspace/salespeople` (names only).
- **The client record's Salesperson** is a dropdown from that list, and a save
  is refused for anyone not on it. Onboarding shows the Salesperson read-only
  and links to the record; its API refuses `salespersonName`.
- **Account Manager takes one or more Team access members, in order.** They
  are stored as "Amy, Eddy" in the one column (`splitManagers` /
  `joinManagers` in `team-match.ts`). Onboarding's row holds one person: the
  first.
- **Commissions is still paid by Account Manager**, while the client confirms
  whether it should be Salesperson. Until then, a client with several managers
  is earned once, by the first one named, and the page says so. Switching to
  Salesperson means changing `earnerOf` in `lib/commissions/load.ts` and
  reading the rates from `os_salespeople`.
- **Cain Realty Group was paused** (the client's decision), through the
  status route:
  - Client Health, Analytics and the portal all changed. The portal is off.
  - All 5 campaigns were already stopped.
  - Billing was skipped, because Cain has no Stripe link.
- **The sheet ("Client Data – Sheet1", 40 clients) was imported** through the
  edit and markets routes. The before values are in the session's
  `import-plan.json`.
  - Sender Nicole ×40.
  - Salesperson ×39 (Ryan Jagdeo 24, Scott Craigue 10, Eddy 6).
  - Account Manager for the 10 clients managed by Eddy alone. **The 30 rows
    that name Amy wait until Amy is on Team access.**
  - Brokerage filled on 11 blanks. Douglas Elliman LA keeps "Douglas
    Elliman LA"; the sheet's "Los Angeles" is the same brokerage (confirmed).
  - 58 market rows. The sheet does not pair MLS codes with areas, so each
    client has one row per MLS code, with the sheet's area text as the market.
  - Onboarding's MLS now comes from those rows (34 clients). Five codes match
    no board and were not sent: ECOAR, realMLS, CHMLS, SEFMLS, REcolorado.
- **Adding a market rewrites Onboarding's MLS from the markets**
  (`markets-mls-sync.ts`). Each market's MLS must be ONE code: "BRIGHT, CVR"
  on a single row matches no board and would clear the codes.

**"The tools show different client counts" (30 Sep).** The client read 50 in
the Database, 54 with 35 active in Analytics, and 31 active in Health.

- Every number was true of its own table. Analytics counts rows: the 50
  clients, plus 2 second-portal rows (Properties & Estates Florida, SERHANT. PA
  15M+), plus 2 rows that are not clients (Demo Portal, Test FUB). All 4 are
  marked active, which turns 31 into 35.
- Every tool's client screen in the OS now opens with the same line: "50
  clients · 31 active · 9 paused · 10 churned".
  - Where that tool's table differs, the line names the rows that make the
    difference.
  - Analytics also tags those rows in place.
  - Code: `lib/reconcile/client-counts.ts`, `/api/workspace/clients/counts`,
    `components/clients/count-line.tsx`.
- The standalone Analytics app still says 35/54, because it counts rows. Only
  a data change would move it, and that data belongs to a live tool, so it
  needs the user's decision. The facts for that decision:
  - P&E Florida, Demo Portal and Test FUB have no campaigns.
  - SERHANT. PA 15M+ has one live EmailBison campaign.
- **The Database's status is now written in the same request.** A status
  change writes `orch_clients.health_status` at once, as its own "database"
  step. It used to follow Client Health on the Onboarding scheduler's daily
  pass.
- The record's status control now names any tool that did not take the change.
- Amy was added to Team access, and the sheet's remaining 30 Account Manager
  rows were imported.

**Counting rules and the last status gaps (30 Sep, the user's decisions).**
- The user's rules: Demo Portal is kept but is not counted as a client; a
  client with several portals counts once; Test FUB is deleted.
- **Test FUB was deleted** from Master Inbox and Analytics. It held no threads,
  campaigns or other data. Its test portal was switched off first, because
  Master Inbox refuses to delete a row whose portal is live.
- **Every status change now also writes Master Inbox's `clients.status`**
  (`lib/clients/mi-status-mirror.ts`). It writes only that column, never
  `portal_enabled` or a token.
  - It covers the client's own row and any second-portal row that carries its
    name or an alias.
  - Analytics' second-portal rows follow their client the same way.
  - The 16 stale Master Inbox values were brought in line once; no portal
    moved.
- **Result:** statuses agree 50/50 across every tool, with 0 conflicts, 0
  coverage gaps and 0 status ↔ portal mismatches. Client Health, the Database
  and Onboarding each hold exactly the 50 clients.
- **Closed the same day, on the user's instruction:**
  - **The standalone Analytics app now counts clients, not rows.** Its header
    reads "50 clients · 31 active · 19 paused/churned".
    - Demo Portal and the two second-portal rows are still listed. They are
      named in the header and tagged in the table.
    - The change is display only: no data, matching or attribution changes.
    - Code: `src/lib/clients/roster-count.ts` in `Corofy/Analytics
      Dashboard`, deployed with `railway up --service analytics-web`.
  - **The "Douglas Elliman LA" alias was synced to Analytics.** It was first
    checked by running the real matcher over all 595 campaigns with and
    without the alias: 0 changed.
  - **"New client portal" was deleted** from Master Inbox. It was an empty
    placeholder, and its placeholder portal was switched off first.
  - **The consistency check is clean:** statuses agree 50/50, with 0 gaps,
    0 link errors, 0 duplicates and 0 alias findings. All 34 open portals
    serve and match their status.

**Team roles, one account manager, commissions for both roles (30 Sep).**
- **Team access** now carries the roles. Every person can be Admin, Account
  manager and/or Salesperson. Roles are chosen when inviting and changed from
  the row's Edit dialog, which also edits name and email.
  - A rename is carried to their clients and to Onboarding.
  - A new email moves their access, salesperson record and rates, and signs
    them out.
  - The separate Salespeople section is gone. Salespeople with no sign-in yet
    are listed in the team table with an Invite link, which links their
    existing record (clients and rates) to the new sign-in.
  - Storage: Admin and Account manager are columns on `os_users` (migration
    0021). Salesperson is an active `os_salespeople` row carrying the
    person's email. Code: `lib/identity/team-roles.ts`.
- **Admins** are the owners in ADMIN_EMAILS (fixed, never editable) plus
  anyone marked Admin. Every admin check reads both
  (`lib/identity/admin-db.ts`). A marked admin holds every tool.
- **Account Manager is one person per client**, chosen from people with the
  role; saving two is refused. Older "Amy, Eddy" values still read, and
  Commissions pays the first named until the data is fixed.
- **Commissions:** a client's salesperson and its account manager each earn,
  at their own rates.
  - Everyone sees only their own earnings, as either role or both. Checked on
    production: Amy asking for everyone, or for Eddy, gets only her own.
  - Admins see everyone, set rates per person, and assign both people.
  - At the default rates both people get 70% of month 1 — confirm the rates
    with the client.
- **Open:**
  - **Migration 0021** must be run. Until then nobody has the Account manager
    role, so every active member can be picked, and only owners are admins.
  - **Markets:** done — see the next entry.

**Markets, MLS and Area as the client data sheet has them (30 Sep, `fa6e1da`).**
- They are three independent fields on `os_clients` (migration 0022, run):
  - `market_count` is a number.
  - `mls_codes` is a list of board codes.
  - `areas` is a list of area names.
- They replaced the paired (market, MLS, area) rows of 0017, which forced a
  symmetry the business does not have: ChuckTown has 6 markets, 5 boards and
  7 areas. `os_client_markets` is left in place, unread.
- Code: `lib/clients/coverage.ts` (pure, tested), `coverage-db.ts`, and
  `/api/workspace/clients/markets` (GET, PUT).
- Everything that reads markets now reads these fields: the Markets tab, the
  Clients table, Client Health (the OS screen and the standalone app), the
  Database and Onboarding location lines, and the MLS sync to Onboarding.
- All 40 sheet clients were imported as written and checked 40/40. Onboarding's
  MLS codes are unchanged; five clients' codes are now in the sheet's order.

**Client Health feedback (30 Sep).**
- A "+N ahead" badge now shows beside the intros when a client has delivered
  more than the current cycle requires. It is in both the OS and the
  standalone app, and is display only.
- The standalone app's market count now reads the new fields; it was
  counting the old paired rows. Only the `web` service was deployed, because
  sync code did not change.
- The client's questions were answered from `billing.ts`:
  - The anchor date still sets every billing date.
  - Monthly periods are 28-day blocks phased from each client's cycle that was
    in progress on 28 Sep.
  - At Risk means delivered is below `floor(carry + target × elapsed / 28)`.
- **Open:** should over-delivery bank credit toward the next cycle? That is a
  rule change, pending the client. Syncing billing dates from Stripe is also
  open; the client called it not a necessity.

**Analytics (OS + standalone), Client Health portals, intro visibility (1 Oct).**
- **Sending limits column** on Campaigns: "daily send limit / new leads per
  day", e.g. 1,000/500. EmailBison values come from `campaigns`; Instantly's
  (`daily_limit`/`daily_max_leads`) are read live for the page's campaigns.
- **Sequence: Delete / Turn off / Turn on** (`sequence-rules.ts`, tested;
  `sequence-live.ts`). Verified behaviour:
  - Delete is offered only for a step or variant that has NEVER sent.
    EmailBison refuses sent steps and the last step. A main step's
    variants must be deleted first.
  - Turn off / Turn on is for steps that HAVE sent. EmailBison allows it
    ONLY while the campaign is paused, and the screen says so.
  - Instantly edits the whole sequence and uses `v_disabled` for off.
  - Everything is re-read live and re-checked on the server.
- **Remove Unsupported Mail Servers** button on the campaign header
  (`mail-servers.ts`, `unsupported-servers.ts`):
  - EmailBison tags every lead with its mail server. The rule removes
    Proofpoint, Mimecast, Barracuda, Zoho and Custom Mail Server; Sophos
    and Outlook Gov stay (user decision).
  - Instantly gives 1 Google, 2 Microsoft, 3 Zoho and 999 for everything
    else, so 3 and 999 are removed.
  - Preview first, then confirm, then a recount. Leads are removed from
    the campaign only, never deleted.
  - Verified with one test lead per server on draft test campaigns in both
    platforms. The test campaigns and leads were then deleted.
  - An inbox-less test campaign is auto-archived by EmailBison within
    minutes of being paused.
- **Client Health counts every portal's introductions** (shaurs
  `scripts/sync.ts` + `lib/portal-aliases.ts`, and the OS copy). The
  portal → client map is built each run from `clients.campaign_aliases`.
  The old hard-coded Florida entry pointed at a name no client has. Result:
  P&E 30 → 40, SERHANT. PA 39 → 42, no other client changed (dry run, then
  confirmed live). Add portal now also adds the new portal's name to the
  client's Client Health aliases.
- **Eddy's asks:**
  - The record header links every portal (P&E: Boston ↗, Florida ↗).
  - "No intro template" is visible in three places: a tag in the Clients
    list (active/onboarding only), a warning on the record with "Add
    them", and a tag beside the composer's Introduce button.

**Which portal each campaign's leads go to (1 Oct).**
- Problem: Master Inbox sorted a reply into a portal by guessing from the
  campaign NAME. Properties & Estates has two portals (Boston, Florida), and
  the guess sent the Florida campaigns' replies to Boston — including the
  active "Rutenberg 1 + South Florida" (#295).
- Now, for a client with more than one portal, each campaign's portal is
  chosen automatically ONCE and saved in `os_campaign_portals` (migration
  0025). The rule (`lib/clients/campaign-portal-plan.ts`, tested), in order:
  1. a market word in the campaign name ("… South Florida …" → Florida);
  2. else the portal the campaign's replies already go to;
  3. else today's name guess, if it is one of the client's portals;
  4. else the main portal (the one `os_clients.mi_client_id` links).
- The OS saves the choice in a background pass every 10 minutes, on Railway
  only. It never changes a saved row.
- Change it on the client's record → Campaigns → "Leads go to". A choice
  made there is marked "chosen by <person>".
- Only NEW replies follow a choice. Leads already in a portal stay there
  (user decision). Move old ones by hand in the inbox if needed.
- Master Inbox's `derive.ts` reads the saved choice first, in BOTH the OS
  and the standalone app (which receives the webhooks today). With no row,
  or if the table can't be read, it guesses exactly as before. Single-portal
  clients have no rows, so they are unchanged.
- Preview before go-live: only P&E changed — its 5 Florida campaigns go to
  Florida. SERHANT. PA (its "BRIGHT 10M+" campaign feeds the 15M+ portal)
  and the 48 single-portal clients stay as they were.
- Deployed: OS `e6dae32`, standalone Master Inbox `fe2e342` (deployment
  ac34310a). Verified: 1,450 OS tests and 104 Master Inbox tests pass, and
  7/7 Chrome checks with writes blocked. 33/33 portals serve.
- **Add portal (1 Oct, `lib/clients/add-portal.ts`):** Clients → client →
  Campaigns → "+ Add portal" (admins only; Active/Onboarding clients).
  1. You type the market. A preview shows the name ("<client> <market>")
     and which campaigns would move. Refused if that portal already exists.
  2. On create, the name is added to the client's aliases first (undone if
     the next step fails).
  3. The portal is created through Master Inbox's own POST /api/clients,
     exactly as onboarding does, then given the nine standard features.
  4. AUTOMATIC campaign choices that mention the market move to the new
     portal (`relinkPlan`, tested). Manual choices never move.
- **Introduce and the reply-agent handover now find the client from ANY of
  its portals** (`roster-for-portal.ts`, in both apps): the linked portal,
  then a campaign → portal choice, then the portal name among the client's
  names. Before, a lead in P&E's Florida portal read as "not on the
  workspace roster". P&E still has no contact name/role filled in, so
  Introduce stays unavailable for it until those are added (Boston too).
- **The Assistant ("MCP") now covers the whole OS (5 Oct).** Ten read-only
  tools in `tools-phase7.ts`, keyed on the MASTER client (one client, several
  portals): client_record, list_clients, client_billing + billing_overview
  (Stripe MRR, spend, unpaid/past-due invoices; a shared Stripe customer names
  both clients), commissions, team, client_introduction, client_portals,
  portal_pipeline, find_lead. campaigns_for_client now carries daily send /
  new-lead limits. The prompt no longer says "no revenue is stored"; status
  lists come from list_clients, never onboarding_pipeline. find_client says
  when several portals are ONE client. MAX_ROUNDS 4→5. Before: 4/14 test
  questions right ("no paused clients" when there were 8); after: 24/24 plus
  7 harder mixed ones. Welcome screen: suggestions grouped Clients / Money /
  Performance / Pipeline & leads. Still admin-only.
- **More than three "Introduce to" people (5 Oct, client ask).** People 1–3
  keep their columns; 4+ live in `os_clients.more_contacts` (jsonb list,
  **migration 0028**), up to 10 in all. `moreContactsFrom` (intro-macro.ts,
  both apps) reads it; os-clients/edit/intro-override/roster-for-portal all
  tolerate the column being absent. The edit API takes `moreContacts` (whole
  list; each needs name + role). Introduce to tab: "+ Add a person" once the
  first three are filled, Remove per person. Everyone is named in the standard
  introduction and copied in; a client with a CUSTOM intro gets them in Cc
  only — its text is the client's own.
- **Client reports (6 Oct).** "How is X doing / full report" goes to
  `client_report` (tools-report.ts): one call reads the master record,
  Stripe, Campaign Analytics for the client (last 30 days vs the 30 before,
  and vs the business on the same platforms — `campaign_kpis` now takes a
  `client`), the portal pipeline, Client Health (cycle, weekly volume, health
  score), reply labels, the intro setup and scrapes, and computes the verdict
  (On track / Needs attention / At risk; Paused / Churned), attention items
  with concrete next steps naming the account manager, and strengths. The
  system prompt fixes the report's shape (heading + verdict, tables,
  Needs attention, Going well, sources). Paused/churned clients are checked
  for campaigns and Stripe stopped to match. It also flags a billing cycle
  that disagrees with Stripe (Jeff Cook: record 6 Oct vs Stripe 16 Oct).
  Facts must come from tools — a follow-up once answered "Amy" from an
  example in a tool description; examples now use placeholders.
- **Assistant full test (6 Oct).** All 44 tools run through the real engine
  on production data (scripted model, read-only), key figures checked against
  independent queries; 62 real questions on production, twice, 62/62 both
  times (median 4 s); access 33/33 (signed out 401; Amy, Gabriel, Sankalp 403
  on every route and redirected off /assistant; admins cannot read or delete
  each other's chats); the page in Chrome 13/13. Fixed on the way:
  recent_introductions counted only the newest 60 (said 60 for a fortnight of
  150; now counts every row, paged); campaign_detail now finds loosely named
  campaigns ("Jeff Cook Greenville"); list_clients returns the matching
  clients' own status counts (Amy's "30 active" was the business-wide count;
  22); reminders, find_lead and "Jeff Cook is a client, not a lead" wording;
  the **Ask button never sent** (Btn defaults to type="button" — only Enter
  worked since 21 Sep); 15 phase-8 tools had no display label.
- **Introduce by territory (6 Oct, Jeff Cook).** Each person may list the
  places they cover ("Charleston, Summerville"). A lead is introduced to the
  people whose place appears in its campaign name (whole words; case, accents
  and dashes ignored), plus anyone with no territory; a campaign naming no
  territory goes to everyone, and the composer warns. `routeIntro` in
  intro-macro.ts (both apps, identical tail) returns a client holding just
  those people, so the wording, the Cc and the reply agent's handover need no
  change of their own; the thread's `campaign_name` picks. Storage: people 1–3
  in `os_clients.contact_territories` ({"1": [...], "2": [...], "3": [...]},
  **migration 0029**), 4+ inside their `more_contacts` entry. Every reader
  tolerates 0029 being absent. Record → Introduce to: a Territory field per
  person and "Who each campaign's leads are introduced to" (from the client's
  conversations, newest first). The stored "Intro Macro" template still names
  everyone — it is what the Templates picker inserts by hand.
- **Assistant phase 8 — every OS screen (5 Oct).** Fifteen more read-only
  tools (`tools-phase8.ts`): workspace_home, business_performance,
  data_consistency (runReconcileCheck, send:false), billing_cycles and
  client_success (Client Health views), campaign_kpis, attribution,
  offer_performance (removed 9 Oct with Copy & Offer), send_schedule, campaign_detail (these call the Analytics
  routes' own GET handlers — no session check inside them, no copy),
  onboarding_client (+ open payment links), find_agent (scraped agents),
  search_conversations (message text), reply_templates, recent_introductions.
  45 tools in all. Setup screens (stage/template editors, Settings) are left
  out on purpose. Probe: 15/15 new + 24/24 earlier questions right.
- **Portal links open straight on Welcome (5 Oct), standalone Master Inbox.**
  `/portal/<token>` is still the Recruiting Pipeline. The first PAGE LOAD of it
  each browser session now redirects to `/welcome` on the server (before any
  pipeline data is read); `/welcome` sets a session cookie
  `portal_welcomed_<token>` scoped to that portal (proxy.ts), after which the
  base URL opens the pipeline. In-portal navigation (RSC requests) is never
  redirected, so the pipeline stays reachable even without cookies. The old
  client-side `WelcomeRedirect` (sessionStorage) is gone. Unknown portals still
  404 with "Portal not found". `lib/portals/welcome.ts`. No URL changed.
- **Introductions from Nicole; teammate permissions (5 Oct, Eddy), both inbox
  apps.** Introduce and the agent's handover switch From to
  nicole.c@brokerstaffer.com's live mailbox for the conversation's platform
  (`intro-sender.ts`; override `MASTER_INBOX_INTRO_SENDER_EMAIL`). Her live
  one is EmailBison sender 1873 = channel 148aacc2 (daily limit 0 in
  EmailBison — replies have gone out fine). Her Instantly mailbox (dead since
  26 Sep) and EmailBison #611 (deleted) were marked `status=disconnected`;
  disconnected channels are hidden from From and refused on send. The From
  button shows the address (hundreds of mailboxes are named "Nicole
  Collins"). Permissions (`canSeePage`): Performance, Consistency, Assistant,
  Team access, Reply agent admin-only; Clients = account managers;
  Commissions = AMs + salespeople; inbox Settings for teammates = Labels,
  Templates (Personal removed 9 Oct), with creating clients and AI labeling refused by the
  server. Known and left: the "sync-external-intros" cron 401s — its feed on
  Client Health was removed in June.
- **Campaign Leads: every column sorts (2 Oct), both apps.** Analytics
  migration 094 (run by the user; file in the Analytics repo) adds sort keys
  `name`, `domain`, `sender_email`, `replies`/`positive`/`bounces`,
  `attr:<name>` (text) and `attrn:<name>` (amounts as numbers) to
  `analytics_campaign_lead_rows`, and p_sort/p_dir to
  `analytics_instantly_lead_rows` (dropped + recreated, same grants). It also
  fixed an old bug: pages came back re-sorted by last_sent_at, so any other
  sort was out of order within a page. Instantly rows now carry `name`.
  Verified on both production apps, every column, both directions.
- **Security and roles (2 Oct, Eddy — someone was let go who knew the admin
  password).** admin@outreachify.io has a new generated password: its hash is
  in os_users (wins at sign-in) AND in the os service's AUTH_USERS (the
  fallback), so the old one works nowhere on the OS. Everyone was logged out:
  every os_users token_version was bumped, and `SSO_SESSIONS_NOT_BEFORE`
  (ISO time, os service) makes bs-auth refuse any session minted before it —
  instantly, not after 30 minutes. Standalone apps that read the cookie still
  honour old cookies until they expire (≤30 min); their refresh comes back to
  the OS and is refused. Analytics and Client Health keep their OWN sign-in
  lists — not checked (their Railway tokens were rejected on 2 Oct).
  Roles (nav.ts `canSeePage`, viewer-roles.ts): Consistency is admin-only and
  sits under Admin; account managers lose Performance; salespeople lose
  Performance and Clients (both roles keep Clients). Typed URLs redirect Home
  and the Performance/Consistency APIs answer 403 (`pageGuard`). Home greets
  by the Team access name. Team access has Delete (invited people only; not
  self, not an Owner, not AUTH_USERS; salesperson records are kept).
- **Client profile fields and Stripe figures (1 Oct, Eddy).** Clients now has
  Sign up date, Website, Zillow profile, POC name, POC email (os_clients,
  **migration 0027**; `client-profile.ts`, read on their own so the list
  works before 0027), and Total spend + MRR in Billing. Sign up date shows
  the Stripe customer's created day unless one is entered ("· Stripe"
  marks the fallback). Total spend = successful charges less refunds; MRR =
  live, unpaused subscriptions normalized Stripe's way (30.4375-day month:
  $750/14 days = $1,630.58) — both match Stripe exactly for The Rafeh Group.
  Read by `stripe-summary.ts` (10-min cache) through
  `/api/workspace/clients/stripe-summary`, fetched AFTER the list so Stripe
  never slows it. Commissions: every column sorts.
- **Commissions rules changed (1 Oct, Eddy, before that day's payroll).**
  No more 70% Month 1 or 15%/25% residual. Every payment earns a flat rate
  of the amount after Stripe's fee (2.9% + $0.30 per charge): the
  salesperson 20% or 10% (one setting per salesperson, on their card;
  stored in `os_salespeople.residual_rate`, the old 15%/25% read as 20%),
  the account manager a fixed 5% ONLY from Month 2 (nothing on the first
  28 days of billing; `os_commission_reps` is no longer read).
  ACTIVE clients only — paused/churned/onboarding are neither listed nor
  paid (user decision, even when a payment was due). Someone with both roles
  (Eddy) is one card, `p:<email>`. New "Monthly (net)" column; the
  "How payouts are calculated" section is gone. Rules in `schedule.ts`
  (`stripeFee`, `netPer28`, `salespersonRate`), tested. Five active clients
  still say "Amy, Eddy" as account manager; "Amy" alone matches nobody, so
  they pay no account-manager commission until one is chosen.
- **The introduction is shown, and can be replaced (1 Oct, Eddy's ask).**
  Clients → a client → Introduce to now opens with "The introduction": the
  exact text the Introduce button and the reply agent send, lead fields shown
  as labelled chips, a Copy button, and **Use a custom intro** — paste the
  client's own wording (fields can be inserted), Save, or **Back to standard**.
  Stored in `os_clients.intro_override` (**migration 0026**). When set it
  wins everywhere: the Introduce button in both apps, the agent handover
  (an agent's own handover message still wins over it), and the stored
  "Intro Macro - <client>" template. The contacts still set the Cc. Rules in
  `intro-macro.ts` (`customIntro`, `introText`, `introReady`, tested); a
  custom intro alone makes a client "ready", so the "No intro template" chip
  goes away. Before 0026 runs every read falls back without the column and
  the custom button is disabled with that reason.
- **Known gap, not fixed:** Client Health counts only the Boston portal's
  introductions for P&E (30 vs 34 Boston + 12 Florida). The live Client
  Health sync is a separate service whose code is not in any repo here. A
  portal added with Add portal is not counted by it either.
- Also 1 Oct: Master Inbox Back now returns to the client list the thread
  was opened from (the list links dropped ?list/?f/?page/?q).

**Create a subscription from the OS — payment links (1 Oct).**
- For a client with no subscription, or a cancelled one, the record's
  Billing section offers **Create subscription**. Admins only.
- Enter the amount, then choose every 14 days, every 28 days or every
  month. Continue shows the price in words; confirming creates a Stripe Price
  and a Payment Link. The link can be paid once, and nothing is charged until
  the client pays.
- The record then shows the open link, with Copy link, Open, Check payment
  and Cancel link.
- When the client pays, Stripe creates the subscription. The OS finds the
  paid session and writes the customer and subscription to the record
  through `editClient`. That happens on Check payment, when the record's
  billing is read, and every 180s in the background (`instrumentation.ts`).
  Commissions and Pause/Resume then work for that client.
- **Guards:**
  - It refuses a client whose subscription is still live.
  - A client has one open link at a time.
  - If the database insert fails, the link is switched off in Stripe, so no
    payable, untracked link is left behind.
- Code: `lib/clients/payment-link-plan.ts` (pure, tested),
  `payment-links-stripe.ts` and `payment-links.ts`. The billing route
  handles `create_link` and `cancel_link`. Table `os_payment_links` is
  migration 0024, run 1 Oct.
- **Verified:**
  - Stripe test mode, end to end: the link was created, paid with the 4242
    card, and settled with the right amount and interval. The test objects
    were then removed.
  - Production Chrome, writes blocked: 7/7. Cain and Toll show the button.
    The confirmation reads "$750 every 14 days". The create request carried
    the right body and was blocked. The Keyes (collecting) does not offer it.
    No link was created.
- This is separate from Onboarding's payment-link step, which stays switched
  off. The client chose this option (a link to send) over the OS charging a
  card directly.

**Billing button, admin pages, and a full audit (30 Sep night).**
- **Pause billing / Resume billing** is on the client's record, under
  Billing (`lib/clients/billing-control.ts`, `/api/workspace/clients/billing`).
  - Admins only, for reading as well as changing.
  - It shows Stripe's live state: collecting or paused, the amount, and the
    next charge.
  - There is a confirmation step. Pause uses "void" and never cancels.
    Resume is refused for a cancelled subscription.
  - The subscription is always the one on the record.
- **Admin-only pages:**
  - Team access and Reply agent: admins only. The menu and the command
    palette now hide them from everyone else.
  - Assistant: admins, or anyone holding every tool.
  - Everything else under Workspace is open to anyone signed in. Commissions
    shows each person only their own.
- **Audit results:**
  - API and security: 57/57, run as the admin, Amy (account manager), Eddy
    (both roles) and Sankalp (no role). Every refused billing call left Stripe
    unchanged.
  - Performance, recomputed independently from the raw rows and raw Stripe
    invoices: matches exactly. Spotlight's Sep churn comes from the status
    history.
  - Chrome as the admin: 14/14. All 50 client records opened cleanly. The
    Pause billing confirmation was blocked, so nothing was charged.
  - Chrome as Amy: menu, Commissions scope, no billing control, and Team
    access refused.
  - 34/34 pages; consistency 50/50.
- **Fixed during the audit:**
  - Someone with no role saw a $0 "Account manager" card in Commissions.
  - Team access opened by a non-admin said only "Forbidden".

**Stripe links, round 2 — the client's answers (30 Sep).**
- Douglas Elliman Las Vegas → $250; Douglas Elliman Los Angeles → $500. One
  customer, two clients.
- Raintown → $750; JPAR Iron Horse → $500. Same card.
- Kelly + Co → its most recent subscription ($1,500/month, cancelled).
- Military Veteran → its subscription from 29 Apr (cancelled 13 May). The
  client says this client is churned, but the OS says paused, pending
  confirmation.
- Commissions now reads Stripe for 38/40. Cain and Toll have no subscription
  yet; the client asked whether one can be created from the OS. The
  Onboarding payment-link step exists but is switched off.

**Stripe links from the client's "Subscriptions" sheet (30 Sep).**
- All 51 rows were checked against Stripe. Every subscription belongs to the
  customer the sheet names.
- 7 were linked through the edit route:
  - 54 Realty (the "54 Realty LLC" subscription, the one still collecting).
  - The Wurst Team ("A Better Way").
  - For history, all cancelled: RE Home Group, Spotlight, Karp, Maltos and
    Rise Antelope.
- Commissions now reads 32 clients from Stripe.
- **Open, needs the user:**
  - Raintown has 2 active subscriptions ($750, and $500 labelled "(JPAR)" —
    is that JPAR Iron Horse's?).
  - Douglas Elliman Las Vegas has 2 active ($250 + $500 — is one Los
    Angeles?).
  - Kelly + Co has 3, all cancelled.
  - Cain, Toll and Military Veteran are not on the sheet.
- **Stripe billing is paused while the client is Active in the OS:** Oz
  Group, BHGRE Base Camp, Discover Phx Team, and The Wurst Team.
- The sheet also lists 5 cancelled clients who are not in the OS: Anderson
  RE, Polzl ×2, DiGiulio and Orland.

**Onboarding / churn dates and Performance (30 Sep, `821e2aa`, `2fe5388`).**
- **Migration 0023** adds `os_clients.onboarding_date` and `churn_date`.
  - Both are editable on the client's record.
  - The churn date is stamped when a status CHANGES to Churned (not on a
    re-save).
  - The onboarding date is stamped when a client is added through Add Client.
  - They are read on their own (`lib/clients/client-dates.ts`), so the
    record still loads before the migration.
  - Onboarding's own `orch_clients.onboarding_date` is the Calendly CALL
    time, which its booking alerts rely on. It is deliberately not written.
- **Performance** is rebuilt from the master record
  (`lib/workspace/performance-model.ts`, pure and tested):
  - Added: onboarding date, with start date as the fallback.
  - Churned: churn date.
  - Net.
  - Active at month end.
  - Revenue: paid Stripe invoices by month, from the 30 linked clients.
  - It is cached and warmed in instrumentation.
- **Commissions** stops accrual at a churn date entered on the record.
- **Data to enter:** 9 of the 10 churned clients have no churn date, and 5
  clients have no onboarding or start date.
- **Deployed 30 Sep, 23:45** after Railway resumed, together with the
  Play/Pause fix, the Stripe throttle and hiding Date added (`2d96a9e`).
  Standalone Client Health `web` was also deployed.
- **Verified on production:**
  - Performance shows revenue of $38,850 this month, plus churn, net and
    active at month end.
  - Commissions reads Stripe for all 29 linked clients.
  - 54 Realty's ▶ previews both paused campaigns, in the OS and the
    standalone app.
  - The dates are editable, and Date added is hidden.
  - 34/34 pages pass.

**Audit, 30 Sep (evening).**
- **Clean:**
  - Statuses agree 50/50 across all tools.
  - 0 coverage gaps, 200/200 links, 0 duplicates, 0 alias drift.
  - Every tool holds all 50 clients; its extra rows are named second portals
    or non-clients.
  - 34/34 open portals serve and match their status.
  - The sheet matches the master for status, salesperson, markets / MLS /
    area and brokerage on all 40 sheet clients. The 10 clients not on the
    sheet are exactly the churned ones.
  - 1,419 tests pass; 77 read APIs with 0 server errors.
- **Fixed during the audit:**
  - Play/Pause could not resume campaigns paused outside the toggle — Eddy's
    54 Realty report. Now ▶ offers them, after the same live preview. Changed
    in the OS and in standalone Client Health (`cf2284a`, shaurs).
  - Stripe reads for Commissions were rate-limited when fired all at once.
    They are now 4 at a time, with retries.
  - Railway paused all deploys on 30 Sep evening. Both of these fixes are
    committed and waiting on a retrying deploy.
- **Open, for the user:**
  - 7 clients still name two Account Managers (the user is fixing the data).
  - Eddy is "Eddy" on Team access but "Eddy Boccara" as a salesperson and in
    Onboarding, which shares one person row for both roles.
  - Commissions:
    - 11 clients have no Stripe link, so they earn $0. Stripe search
      candidates: Raintown (2 active subs); Douglas Elliman Real Estate (2
      active subs — LV / LA?); cancelled subs for Kelly + Co, LPT Military and
      RE Home Group; nothing for 54 Realty, JPAR or Wurst.
    - Month 1 is "the first 28 days" versus the spec's "first gross payment".
    - Both roles take 70% of month 1 by default.
    - Ryan and Scott are not invited yet.
  - Onboarding's Gmail connection is still `invalid_grant` (Eddy must
    reconnect). The Slack alert channel is unchosen. Client emails and payment
    links are still off.
  - Before switching off Client Health, point Master Inbox's
    `CLIENT_STATUS_URL` at the OS status feed.

**Speed (`e06c255`, `a1bec34`).** Measured on production
before and after, from India (network floor ~255ms a request):

| | before | after |
|---|---|---|
| Home, time to first byte | 0.9–2.0s | 0.27s |
| Clients (`/roster`) after a quiet spell | 12.6s | 0.27s |
| Rail click whose hover preload has landed | full round trip | ~30ms |
| Analytics KPI / series, asked again | 1.1–1.5s | ~2ms |

What changed, and why:
- **One cache per process, not one per bundle.** Next builds a module
  separately for the page render, the route handlers and
  `instrumentation.ts`. Each copy had its own module-level cache, so the boot
  warm-up filled a master client list that no page read. It also meant a
  route's `invalidate()` cleared only its own copy: an Onboarding stage move
  or a Client Health edit could show stale on reload.

  `ttlCache` now takes `shared: "<name>"`, which keeps the store on
  `globalThis`. The caches that are warmed or invalidated across bundles use
  it, as do the tool status snapshots (`status/store.ts`). **Any new cache
  that is warmed in `instrumentation.ts` or invalidated from a route must be
  `shared`.**
- **Nothing on the rail blocks a click.** The badge counts took ~2s, and the
  first click after each quiet minute waited on them. They and Home's overview
  are now served stale-while-refresh, and are kept warm every four minutes
  together with the tool probes.
- **Analytics repeat reads** (`kpis`, `timeseries`, `filters`,
  `infrastructure`) go through `lib/tools/analytics/cached-get.ts`. The cache
  lasts 60s and is keyed by every query parameter, so a filter change still
  reaches the database. Errors are never cached. A finished sync marks the
  answers out of date (`ttlCache.expire()`), so the next reader still gets an
  immediate answer.
- **Hovering a rail item preloads the whole screen** (`kind: "full"`). The
  preload is kept for 30s (`staleTimes.static` in `next.config.ts`); a clicked
  screen is never replayed.
- **Left as they are, on purpose:**
  - The inbox's thread query (~0.85s). It is the tool's own, ported verbatim
    with its corrections.
  - The Consistency audit (~4.8s). It is a live check.
  - The single 1.5 MB client script (376 KB gzipped). Every screen is imported
    by the catch-all page. Pages still paint in ~0.35s because they are
    server-rendered. Splitting it per screen is the next speed step.

---

## 0.11 What changed on 29 September

All deployed to `os`, verified on production, pushed (`25c453c`, `a005c4e`).

**Client Health — billing cycles replace the weekly target** (the standalone
app's "Health Dash Major Changes", ported per `shaurs/docs/HEALTH-DASH-MAJOR-CHANGES-OS-PORT.md`):

- `billing.ts` is copied byte-for-byte from the standalone app (`lib/billing.ts`),
  with its 16 tests. Keep it identical — `diff -q` the two after any edit.
- One billing snapshot per client drives Monthly, Intros / Billing, Last / Next
  Billing, Days Until, Status, the cards, the filters and the sorts. It is taken
  as of now for the current week, and as of Sunday 12:00 UTC for a past week.
- New on Weekly: Weekly Emails Sent, the "+N carried" badge (its popover shows
  target, delivered, carry and total required), a red row edge while carried
  intros are owed, a markets line, and Play/Pause next to the portal arrow.
  Left This Week and the weekly target are gone everywhere, including the
  Onboard and Edit dialogs; a new client stores its plan's default in the NOT
  NULL `weekly_target` column.
- **Play/Pause** — `/api/tools/client-health/clients/campaigns`:
  - who can use it: signed-in people only; a machine token gets 403;
  - how it decides: previews from live Instantly and Bison statuses, then
    re-plans when applied;
  - what it records: `toggle_paused_campaigns`, shared with the standalone app,
    and one `campaign_toggle_log` row per attempt;
  - what it never touches: client status, portal or billing.
- The OS sync now writes `clients.intro_dates`, as its own update. It is still
  off (`CLIENT_HEALTH_SYNC_ENABLED=0`); without this write, every billing figure
  would freeze on switch-over day.
- Fixed: in browsers east of UTC, "previous week" skipped a week, because the
  week key was parsed as local midnight.

**Verified:** in a real Chrome with an IST timezone against the UTC production
server, every non-GET request was blocked. The OS matched clients.brokerstaffer.com
with **0 differences** across 32 clients × 11 columns plus all 11 Status and
Performance cards, for this week and last week:

- Keyes: 7/16 and 7 / 8 due.
- Discover PHX: 3 / 2 due.
- Wagner: 0 / 2 due, At Risk.
- The Keyes toggle preview is identical in both apps: 2 to pause, 7 left alone.
  Nothing was paused: the held list is empty, the log is empty, and both
  campaigns are still running.
- The carry badge was checked locally with `CARRY_FORWARD_START` moved back,
  then reverted: 36 badges, 15 red edges, and the popover stays on screen.
- There were no hydration errors.

**One look across the OS** (the client's review: "every page has its own UI"):

- Every screen opens with the same header: a title, one line of context, and
  actions on the right.
- Every screen uses the same stat tiles, panels, tables and tabs
  (`src/app/ds.css`, `src/components/ds`).
- Client Health and Client Success were rebuilt on these components.
- Analytics, Agent Search and Home keep their markup; their older classes are
  restyled to the same tokens (the "MOCKUP ALIGNMENT" block in `ds.css`).
- Analytics keeps its view tabs, now drawn as underline tabs under a page header.

**Checks:** 1,380 unit tests pass and 34/34 pages pass on production.

**Traps learned:**
- `position: fixed` inside an OS screen is relative to the screen container,
  which has a transform — not to the viewport. Portal popovers to `<body>`.
- Never build a date from `` `${key}T00:00:00` `` — that is local midnight.

---

## 0.12 What changed on 28 September

All deployed to `os`, verified on production, pushed (`1e66caa` … `b8cce7c`).

- **§8 views** — all five tool views carry the document's fields; new
  Database view; see §8.
- **One editor per field** — people, MLS, aliases, status, delete; see §13.
- **Stripe at onboarding** — optional field in the Onboard dialog, verified.
- **Analytics campaign owners** — the Database's answer offered in the
  unassigned queue; disagreements listed.
- **MLS boards** — the Markets MLS field offers the Database's 54 boards by code.
- **Daily check on Home** — see §16.

**Verification:** 1,306 unit tests; workflow tests on production with throwaway
clients, each deleted everywhere and swept (people 21/21, MLS 13/13, one-editor
16/16); 19 UI control checks; the five views; 34/34 pages; 77 read APIs with 0
server errors; 37/37 open customer portals serving their page.

**Found, not changed (needs a person):**
- Discover PHX — paused in Client Health since today, active in the OS and every
  other tool. Same client as the open billing question.
- `/inbox` (All Email) — an intermittent hydration error (~1 load in 3 on
  production, 0 in 12 locally); React recovers by re-rendering. In untouched
  Master Inbox code; not yet located.
- Master Inbox and Analytics Add Client buttons inside the OS — see §2.

---

## 0.13 Switching off Analytics, Client Health and Onboarding

**Stay live:** Master Inbox (its app serves every customer portal) and the
Database app. **To be switched off once the OS is complete:** Analytics, Client
Health, Onboarding. State on 28 September:

**Done — the OS no longer needs their servers** (`a6c75a6`). Every status
change, edit, delete, onboarding leg, campaign pause, overview figure and
consistency reader now works on the tools' databases directly. The OS mints no
session for any of the three apps. Home's status cards switch to a database
check and an OS link by themselves once a tool's `*_URL` variable is removed
(`Connector.inOs`), and nothing is embedded from a standalone app: every
destination is an OS screen.

**Done — the OS's copies of their background logic match theirs:**

| Tool | Parity | Runs in the OS today? |
|---|---|---|
| Analytics | sync jobs and routes swept line by line against Campaign-tool @ `68ed3cb`; ported confirm-gone, the Instantly 404 fix, the deleted-campaign queue filter, Instantly copy-sequence (`b8e7ec7`). Remaining differences are intentional OS fixes | **yes** — `ANALYTICS_ENABLE_SCHEDULER=1`, alongside the tool's own `analytics-cron` (same code, same database) |
| Client Health | sync brought level with shaurs `6837ce6` — per-source weekly columns, paged reads, skip-on-unreadable, aliases, Corofy retry (`8f97bfb`) | **no** — `CLIENT_HEALTH_SYNC_ENABLED=0`, and the manual Sync button now refuses while it is off. Two syncs interleaving caused the 17 Sep outage |
| Onboarding | orchestrator steps, webhooks and crons ported (15 Sep) | **no** since 9 Oct — `ONBOARDING_CRON_ENABLED` and `ONBOARDING_CRON_SECRET` deleted with the section (§0.8). Webhook receivers still live |

**Switch-off order, per tool — never run two copies of a sync at once:**

1. **Analytics:** stop the `analytics-cron` Railway service → confirm the OS's
   runs keep `sync_state` green for a day → remove `ANALYTICS_URL` from `os` →
   stop `analytics-web`.
2. **Client Health:** stop the Health Dashboard `sync-worker` **and** `web`
   (both run the sync) between cycles (`sync_runs` shows nothing in flight) →
   set `CLIENT_HEALTH_SYNC_ENABLED=1` on `os` → watch two cycles: every weekly
   row keeps total = instantly + bison → remove `CLIENT_HEALTH_URL`.
3. **Onboarding — needs people first:**
   - **Gmail is disconnected in the OS** (`invalid_grant` for
     eddy@brokerstaffer.com). Eddy reconnects at Onboarding → Settings →
     Connect; until then the OS cannot poll client replies.
   - **The seven client emails and the Stripe payment link are switched off in
     the OS** by decision (`step-run.ts`, 501). If the standalone orchestrator
     sends them today, switching it off stops them until someone enables them
     in the OS.
   - **Third-party webhooks still point at the old orchestrator** — Typeform,
     Stripe, Calendly, EmailBison and the Master Inbox intro hook. Re-point each
     to `https://os.brokerstaffer.com/api/tools/onboarding/webhooks/…` (the OS
     receivers are live and their secrets are set) and remove the old ones in
     the same sitting, or events arrive twice.
   - Then remove `ONBOARDING_URL` and stop `orchestrator`.

**Open, not blocking a switch-off:** an intermittent hydration error on the
OS's Master Inbox list screens (~1 load in 3 on production; React recovers by
re-rendering). Narrowed by diffing server HTML against the hydrated page: not a
date, not the folder icons (they change after load by design); the development
build shows the component tree above the tab bar differing between server and
client. Untouched Master Inbox code.

---

## 1. The estate

### 1.1 Repositories — every link your team needs

**Everything now lives in the `NextHire-Solutions` GitHub org.** The old
`brokerstaffer` org no longer lists these repos; git still pushes through the
redirect and prints *"This repository moved"*, which is harmless.

| Repo | Link | Runs as | Cloned on this machine |
|---|---|---|---|
| **OS** | https://github.com/NextHire-Solutions/OS | `os.brokerstaffer.com` | `~/Desktop/Code/brokerstaffer-os` |
| **Masterinbox** | https://github.com/NextHire-Solutions/Masterinbox | `inbox.` + `portal.brokerstaffer.com` | `~/Desktop/Code/Corofy/Master Inbox` |
| **Campaign-tool** | https://github.com/NextHire-Solutions/Campaign-tool | `analytics.brokerstaffer.com` | `~/Desktop/Code/Corofy/Analytics Dashboard` |
| **Databaseproject** | https://github.com/NextHire-Solutions/Databaseproject | Database `web` service | `~/Desktop/Code/Corofy/Database` |
| **Scrapper** | https://github.com/NextHire-Solutions/Scrapper | `search.brokerstaffer.com` (agent-search) | not cloned |
| **Shaurs** | https://github.com/NextHire-Solutions/Shaurs | — | `~/Desktop/Code/Corofy/shaurs` |

> **Two repos are not accounted for above: Client Health and the Onboarding
> orchestrator.** Both are deployed and running, neither is cloned on this
> machine, and because no Railway service is GitHub-linked (see §2) the platform
> cannot tell you where their source lives either. **Ask the current owner for
> those two repository URLs before the handover completes** — without them, two
> live services have no reachable source.

> **All six repos are PUBLIC.** Verified 25 Sep. Nothing secret is committed in
> any of them — no `.env` file has ever been added to any repo's history, and
> the only matches for key-shaped strings are prefix checks
> (`key.startsWith("sk_live_")`) and test fixtures. So this is an intellectual
> property question, not a credential leak. It is still very likely unintended
> for a client operations platform: consider switching them to private.
> **Changing visibility does not require rotating any token.**

### 1.2 Live URLs

| Tool | URL |
|---|---|
| **BrokerStaffer OS** | https://os.brokerstaffer.com |
| Master Inbox | https://inbox.brokerstaffer.com |
| Client portals (customer-facing) | `https://portal.brokerstaffer.com/<token>` |
| Client Health | https://clients.brokerstaffer.com |
| Campaign Analytics | https://analytics.brokerstaffer.com |
| Onboarding | https://onboarding.brokerstaffer.com |
| Agent Search | https://search.brokerstaffer.com |
| Database app | https://web-production-34f4a.up.railway.app |
| Reply agent sandbox | https://sandbox-production-774c.up.railway.app |

### 1.3 Railway projects — dashboard links

Open any of these at `https://railway.app/project/<id>`.

| Project | Services | Project ID |
|---|---|---|
| **OS** | `os`, `mockup`, `graceful-purpose` | `dc38dde7-1233-4f24-a77a-44252e5199bd` |
| **Masterinbox + Client Portals** | `alluring-ambition`, `loopmessage-notifier` | `d9b691c5-6ade-47fa-a29e-af2f973b2558` |
| **Analytics Dashboard** | `analytics-web`, `analytics-cron` | `57444d94-d18f-4813-ba4a-f20451d6edb0` |
| **Health Dashboard** | `web`, `sync-worker` | `fb1fcda3-0fcf-4df4-8e93-15cbed90ed31` |
| **adorable-truth** (Onboarding) | `orchestrator`, `appealing-reprieve` | `fa436326-2dec-4404-aed4-cd606597c1c8` |
| **peaceful-purpose** (Agent Search) | `agent-search` | `0e42a605-7beb-4aef-98e9-1e3d0926c678` |
| **Database** | `web`, `enrich-worker`, `bison-cron`, `feisty-imagination` | `91332c4a-aa85-4709-84f2-8225e2e97c5b` |
| **Corofy Reply Agent Testing** | `sandbox` | `4d027a6c-ce87-4ef6-ba4c-83cf84f516d6` |

Note the Master Inbox service is called **`alluring-ambition`**, not anything
recognisable — Railway's generated name was never changed.

### 1.4 What to give a new team member

1. **GitHub** — membership of the `NextHire-Solutions` org (all six repos).
2. **Railway** — access to the eight projects above. Project *tokens* are
   per-project and cannot see each other, so give dashboard access rather than
   handing tokens around.
3. **Supabase** — four databases: Master Inbox's (which also holds every
   `os_*` table), Client Health's, Analytics', and the Database app's Postgres.
4. **BrokerStaffer OS login** — created in the OS itself at **Admin → Team
   access**. It shows a one-time password; it is never emailed, and the person
   changes it at `/account`. Grant the tools they need — the Owner always has
   all five.
5. **The `.env.local` files.** These are not in git (correctly). Copy them from
   the current machine, or pull each value from the Railway dashboard. `.env.example`
   in the OS repo lists and explains every variable.

### 1.5 Deployment state, 25 September 2026

| Service | Newest deployment | Note |
|---|---|---|
| OS / `os` | `904d3a77` · 25 Sep 12:09 | current |
| Analytics / `analytics-web` | `fa946db1` · 24 Sep 23:28 | current |
| Analytics / `analytics-cron` | `492b021d` · 24 Sep 23:43 | current |
| Client Health / `web` | `cd6153df` · 24 Sep 04:07 | current |
| Client Health / `sync-worker` | `5175db98` · 24 Sep 23:50 | current |
| Onboarding / `orchestrator` | `1d1eb000` · 3 Sep 23:25 | untouched since Sept 3 |
| **Database / `web`** | `85a45464` · 26 Sep 22:40 | current — the two commits are live and switched on |
| Database / `bison-cron` | `0f336b46` · 17 Sep 21:13 | `0 */6 * * *` |
| Database / `enrich-worker` | `fd0b5550` · 9 Sep 20:11 | |
| Agent Search / `agent-search` | `baf448b4` · 25 Sep 02:02 | serving; two FAILED builds sit above it in the list — see below |

> **Agent Search shows two FAILED deployments (25 Sep, 03:13 and 11:05).**
> They are harmless and they are mine: I deployed the wrong repository to that
> service while tracing which app served `search.brokerstaffer.com`. A failed
> build never replaces a running one, so `baf448b4` kept serving throughout and
> the site has been up the whole time (verified again 26 Sep: `/` and
> `/api/status` both 200). Leave them; they are history, not a fault.

#### Source state — everything is committed and pushed

Checked 25 Sep. Every repository on this machine is clean and level with
`origin/main`: nothing uncommitted, nothing unpushed.

| Repo | vs origin/main | Working tree | Newest commit |
|---|---|---|---|
| OS | level | clean | `4e74225` the handover document |
| Master Inbox | level | clean | `46ad797` |
| Analytics Dashboard | level | clean | `68ed3cb` the campaigns cache-key fix |
| Database | level | clean* | `ad78784` the Client status column |

\* one untracked file, `supabase/migrations/0089_location_exclude_antijoin.sql`,
which is **deliberately** untracked — see §2.4.

> **Pushed is not deployed.** Because nothing is GitHub-linked, the work above
> reaches GitHub but not the running services — every deploy is a deliberate
> `railway up`. As of 26 September everything committed is also deployed: the
> OS, Analytics, and the Database app (§6.1). Keep checking after a push, not
> assuming.

### 1.6 Credentials

Railway project tokens live in **two** stores and **neither is complete**:

| Store | Holds |
|---|---|
| `~/.brokerstaffer/railway.env` (chmod 600) | OS, Master Inbox, Analytics, Client Health, Sandbox, **Database**, plus `SERVICE_*` ids |
| `brokerstaffer-os/.env.local` | OS, Analytics, Client Health, **Onboarding**, **Agent Search** |

The two stores can hold **different values for the same project, and one can be
dead**. On 25 Sep the store's `RAILWAY_TOKEN_OS` was rejected
(`Invalid RAILWAY_TOKEN`) while `.env.local` held a working one. Compare by hash
before concluding anything. When a Railway command says **"Not signed in."**,
suspect the token, not the CLI.

App secrets (Supabase service keys, provider API keys) live in each repo's
`.env.local`. **Never print a secret value.** Copy Railway variables by name.

---

## 2. Deploying anything

### 2.1 The command

```bash
set -a; . ~/.brokerstaffer/railway.env; set +a     # or the OS repo's .env.local
cd "<repo>"
RAILWAY_TOKEN=$RAILWAY_TOKEN_<PROJECT> railway up --service <service> --ci
```

### 2.2 Three traps, all of which have bitten

**Trap 1 — pushing to `main` deploys NOTHING, anywhere in this estate.**

Checked service by service on 25 Sep across all eight projects: **not one
service is GitHub-linked.** Every deployment of every service — the OS, Master
Inbox, Analytics, Client Health, Onboarding, Agent Search, the Database app —
is a `railway up` CLI upload.

Two consequences, and the second is the dangerous one:

* A green push means nothing. The service keeps serving whatever was last
  uploaded. Always run `railway deployment list --service <s>` after a push.
* **The running image came off somebody's laptop**, so it may contain work that
  was never committed. Before you deploy over a service you did not deploy
  yourself, ask whoever last shipped it whether everything is pushed.

**Trap 2 — `railway up` uploads the WORKING DIRECTORY, not the commit.**
Check `git status` is clean and
`git rev-list --left-right --count origin/main...HEAD` is `0 0` first, or you
ship something other than what you pushed.

Do **not** use `railway redeploy` to ship a new commit — it redeploys the
*latest existing* deployment, which is the old code.

**Trap 3 — Railway builds fail spuriously.** On 25 Sep two OS builds were marked
FAILED while their own logs showed the image compiled, exported and pushed; a
plain retry succeeded. Before debugging your code, run `npm run build` locally;
if that is clean, retry the deploy once.

### 2.3 Health after deploying

`/` returns **307** (redirect to login) and `/login` returns **200**. An API
route answering **401** is correct, not a failure.

```bash
for p in / /login /consistency /clients /roster; do
  printf '%-14s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code}' https://os.brokerstaffer.com$p)"
done
```

### 2.4 Repo-specific notes

* **`Corofy/Database`** — `.railwayignore` excludes `.next`, `node_modules`,
  `.git`, `.env.local`, so stale local build output never ships. Local
  `tsc --noEmit` reports errors in `.next/types/routes.d 2.ts`, a macOS
  duplicate of a *generated* file — read past it, it is not source.
  `supabase/migrations/0089_location_exclude_antijoin.sql` is **deliberately
  untracked** (superseded by `0091`); commit `16bae22` is literally
  *"Untrack 0089 again — it was swept in by `git add -A`"*. **Never
  `git add -A` in that repo.**
* **A deploy never runs migrations** anywhere in this estate. Migrations are
  applied by hand.

---

## 3. The OS itself

### 3.1 Scale

| | |
|---|---|
| Source files | 909 `.ts`/`.tsx` |
| Lines of source | 152,185 |
| Test files | 103 |
| Tests | **1,131, all passing** |
| API routes | 217 |
| Migrations | 15 |

Test runner is **Node's built-in** (`node --test`) with type-stripping, so
TypeScript-only syntax that cannot be stripped is banned: no `enum`, no
constructor parameter properties, no `namespace`. `npm test`, `npm run typecheck`.
`eslint` is declared but not installed locally — typecheck and tests are the
real gates.

### 3.2 Routing and the shell

Everything renders through one catch-all: `src/app/[[...slug]]/page.tsx`.
**Every screen is mounted on every request** — the shell keeps them all alive so
switching is instant and costs no round trip (`workspace.tsx` navigates with
`pushState`).

> **Consequence you must respect:** a screen cannot assume the URL belongs to
> it. `ThreadDetail` once treated *any* UUID in the third segment as a thread
> id, so `/inbox/portals/<clientId>` handed a client id to `loadThreadDetail`,
> which called `notFound()` — and because it renders on every request, that
> 404'd the entire page including the portal screen that was meant to show.
> Guard on "is this URL actually mine?", never on shape alone.

The navigation tree is `src/lib/workspace/nav.ts` — one rail replacing each
tool's own navigation:

* **Workspace** — Home, Performance, Clients (`/roster`), Consistency
* **Products** — Master Inbox (6 leaves), Client Health (3), Campaign Analytics
  (8), Onboarding (4), Agent Search (5)
* **Admin** — Assistant, Team access, Reply agent

A leaf is a *destination*. Tabs that filter what you are already looking at stay
inside the tool. `verified: true` means the path was confirmed against the
running app rather than guessed.

The tool's own hostname never appears in the address bar.

### 3.3 Authentication

`src/proxy.ts` (Next 16 renamed middleware to `proxy`; same Edge execution
model) runs before every matched request and verifies the `bs_sso` cookie —
the same token every other BrokerStaffer app verifies. The OS issues it.

Three escape hatches, and the distinction between the last two has already
caused a production-only 401:

| Set | Auth | Why separate |
|---|---|---|
| public paths | none | `/login`, `/api/health` — Railway's healthcheck has no credential |
| `TOKEN_ROUTES` | `x-admin-token` **header** | server-to-server, e.g. the status feed Master Inbox reads |
| `CRON_BEARER_ROUTES` | `Authorization: Bearer` | cron |

> `TOKEN_ROUTES` matches on the **header**, not just the path. Listing a bearer
> route there means the check never matches and the caller gets a 401 from the
> proxy *before its own gate runs*. That is exactly what happened to the
> consistency check in production while every local test passed.

Renewal is **not** done in the proxy — the Edge has no access to the grant
store, and reissuing from stale claims would defeat the 30-minute revocation
window. The client posts to `/api/auth/refresh`, which does have the store.

Tools are `"inbox" | "clients" | "analytics" | "search" | "onboarding"`
(`src/lib/bs-auth.ts`). Grants live in `os_tool_grants`; users in `os_users`.
The Owner always has every tool. Invites show a one-time password and are never
emailed; everyone changes it at `/account`.

### 3.4 How the OS reaches the tools

Two different mechanisms, and the difference matters:

**(a) Connectors** — `src/lib/connectors/` — for status/health cards.
Five: `master-inbox`, `client-health`, `analytics`, `scraper`, `onboarding`.
The Database connector was **deleted rather than left dormant**: a dormant
connector is a file nobody runs, nobody tests and nobody notices rotting.

**(b) Direct database reads** — for the re-implemented screens. The OS holds
each tool's Supabase service key and reads the tool's own tables, then renders
its own UI. `src/lib/tools/{master-inbox,client-health,analytics,onboarding,agent-search}/`.

The OS's own tables live **inside Master Inbox's database**, reached through a
separate client (`src/lib/clients/os-db.ts`) from the read-only one used for
Master Inbox's tables. That separation is deliberate and load-bearing:

> Master Inbox's tables carry triggers that reach the outside world.
> `client_pipeline_intro_label_trigger` creates a pipeline row when a thread is
> labelled, and **that row appears in a customer's live portal**. The triggers
> fire for whoever writes, but the columns they depend on are set correctly only
> by the code that knows about them — so writes go through Master Inbox's own
> API, where its validation lives. `os_clients` and friends are different: new
> tables, no triggers, owned by the workspace. `src/lib/clients/os-tables.ts`
> enforces the allowlist so a client that can write our tables cannot write
> Master Inbox's forty.

**Portal writes (team / agents / DNC) go through the portal's own API**, never
straight to the table, because `enforceBlocklist()` must run first — it blocks
on Instantly and EmailBison *before* the row is written with its push flags.

### 3.5 Background work

The OS has **no Railway cron service**. Every absorbed schedule runs in-process,
started once per Node process from `src/instrumentation.ts`:

| Scheduler | Gate |
|---|---|
| Analytics sync | `ANALYTICS_ENABLE_SCHEDULER` |
| Client Health sync | `CLIENT_HEALTH_SYNC_ENABLED=1` |
| Master Inbox cron | `MASTER_INBOX_CRON_ENABLED` |
| Onboarding | `ONBOARDING_CRON_ENABLED` — **deleted 9 Oct (off)** |
| **Reconcile / drift check** | `OS_RECONCILE_ALERT_ENABLED=1` — **currently OFF** |

They start at boot rather than lazily on first request because a lazy scheduler
does nothing until somebody opens the right screen after a deploy, and overnight
nobody does. Starting here means a deploy at 05:59 still fires the 06:00 slot.

Each uses the same shape: a `Symbol.for` process-wide slot, `setInterval`,
`timer.unref()` so the ticker never holds the process open, and an idempotent
`ensure*()`. Decisions are slot-based ("has anything run in this slot?"), not
"N minutes since last run", so cadence does not drift by each run's duration.

`instrumentation.ts` also warms one cache at boot: Open Responses walks every
open thread's labels and last message — 12–13 seconds, paid on every deploy's
first visit. It is computed 5 s after boot for every workspace, fire-and-forget.

### 3.6 Data model — the OS's own tables

| Migration | Adds |
|---|---|
| `0001` | `side_effect_outbox` — Master Inbox introduction side effects |
| `0002` | **`os_clients`** — the one client list, plus per-tool onboarding record |
| `0003` | `os_tool_grants` — Team access actually grants access |
| `0004` | `os_users` — invites |
| `0005`, `0007` | `os_client_contacts` — who an introduction is addressed to (up to three) |
| `0006` | reply intelligence — what the reply agent knows and learns |
| `0008` | draft verdict upsertable |
| `0009` | reply agent operating modes |
| `0010` | `v_reply_agent_stats` |
| `0011` | `os_client_aliases`, `os_assistant_chats`, `os_assistant_messages` |
| `0012` | **client lifecycle** — the spec's four statuses + `os_client_status_history` |
| `0013` | retire `prospect`, the old spelling of `onboarding` |
| `0014` | **`os_client_tool_exceptions`** — §17's intentional exceptions |
| `0015` | the six master-record fields that were recorded nowhere |

Key columns on `os_clients`: `name`, `status`, `aliases`, `slug`,
`mi_client_id`, `ch_client_id`, `an_client_id`, `orch_client_id`, plus the §6
fields `market`, `mls`, `area`, `sender_name`, `salesperson`, `account_manager`,
`brokerage`, `timezone`, and three contact triplets.

`0014`'s reason column is `NOT NULL CHECK (btrim(reason) <> '')` — an exception
with no reason is indistinguishable from the forgetfulness the table exists to
rule out, so the database refuses it rather than storing a blank that looks
intentional on screen.

> **Migration discipline:** expand/contract. `0012` added the status column and
> backfilled; `0013` tightened only after every writer had been deployed. Adding
> a constraint in the same migration that adds the column will lock out the
> running app.

---

## 4. Every page in the OS

There are **34 destinations in the rail**, plus detail screens reached from
them, plus 8 Master Inbox settings tabs. Every screen is server-rendered from
the same data the API serves, so the first paint already carries real numbers.

**Every screen below is mounted on every request** (§3.2). All screen source is
under `src/components/screens/`.

### 4.1 Workspace — the four screens the OS itself owns

These are the only screens that are *not* a port of an existing tool. They are
the architecture document made visible.

| Page | Route | What it does | File |
|---|---|---|---|
| **Home** | `/` | Tool cards with live numbers, read from the same status store the API serves — useful before any JavaScript runs. Headline card summarises the estate. | `home.tsx`, `overview-card.tsx` |
| **Performance › Overview** | `/performance` | Client base, plans and movement (Added, Churned, **Paused**, Net, Active, Revenue by month). Greys out clients who are not contributing, by design. | `performance.tsx` |
| **Performance › Billing Calendar** | `/performance/billing` | Every live subscription's charges in the next 30 days (9 Oct: its own page) | `performance.tsx` (`BillingCalendarScreen`) |
| **Clients** (the roster) | `/roster` | **The spine of the whole project.** One row per client; the columns are what each tool knows about them. Status, plan, billing interval and next billing date, links to each tool's row. Add / Edit / Delete / Onboard / People all hang off it. | `clients.tsx` |
| **Consistency** | `/consistency` | §16 made visible. Opens with **Client counts** — why each tool's total is not 52, as arithmetic that must balance — then status conflicts, coverage gaps with written reasons, duplicates, broken links, alias drift. **Designed to be boring**: it should say "all explained" almost always. | `discrepancies.tsx` |

Sub-screens of the roster:

| Panel | What it does | File |
|---|---|---|
| Edit client | Every master-record field (§6), with `Intl`-validated timezone and name suggestions drawn from values already in use | `clients-edit.tsx` |
| Onboard client | The form, and **the plan it produces** — you see what will be created in each tool before anything is written | `clients-onboard.tsx` |
| Delete client | Guarded; deletion is rare and never the answer to churn | `clients-delete.tsx` |
| **People** | A client's team, agents and do-not-contact list, **shown and edited here** — §23's "open one system and know their team". Two-way: writes go through the portal's own API so `enforceBlocklist()` runs first | `clients-people.tsx` |

> Consistency was routed here until a refactor on 11 Sep dropped the import, and
> the screen was unreachable for weeks — including the status-conflict, coverage
> and link-integrity checks added to it later. **A screen nobody can open cannot
> report anything.** It is back in the rail; keep it there.

### 4.2 Master Inbox — 5 rail destinations + 1 detail screen + settings tabs; Client Portals beside it

The tool's own navigation was an icon rail plus a sidebar plus a second settings
sidebar. It collapses into five rail entries. **Client Portals is its own
product since 13 Oct (§0.5)** — own menu section, own grant; it is listed here
because its screens and routes still live in the Master Inbox folders.

| Page | Path | What it does | File |
|---|---|---|---|
| All Email | `/inbox/all-email` | The conversation list, with unread badge | `master-inbox/full-inbox.tsx` |
| Reminders | `/reminders` | The tool's own page — **replaced a hand-written screen that listed reminders and could not dismiss them** | `master-inbox/reminders.tsx` |
| Archive | `/inbox/archive` | Archived conversations | (full-inbox view) |
| Trash | `/inbox/trash` | Third folder; without this entry a trashed conversation could only be found by typing the URL | (full-inbox view) |
| **Client Portals** (own product) | `/portals` | The admin table of portals: link, Live, SMS, and — for admins — delete (§0.5). The portals themselves live on `portal.brokerstaffer.com` and are deliberately outside the workspace | `master-inbox/portals.tsx` |
| Settings | `/settings/clients` | Eight pages behind the tool's own sub-navigation | `master-inbox/settings.tsx` |

Detail screens (no rail entry):

* **Thread detail** — one conversation, ported line-for-line. This is where the
  Introduce macro and the reply agent's drafts appear. `master-inbox/thread-detail.tsx`
* **Portal detail** — the staff drill-down for one client's portal, at
  `/portals/<id>`. `master-inbox/portal-detail.tsx`

Settings tabs (`master-inbox/settings-tabs/`): `labels`, `templates`,
`ai-labeling` (admin-only), plus `webhooks` (not offered). Members, Personal,
Clients and Reply Agents were removed on 9 Oct — §0.8 says where the last two
went.
**Webhooks is built but not offered in the strip, at the user's request** — the
component and its route still exist.

*Leads* was removed at the user's request: `/roster` is the roster now. Its
route still resolves, so an old bookmark degrades to All Email rather than 404s.

### 4.3 Client Health — 2 destinations

In the live tool these are states of one page with **no URL of their
own**. Here each is a real address, which is what lets the rail link straight to
Delivery and the back button work. (Renamed 9 Oct: Weekly → Overview,
Bi-Weekly → Delivery; Client Success removed — §0.8.)

| Page | Path | Question it answers | File |
|---|---|---|---|
| **Overview** (was Weekly) | `/clients` | Are clients on pace for their billing cycle? One billing snapshot per client (`billing.ts`): Monthly (28-day period), Intros / Billing (delivered / due, carry included), carry badge, Play/Pause; 24 summary cards | `client-health/weekly.tsx` |
| **Delivery** (was Bi-Weekly) | `/clients/biweekly` | **Who bills next, and are they owed introductions when it happens?** | `client-health/biweekly.tsx` |

Shared: `filter-bar.tsx` (one `visible` list feeds both, because the tool
shares it), `toolbar.tsx` (the page header: ← / This Week / →, + Add on Clients page, Sync now),
`billing-cells.tsx` (carry badge, Intros / Billing, Monthly — shared by Weekly and Bi-Weekly),
`campaign-toggle-dialog.tsx` (Play/Pause preview → confirm → per-campaign results),
`summary-cards.tsx`, `client-modal.tsx` (every field the tool's modal has, plus
a read-only **"Also known as"** showing campaign aliases), `campaigns-popup.tsx`
(every campaign linked to a client — the Weekly row only shows what is
*running*, which is the tool's spec), `sync-button.tsx`, `sync-scheduler.tsx`,
`frame.tsx`, `dialog.tsx`, `toast.tsx`.

### 4.4 Campaign Analytics and Campaign Management — 4 + 3 destinations + campaign detail

Two rail sections of ONE tool since 9 Oct (§0.8): Campaign, Volume,
Infrastructure and Attribution under **Campaign Analytics**; Campaigns,
Schedule and Clients (and its Client view) under **Campaign Management**.

| Page | Path | What it shows | File |
|---|---|---|---|
| Campaign | `/analytics/campaign` | KPI band over a segmented control | `analytics/campaign.tsx` |
| Volume | `/analytics/volume` | How much the estate can send, and where what goes | `analytics/volume.tsx` |
| Infrastructure | `/analytics/infrastructure` | The sending estate, lifetime | `analytics/infrastructure.tsx` |
| Attribution | `/analytics/attribution` | What the sending actually produced | `analytics/attribution.tsx` |
| Campaigns | `/analytics/campaigns` | Every campaign on both platforms | `analytics/campaigns.tsx` |
| Schedule | `/analytics/schedule` | What goes out next — a different question from "how did it do" | `analytics/schedule.tsx` |
| **Clients** | `/analytics/clients` | **The most consequential screen in the product to get wrong** — it is where campaigns are attributed to clients | `analytics/clients.tsx` |

**Campaign detail** (`analytics/campaign-detail.tsx`) has **no nav destination**
— it is the drill-down from Campaigns. It carries the write-heavy features:

`sequence-editor.tsx`, `copy-sequence-dialog.tsx`, `push-sequence-dialog.tsx`,
`bulk-deploy.tsx`, `fan-out-dialog.tsx` (one campaign per client),
`re-campaign-dialog.tsx` (duplicate and load with the people who never
answered), `assign-inboxes-dialog.tsx`, `remove-leads-dialog.tsx`,
`campaign-leads.tsx`, `email-panel.tsx`, `copy-tags-panel.tsx` (inside the
sequence editor; the campaign page's Copy & Offer tab was removed 9 Oct).

Two notes for whoever works here:

* `chart.tsx` draws the time series **as hand-written SVG** — the tool uses
  Recharts, the workspace has no charting library.
* `staleness-strip.tsx` exists because every number on these screens is a
  **cached copy** of EmailBison and Instantly. Always show how old it is.
* `filters.tsx` is the one place this port deliberately deviates from the tool.

### 4.5 Onboarding — removed 9 Oct

The section and its screens were removed (§0.8, Release 4). Its webhook
receivers and shared library stay and are live.

### 4.6 Agent Search — 4 destinations

| Page | What it does | File |
|---|---|---|
| Search | The tool's main card plus its three result panels | `agent-search/search.tsx` |
| Courted accounts | Add a login, choose what to import, start the sweep | `agent-search/accounts.tsx` |
| MLS monitor | Which MLSs each Courted account can see, and what changed | `agent-search/mls.tsx` |
| Import Profile URLs | The F1 enrichment flow — paste a Google Sheet or CSV of Zillow / Realtor profile URLs | `agent-search/import.tsx` |

### 4.7 Admin — 3 destinations

| Page | Route | What it does | File |
|---|---|---|---|
| **Assistant** | `/assistant` | Cross-product assistant with stored chats; can answer questions across all tools | `assistant.tsx`, `assistant-markdown.tsx` |
| **Team access** | `/admin/team` | Who may open which tool. Backed by `os_users` + `os_tool_grants`; invites show a one-time password and are never emailed | `team-access.tsx` |
| **Reply agent** | `/reply-agent` | What the agent knows, whether it is working, and its configuration — modes, clients, questions, handover, schedule — plus the agents themselves (create, delete, model, API key, prompt, tone; moved from inbox Settings on 9 Oct) | `reply-agent.tsx`, `reply-agent-config.tsx`, `master-inbox/settings/reply-agents-manager.tsx` |

### 4.8 Account and Login

| Page | Route | What it does |
|---|---|---|
| Account | `/account` | The one screen about the signed-in person, not the business. Today: their password. |
| Login | `/login` | Issues the `bs_sso` cookie every other BrokerStaffer app verifies. Public. |

### 4.9 What is deliberately NOT in the OS

* **The individual client portals** (`portal.brokerstaffer.com/<token>`) — they
  are customer-facing and stay outside. The admin list of them is in scope.
* **The Database app's own screens** (`/search`, `/import`, `/webhooks`) — the
  Database connector was deleted rather than left dormant, and the Database app
  keeps its own UI. The OS's Agent Search screens are a different application.
---

## 5. The client's architecture document, section by section

Status key: **✅ done** · **◐ partly** · **✗ not done**.
Every figure measured 25 Sep 2026.

### Objective — *eliminate the concept of separate client databases* ◐

Achieved for **client identity and client status**: one master list, every tool
row resolves to it, a status set once travels to the other tools and to the
portal. Not achieved for **billing** — Stripe still hangs off the onboarding
tool's table. Elsewhere progress is limited less by architecture than by empty
fields (§6).

The four problems named in the opening — unnecessary manual work, inconsistent
data, conflicting statuses, different client counts — are each now either fixed
or visible on screen with a reason attached.

---

### §1 Our Current Tools — context

| Tool | In the OS |
|---|---|
| Master Inbox | ✅ full set of views |
| Client Health Dashboard | ✅ Overview, Delivery (Client Success removed 9 Oct) |
| Client Portals | ✅ managed from the OS — **38 open, 19 closed** |
| Analytics | ✅ seven views, in two sections: Campaign Analytics and Campaign Management (Copy & Offer removed 9 Oct) |
| Database / Agent Search | ✅ search, MLS monitor (master list removed 9 Oct) |
| Onboarding | ✗ section removed from the OS on 9 Oct (its webhooks and shared code stay) |
| Commission Tracker | ✗ does not exist yet — §18 covers how it would connect |
| Future CRM / CSM | ✗ do not exist yet |

---

### §2 Layer One: ONE MASTER CLIENT LIST — ✅ (mostly)

`os_clients` **is** that list: **52 clients**, each with one unique ID.

The §2 checklist — "when a new client is onboarded, the system should
automatically…":

| Step | Status | Where |
|---|---|---|
| Create the master client record | ✅ | `lib/clients/os-clients.ts` |
| Create/connect in Master Inbox | ✅ | `lib/clients/onboard-run.ts` |
| Create/connect the Client Health record | ✅ | same |
| Create the Client Portal | ✅ minted immediately with its own token | `lib/portals/` |
| Make available in Analytics | ✅ | connector leg |
| **Create the Database record** | ✅ | `lib/clients/database-record.ts` |
| Create the appropriate saved view | ✗ by choice | the Database developer's analysis (28 Sep): only 4 boilerplate filters are generatable; everything that makes a view a client's is hand-entered and nothing links a client to a brokerage yet. Manual until that relation exists |
| Connect the client's leads | ◐ matched by name | Database app |
| Connect their campaigns | ◐ | the Database records the link as an id (228 of 257). Analytics still matches by name, but since 28 Sep its unassigned queue shows **which client the Database files each campaign under**, one click to pin, and lists disagreements (`lib/tools/analytics/ownership/`) |
| Connect their Stripe subscription | ✅ | `os_clients.stripe_subscription_id` — 30 of 50 mapped. Since 28 Sep it can be entered **in the Onboard dialog** (optional), verified with Stripe through the same save as Edit |
| Commission Tracker record | ✗ | tool does not exist |

`database-record.ts` **reads before it writes** and links to an existing row
rather than creating a second one. Links today: **43 of 52** overall, **33 of
the 34 active/onboarding clients** — the remainder are churned clients that
never had a Database row.

**The critical requirement — one master list — holds, and the Consistency
screen now proves it.** The spec's test was that "40 in one system, 38 in
another, 42 in another" must never happen. The four tools *do* report different
totals (57 / 50 / 53 / 44 against 52), so the screen opens with **Client
counts**, which states the arithmetic per tool and requires it to balance:

> rows in the tool = rows belonging to a client + a second row for a client that
> already had one + rows that are not a client at all, each named.

All four balance today. Every absence is a churned, paused or still-onboarding
client; not one active client is missing anywhere. The only rows belonging to no
client are five named non-clients: `Demo Portal`, `New client portal`,
`Test FUB`, `Unknown`, and a parked Analytics deletion test.

Code: `lib/reconcile/counts.ts` (pure, 10 tests) and `gatherCountReport()`.

> **Demo Portal must not be deleted** — it backs the live demo client portal.

One deliberate exception to "one place to create a client": the standalone tools
keep their own Add Client buttons, because they stay live and clients use them.

**Inside the OS (28 Sep):** Client Health's Add Client now links to the Clients
page (onboarding already creates its row). Two OS buttons remain **pending a
decision**: Master Inbox → Settings → Clients (it is how a *second portal* for an
existing client, and demo portals, are made — there is no other path yet) and
Analytics → Clients (may be needed for the same second-portal case).

---

### §3 Client Status — ✅

Exactly the four statuses, and no others. A database constraint rejects any
other word, so the vocabulary cannot drift again; it replaced an older
five-status scheme that included "prospect" (`0013`).

| Status | Clients |
|---|---|
| Onboarding | 2 |
| Active | 32 |
| Paused | 8 |
| Churned | 10 |
| **Total** | **52** |

---

### §4 Layer Two: ONE CENTRALIZED CLIENT RECORD — ◐

The five "where do we update it?" questions now have single written answers:

* **Master record** — Account Manager, Salesperson, Sender, Market, MLS, Area
* **Master Inbox** — Team, Agents, DNC
* **Client Health** — Plan, targets, timezone, billing dates

**What is missing is not structure but data** (§6).

One finding worth keeping: the duplication this section warns about was **mostly
an illusion**. Measured field by field, four of the six supposedly contested
fields were only ever maintained in one place. Two corrections came out of that
exercise — Team, Agents and DNC belong to **Master Inbox**, not Onboarding as
first assumed.

---

### §5 Centralized Does NOT Mean Everything Appears Everywhere — ◐

Honoured by design: each tool keeps a purpose-built view and pulls from the same
record. Billing does not appear in the Database view; campaigns do not appear in
the portal; individual leads do not appear in Client Health.

The section's three worked examples:

| Example | Status |
|---|---|
| Change Account Manager once → every tool updates | ✗ **cannot be demonstrated — 0 of 52 clients have one** |
| Change the DNC list once → every system receives it | ✅ Master Inbox owns it, the portal reads it |
| Change the status once → all platforms update | ✅ verified, §10 |

---

### §6 Master Client Record — ◐ structure complete, data nearly empty

Every field in the section's four categories has an owner. "Owned elsewhere" is
deliberate: copying a field onto the master record would re-create the problem
the document exists to solve.

**Client Information**

| Field | Owner | State |
|---|---|---|
| Client ID | Master record | ✅ 52 / 52 unique |
| Client name | Master record | ✅ complete |
| Status | Master record | ✅ complete, constrained |
| Plan | Client Health | ✅ owned there, shown on the OS record |
| Start date | Client Health | ✅ |
| Onboarding date | Master record | ✅ in status history |
| Date added | Master record | ✅ |
| Market | Master record | ◐ **1 / 52** |
| MLS | Master record | ✗ **0 / 52** |
| Area | Master record | ✗ **0 / 52** |
| Timezone | Client Health | ✅ |
| Team / Agents / DNC | Master Inbox | ✅ |
| Sender | Master record | ✗ **0 / 52** |
| Salesperson | Master record | ◐ **3 / 52** |
| Account Manager | Master record | ✗ **0 / 52** |
| Brokerage | Master record | ◐ 30 / 52 |

**Billing** — first billing date, anchor, interval, next billing date all owned
by Client Health ✅ (14- and 28-day both supported, plus monthly and custom).
**Stripe Customer ID and Subscription ID ✅ now on the master record** (migration 0016) — 30 of 52 mapped. The onboarding table's seven Stripe columns were empty on all 43 rows and always had been.

**Campaign** — name ✅, aliases ✅ (owned by Client Health and treated as
identity), status ✅ live from the platforms, ID ◐ matched by name,
MLS/location ✗ 0 / 52 on the master record (1 of 44 rows in the Database app).

**Performance** — weekly and monthly targets ✅, introductions delivered,
replies, bounces, leads in review, leads exported ✅ all generated and fed back.

> The emptiness is the single biggest gap in the whole project, and it is data
> entry, not engineering. The edit dialog offers names already in use, so
> filling these in is mostly clicking. See §6.7 of this document.

---

### §7 Source of Truth — ✅

The section closes with *"this needs to become an actual data dictionary before
development is finalized."* It exists: **`docs/CLIENT-DATA-DICTIONARY.md`**,
**58 fields across 9 categories**, each with definition, source of truth, who
may edit, consuming tools, and whether syncing is required.

It also answers §7's fourth question — *what happens when it changes* — by
sorting every field into five behaviours: propagates automatically; written
straight to the owning tool on save; nothing propagates because the field is
read where it lives; recalculated by a job; and **nothing happens, and that IS
the gap**.

Several rows read ◐ because the owner is a specialist tool rather than the
master record. Each has exactly one owner and one place to edit it — which is
what the section actually asks for. Moving them onto the master record is a
further step, not a missing answer.

---

### §8 Tool-Specific Views — ✅ (28 Sep)

Every view reads the shared fields — status, markets, salesperson, account
manager, sender — **from the master record** (`lib/clients/master-lookup.ts`),
not each tool's own copy, so a field set once shows everywhere. Before 28 Sep
each view read its own table, which is why so much looked "missing".

| Tool | Where in the OS | §8 fields |
|---|---|---|
| **Database** | Agent Search → **Clients (Database)** (`/search/clients`) | Client · Client status · MLS/location · Campaign · Campaign ID · Leads · Sequencers · Replies · Bounces · In Review · Exported · Onboarding status — all 12. Counts come from `os_client_campaign_stats()` (Database migration **0123**, applied 28 Sep): the same SQL as the Database app's Clients page, verified equal on raw rows. A campaign whose leads never synced is marked **not synced** (16 of 283) so a short count is not read as zero |
| Client Health | Weekly | Client · Plan · Status (lifecycle tag) · Weekly/Monthly target · Start date · Billing (interval + anchor) · Timezone · Campaign · Aliases · Performance · Health |
| Client Portal | Inbox → Portals | Client/team · Status · Team · Agents · DNC counts per portal |
| Onboarding | Onboarding → Pipeline | Client · Salesperson · Account Manager · Team · Agents · DNC · Sender · Date added · Status · Stage · progress · leads built |
| Analytics | Campaign → Clients | Campaigns · Introductions (all time) · Replies · Leads · Performance · Status |

EmailBison gives a campaign two ids — a UUID (`bison_campaigns.bison_campaign_id`)
and a number (`raw->>'id'`) that the leads carry. Always key by
`coalesce(raw->>'id', bison_campaign_id)` (`lib/tools/database/campaigns.ts`).

Empty columns are **data**, not missing views: MLS/location, Account Manager and
Sender 0 of 50; stage 15 of 50.

---

### §9 Layer Three: Client Lifecycle — ◐

The four statuses are standardised platform-wide with one definition each. The
closing line — *"the exact operational behavior of each status needs to be
defined for every connected system"* — is answered system by system in
**`docs/STATUS-BEHAVIOUR.md`**:

| System | Behaviour |
|---|---|
| Client portal | ✅ opens on active, closes on paused and churned. **Onboarding deliberately leaves the portal exactly as it is** — a client being set up is neither running nor stopped, and portals are often opened during setup so the client can look |
| Client Health | ✅ a trigger keeps status and its two older booleans in step **in both directions**, so the tool's own screens keep working and neither can be left stale |
| Analytics | ✅ a trigger derives its active flag from status; **campaign history is never deleted**, which is what makes reactivation possible |
| Master Inbox | ✅ status drives whether the portal is open, and every client list shows 🟢 🟡 🔴 from the same feed |
| **Campaigns** | ✅ **decided and built — pause, never delete** |
| **Billing** | ✅ **decided and live** — paused/churned pauses the subscription, active/onboarding resumes it, nothing is ever cancelled |
| **Database / scraper** | ◐ now defined for lead *building*; scraping and enrichment still undefined |

**Campaigns** was the costliest open question and is now settled: a client going
paused or churned **pauses** its EmailBison and Instantly campaigns as a leg of
status propagation, and never deletes them. Pausing is reversible and keeps the
history, which is what makes §21 step 10 possible. Two limits: only campaigns
the platform will accept a pause for are touched (`canApply("pause", status)`
is true only for `active`, `queued`, `launching`), and a campaign is found by
**name**, so one named unlike its client is not matched.
Code: `lib/clients/pause-campaigns.ts`.

**Database / scraper**: the Database now refuses to attach newly imported agents
to a churned client, at the only writer of `orch_client_leads`. It reads status
from the OS rather than keeping a copy and **fails open** — an unreadable feed
never blocks an operator's import, because this is a tidy-up rule, not a safety
interlock. Still undefined: scraping and enrichment, which run on their own
workers and cost money per row.

---

### §10 Status Synchronization — ✅

Changing a status happens once and propagates: Client Health → Analytics →
client portal → campaigns. **The portal token is never changed by any status**,
so a churned client's URL still exists and simply refuses to open; reactivating
restores the same address.

Verified 25 Sep:

* Client Health — all **50** rows internally consistent (32 active, 10 churned,
  8 paused), zero disagreements between `status` and `client_paused`.
* Analytics — all **53** rows internally consistent; `status` and the `active`
  flag agree on every row.
* **Zero status conflicts against the master record**, confirmed two independent
  ways: the drift check reports 0 across all 52, and comparing every Analytics
  row to its master client by ID link and by alias separately finds 0.
* Works in both directions — a status set directly in a standalone tool still
  propagates, because the tools are not being switched off.

The four disagreements this section used to carry have cleared. Two were Master
Inbox's status column being read by nothing (it now drives the portal); two were
onboarding clients Analytics called active — Cardinal Realty Group and Brokerage
Realty, which have no Analytics or Client Health row at all yet. **An onboarding
client that has not been provisioned is an absence, not a conflict.**

Code: `lib/clients/status-propagate.ts` (four legs: `client_health`,
`analytics`, `portal`, `campaigns`), `lib/clients/status-feed.ts`,
`lib/portals/status-push.ts`.

---

### §11 Status Visuals — ✅

All six items standardised: status names (constrained at the database level),
**colours — paused orange, churned red, exactly as fixed here**, badges (one
component, one tone per status), filters, terminology ("prospect" retired), and
behaviour (§9).

Built on the pattern Master Inbox already used, as the section suggests.
**Scope note:** the shared language governs the OS. The standalone tools' own
interfaces were left untouched on instruction, because clients are actively
using them — so §22's "status colors/visuals are consistent across tools" reads
◐ rather than ✅ by deliberate choice, not oversight.

---

### §12 Layer Four: Dates & Billing — ◐

**The nine dates.** Onboarding, pause, churn and reactivation dates all exist:
every status change is written to `os_client_status_history` — **56 entries
covering all 52 clients** — and shows on the client record. Date added ✅.
First billing date, anchor, interval and next billing date ✅ — one owner
(Client Health), documented, not duplicated; 14- and 28-day both supported.

**Stripe → master client record: ✅ connected, 27 September.** `os_clients`
now carries `stripe_customer_id` and `stripe_subscription_id` (migration 0016),
mapped for 30 of 52 clients from the client's own subscription sheet. The chain
§12 asks for — Client → Billing → Subscription → Billing Dates — is now one
chain.

The subscription, not just the customer, because a Stripe customer is not a
client: "Discover Team" is one customer paying for both Discover Flag and
Discover Phx, and only the subscription says which.

Billing's reaction to a status change **is** now automated, and safely: it
**pauses**, never cancels. Pausing is reversible in exactly the way the rest of
the system is, which is what made it safe to automate at all — a wrong churn
flag pauses collection and flipping the flag back resumes it.

---

### §13 What We Do NOT Want — 13 of 14 addressed

**28 Sep — second editors removed inside the OS.** Four places could change a
shared field in one tool only, which is exactly "different client information
between platforms":

| Field | Second editor | Now |
|---|---|---|
| Status, delete | Client Health Weekly row buttons (Pause/Resume/Churn/Restore/Delete) | link to the Clients page, which does each everywhere |
| Aliases | Analytics → Clients form | saved through the client record → master + Analytics + Client Health |
| Salesperson, Account Manager, Sender | Onboarding page vs Edit | each writes the other (`lib/clients/people-link.ts`, `people-sync.ts`) |
| MLS | Onboarding page's MLS picker vs Markets | Markets are the one editor; `orch_clients.mls` (the lead builder's codes) is derived (`lib/clients/markets-mls.ts`) |


The only one still true is **"an Add Client button in every tool"**, and it is
true deliberately — the standalone tools stay live and clients use them.
Removing those buttons is a decision about switching tools off, not missing
engineering.

The rest: manual duplicate creation ✅, different counts ✅ (all 32 active
clients present in all four tools), different statuses ✅ (zero conflicts),
different billing dates ✅ (one owner, so they cannot differ), different client
information ✅, manual multi-system updates ✅ (true for status), remembering
which systems need updating ✅, separate versions of the same client ✅, a
client in one system but not another without an obvious reason ✅ (**0
unexplained**), a new tool creating another client database ✅ (enforced in
code, §18), different terminology ✅, different visual indicators ✅, manual
synchronization ✅.

---

### §14 What We DO Want — 13 done, 5 partly

| # | Want | State |
|---|---|---|
| 1 | One master client list | ✅ 52 clients |
| 2 | One unique Client ID | ✅ 52 / 52 |
| 3 | One master client record | ✅ |
| 4 | One source of truth per field | ✅ 58 fields documented |
| 5 | One place to create a client | ✅ in the OS |
| 6 | Automatic creation/connectivity across all required tools | ◐ **5 of 7 systems** |
| 7 | Automatic sync when client info changes | ◐ status yes, other fields not yet |
| 8 | Automatic status synchronization | ✅ verified |
| 9 | Consistent status colours and visuals | ✅ in the OS |
| 10 | Centralized billing information | ✅ one owner, and Stripe now linked to the master record |
| 11 | Centralized client/team/agent/DNC | ✅ Master Inbox owns it |
| 12 | Centralized campaign relationships | ◐ recorded as an id in the Database app; Analytics still matches by name |
| 13 | Tool-specific views | ✅ |
| 14 | Master vs tool-specific data distinction | ✅ the dictionary draws it |
| 15 | A way to detect synchronization errors | ✅ Consistency screen + daily check |
| 16 | A way to identify which system owns each field | ✅ |
| 17 | An explicit exception process | ✅ `os_client_tool_exceptions`; built, no entries needed yet |
| 18 | Scalable for future CRM/CSM/Commission | ◐ enforced in code, unproven until one connects |

---

### §15 Master Client Data Dictionary — ✅

A gate on the whole project — *"before this architecture is considered
complete"*. Delivered: `docs/CLIENT-DATA-DICTIONARY.md`, **58 fields in nine
categories**, each with the five columns asked for.

It covers Database, Master Inbox, Client Health, Client Portal, Onboarding,
Stripe and Analytics, with Commission Tracker, CRM and CSM listed as future
consumers.

Writing it forced the answer to the section's "most important question" and
twice corrected a belief we had been working from.

---

### §16 Error Detection & Reconciliation — ✅ (one switch left)

The section asks for two things:

> "We need to know **immediately** that there is a synchronization problem."
> "We should **not** have to discover these issues manually."

**The Consistency screen** (`/consistency`) answers the first. It reports the
section's exact scenarios — the count mismatch and the
"Active in Master / Paused in Database / Active in Health / Missing from Portal"
case. The screen went from 34 one-sided differences down to 10, each now
carrying a written reason, so the badge reads "All explained" rather than a
count nobody can act on.

Six checks, all green today across 52 clients:

| Check | Today | Code |
|---|---|---|
| Sync status / last synchronized | ✅ | `lib/reconcile/` |
| Error state, failed connection | ✅ | `connectors/failure.test.ts` |
| Missing record (with stated reason) | ✅ 0 unexplained | `lib/reconcile/coverage.ts` |
| **Duplicate record** | ✅ 0 | `lib/reconcile/duplicates.ts` |
| Conflicting data | ✅ 0 | `lib/reconcile/status-conflicts.ts` |
| Alias drift | ✅ 0 | `lib/reconcile/alias-drift.ts` |
| **Client counts reconcile** | ✅ all four balance | `lib/reconcile/counts.ts` |

**The second line — not discovering manually — was unmet in practice until 25
Sep.** `/api/cron/reconcile-alert` existed and worked, but appeared in exactly
two places in the repo: the proxy's auth table and its own route. Nothing ever
called it. Its own comment said "schedule it like the other crons"; no cron
existed.

Now: `lib/reconcile/schedule.ts` + `scheduler.ts`, registered in
`instrumentation.ts`, running daily. The gather-and-decide logic moved into
`lib/reconcile/run.ts` so the route and the clock cannot drift apart. 20 tests.

**28 Sep: on, reporting inside the OS.** `OS_RECONCILE_ALERT_ENABLED=1` is set;
the latest result is kept (`lib/reconcile/last-result.ts`) and shown on **Home**
(`daily-check-notice.tsx`). It also runs report-only ~90 s after every start
(`bootCheck`), which never sends. **Slack stays off** (`OS_RECONCILE_ALERT_SEND`
unset, no channel) until one is chosen. Its first run found a real conflict:
Discover PHX paused in Client Health, active everywhere else.

---

### §17 Exceptions — ✅

`os_client_tool_exceptions` (migration `0014`) implements
*Client exists in master system → Tool connection = Yes/No, and if No a clear
reason*. A row per (client, tool), not a column per tool, so a new tool needs no
schema change. The reason is `NOT NULL` and non-blank by constraint.

Built; no entries have been needed yet, because every current absence is
explained by a standing rule.

---

### §18 Future-Proofing — ✅

*New Tool → Connect to Master Client Record → Define Required Fields →
Automatically Sync* is **enforced in code, not merely intended**: a new tool
connects through the connector registry and the OS tables allowlist, and there
is no path by which it can mint its own client list and be accepted by the
Consistency screen.

Unproven only in the sense that no new tool has connected yet.

---

### §19 The Core Architecture — 4 of 6 bands complete, 2 partly

| Band | State |
|---|---|
| **Client Identity** — name, ID, status, plan, dates | ✅ |
| **People & Relationships** — salesperson, AM, team, agents, DNC | ◐ Team/Agents/DNC resolve through the record; Salesperson and Account Manager have a home and almost no data |
| **Billing** — Stripe, anchor, interval, next date | ✅ Stripe on the master record; a status change pauses or resumes collection |
| **Campaigns** — ID, name, aliases, MLS, sender | ◐ the link is now RECORDED as an id (26 Sep, migration 0122) — 227 of 256 campaigns carry their client and no client-shaped campaign has unattributed leads; the matcher still *derives* the link from the name, which is the remaining half |
| **Operational Data** — leads, replies, bounces, sequencers, exports | ✅ |
| **Performance** — targets, introductions, analytics, health | ✅ |

---

### §20 The Simplest Way to Think About This — ✅ as a model

One client → one master record → all data → each tool displays the part it
needs. That is what the OS implements, and the tools are genuinely different
interfaces into the same client ecosystem.

---

### §21 The Ideal Workflow — 7 of 10 complete, 3 partly

| Step | State |
|---|---|
| 1 Create Client, once, from the master system | ✅ |
| 2 Master Record Created — unique Client ID | ✅ 52 / 52 |
| 3 Automatic Connections | ◐ Master Inbox, Portal, Client Health, Analytics and the Database record are automatic, and Stripe is now linked to the record; the **Commission Tracker** does not exist, and campaigns are matched by name |
| 4 Client Data Added | ✅ |
| 5 Tools Populate Automatically | ✅ |
| 6 Client Changes — the change is made once | ◐ status yes; other fields still tool-by-tool |
| 7 Automatic Propagation | ◐ status propagates; other centralized fields do not yet |
| 8 Client Pauses — every relevant system reflects it | ✅ portal, Client Health, Analytics, campaigns **and billing** all do |
| 9 Client Churns — every relevant system reflects it | ✅ the same five do, billing included |
| 10 Reactivation — the same record is reactivated | ✅ and the portal URL still works |

Steps 8 and 9 are now held back **only** by the billing decision.

---

### §22 Definition of Done — 19 of 25 (76%)

| Group | Met |
|---|---|
| Client Creation | 2 of 4 |
| Client Data | 2 of 3 |
| Client Status | 2 of 3 |
| **Billing** | **3 of 3** |
| Tool Synchronization | **5 of 5** |
| User Experience | 3 of 4 |
| Future Tools | 2 of 3 |

Billing completed on 27 September: *Stripe is connected to the correct client
record* moved from unmet to met when migration 0016 put the customer and
subscription on `os_clients` and 30 clients were mapped from the client's own
subscription sheet.

**The one unmet requirement:**

1. *We no longer need independent Add Client buttons across tools* — and it is
   deliberate. Those tools stay live and clients use them daily; removing the
   buttons is a decision about switching tools off, not missing engineering.

**The five partly met:** creating a client connects 5 of 7 systems (Stripe now
among them; the Commission Tracker does not exist); changes to centralized
fields propagate (status does, the rest wait on the fields being populated);
status colours are consistent in the OS but the standalone UIs were left alone
on instruction; team members do not re-enter the same information (true for
status, some fields still entered twice); the architecture scales without manual
sync work (enforced in code, unproven until a new tool connects).

---

### §23 Final Principle — *control the client list from one place* — ◐

Open one system (`/roster`) and know:

| | |
|---|---|
| Exactly who our clients are | ✅ 52, one list |
| Their current status | ✅ |
| Their lifecycle dates | ✅ |
| Their assigned team | ✅ |
| Their agents | ✅ |
| Their campaigns | ✅ |
| Their relevant operational information | ✅ |
| Their plan | ✅ shown on the record, read through from Client Health |
| Their billing information | ✅ interval and next date on the record, and Stripe linked to it |
| **Their account manager** | ✗ **nobody has one — 0 of 52** |

CREATE ONCE → CONNECT EVERYWHERE ✅ (5 of 7 systems) ·
CHANGE ONCE → UPDATE EVERYWHERE ◐ (status yes) ·
PAUSE ONCE → PAUSE EVERYWHERE ✅ (except billing) ·
CHURN ONCE → CHURN EVERYWHERE ✅ (except billing)

---

## 6. What is left

Grouped by **who can unblock it**, because that is the only grouping that
decides what you can pick up on day one.

### 6.1 The Database app — DONE, 26 September

Deployed and switched on. Nothing here is outstanding.

| | |
|---|---|
| Deployment | `26178c54`, then `85a45464` when the variables were set |
| Rollback point | `05ebc358` (25 Sep 22:13) — still in Railway's history |
| Health after | `/login` 200, `/webhooks` `/search` `/import` all 307 |
| Other services | `enrich-worker`, `bison-cron` untouched |
| Data | 44 rows before and after |

What went live:

* `adada98` — churn guard at the only writer of `orch_client_leads`; the
  duplicate guard on client creation now uses the matcher's own `normClientName`
* `ad78784` — the §8 **Client status** column, beside the renamed
  "Onboarding status"

And the two variables are now set, so the guard actually reads the feed:

```
CLIENT_STATUS_URL   = https://os.brokerstaffer.com/api/workspace/clients/status-feed
CLIENT_STATUS_TOKEN = <the OS's OS_CLIENT_STATUS_TOKEN>
```

The feed was verified before switching it on: 200 with the token, **401
without**, 65 entries covering 50 distinct clients. Fifty rather than 52 is
correct — a client still onboarding is deliberately absent from the feed, so
the Database never blocks a client who has not started.

#### The duplicate row — deleted 26 September

`orch_clients` held `Camelot Realty` and `Camelot Realty Group` as separate rows
for one client, created three minutes apart on 10 August, both pointing at the
same Client Health row. Checked against all fourteen tables that reference
`orch_clients`: the first had **zero** references anywhere, the second held
5,579 bison leads, 10 introductions, 3 deliveries and 2,246 agent campaigns.

Deleted inside a transaction that re-asserted both facts — the name, and zero
references — before removing anything, and rolled back otherwise. Both rows were
backed up first to `~/camelot-duplicate-backup-20260926.json`.

**The Database app now reads 43 rows = 43 clients**, with no second rows and no
non-client rows. The `adada98` guard prevents the next one.

### 6.2 "Can we just add the missing clients so the numbers match?"

It is the obvious fix and it is worth writing down why the answer differs for
each group, because they are not the same question.

**The 2 onboarding clients — yes, but through the OS, not by hand.**
Brokerage Realty and Cardinal Realty Group are current clients mid-setup; they
belong everywhere once provisioned. Do NOT insert rows directly: `runOnboarding`
creates them in every tool *and records the link back on the master record*.
A hand-made row leaves `ch_client_id` / `an_client_id` empty, so the OS falls
back to matching by name — the exact fragility this project exists to remove.
First settle the open question on Cardinal, which may in fact have churned.

**The churned and paused ones — no.** Five churned and three paused clients are
absent from the Database app, two churned from Analytics. Adding them back:

* **reverses the lifecycle behaviour you approved** — §9 defines churned as
  removed from the delivery tools, and that is what propagation does; and
* **is actively risky in the Database app.** A new `orch_clients` row defaults
  `weekly_target` to 3, and `bison-cron` matches campaigns **by name** every six
  hours — so a churned client's old campaigns can re-attach and start counting
  again, against a target that a connector uses to pause campaigns.

**And equal totals are not what §2 asks for.** The sentence is that every
connected system should be able to *identify the same clients*; §17 then says
in as many words that a client not existing in a tool is fine **when it is an
intentional exception with a clear reason**. So the target is not 52 rows
everywhere — it is that every difference is named, which the Client counts panel
now does.

**Non-client rows stay exactly as they are.** `Demo Portal` backs the live demo
client portal and is never counted as a client and never written to — it sits in
`NOT_CLIENTS` in `lib/clients/roster.ts` with that reason, alongside
`New client portal`, `Test FUB`, `ZZ Portal Delete Test`, `Unassigned` and
`Unknown`. The counts panel prints the reason beside each.

**The one row that was genuinely wrong** — the `Camelot Realty` duplicate — was
deleted on 26 September (§6.1). Every remaining row in every tool is now either
a client, a named non-client, or a deliberate second market.

### 6.3 Three client names — fixed, 7,036 leads recovered

Recording campaign links as ids (migration 0122) made visible a problem that
name-matching had been hiding: four campaigns carrying **7,036 leads** were
credited to no client, purely because the same client was typed differently in
different tools. Confirmed as the same clients, and fixed on 26 September.

| Was | Now | Effect |
|---|---|---|
| Database row `Douglas Elliman LA` | `Douglas Elliman Los Angeles` | 3 campaigns, **5,105 leads** attributed |
| Database row `Momentum Lux Realty` | `Momentum Realty` | 6 campaigns attributed before they carried leads |
| Campaign `Indy Realty 4 + Nicole + MIBOR` | linked by hand to `LIV Indy Realty` | **1,931 leads** attributed |

The two renames move the Database **toward** the master record, which already
held both old spellings as aliases and links both rows by id — so nothing could
be orphaned, and `client_name` is only ever selected in that codebase, never
joined on. Both were done in a transaction that refused to run if the new name
already existed or if more than one row matched.

The third is different in kind and was NOT fixed by renaming: the client is
correctly `LIV Indy Realty`; the *campaign* omits "LIV". Renaming the client
would have broken its other eight campaigns. Its link is recorded by hand
instead, which is durable because the matcher only overwrites a link when it
positively identifies a different client — a name it cannot parse is not
evidence the existing link is wrong. The sync now reports it as
"1 kept despite no name match".

**Result: 227 of 256 campaigns carry their client, and no client-shaped
campaign has unattributed leads.** The 29 still unlinked are templates and
internal campaigns (`Template Zillow Flex`, `Not Interested - All Clients`, the
`OpsLabs Test` rows) plus two test clients and a campaign for a client that was
deleted — all correctly unattached, all with zero leads.

One knock-on, caught by the drift check and fixed: Client Health held
`Douglas Elliman Los Angeles` with only its own name as a campaign alias, so it
did not recognise "Douglas Elliman LA". The missing spelling was added,
union-only. All six checks are green again.

#### The one campaign-naming edge case worth knowing

`Kelly + Co + Nicole + BRIGHT` resolves to nobody because the client is
literally called **Kelly + Co** and the campaign convention splits on " + " —
so the prefix reads as "Kelly". It carries no leads today, so nothing is lost,
but a client whose name contains the separator will always defeat the parser.

### 6.4 Stripe — connected, and what it found

**Migration 0016 applied 27 September**, and 30 of 52 clients now carry their
Stripe customer and subscription on the master record. The mapping came from
the client's own sheet; the remaining 22 are set out below.

The design decision is vindicated by the data: **Discover Flag Team and
Discover Phx Team share one Stripe customer** (`cus_UlUNr2ybmnecR2`) and are
told apart only by their subscription. Storing the customer alone would have
made them indistinguishable.

**The rule, as given, and now LIVE** (27 Sep, deployment `5bb94e8c`,
`OS_STRIPE_BILLING_ENABLED=1`):

| Status set on the Clients screen | What happens to the subscription |
|---|---|
| paused · churned | **paused** — never cancelled, never deleted |
| active · onboarding · a new client | **resumed** |

It is the fifth leg of status propagation, and it runs **last** — the only one
that touches money, so every other system already reflects the new status by
the time it runs, and a Stripe outage costs the billing change alone rather
than stranding the propagation half-done.

`lib/clients/stripe-billing.ts` holds the rule and is pure; there is no code
path in it that can cancel anything, and a test asserts that as a property
rather than trusting it — every lifecycle against every subscription state,
checking that the only fields ever sent are `pause_collection` and
`pause_collection[behavior]`.

**NO BACKFILL, by instruction.** It fires on a status CHANGE and nothing sweeps
existing clients. Verified after enabling: zero subscriptions changed state.
The eight already-paused subscriptions — including the two on active clients —
are untouched and stay that way until someone moves that client's status.

It reads the subscription from Stripe before acting rather than trusting a
stored flag: it may have been paused or resumed in the dashboard since, and
acting on a stale idea of its state is how you resume something a person
deliberately stopped.

**To switch it off instantly:** set `OS_STRIPE_BILLING_ENABLED` to anything but
`1` on the `os` service. The leg then reports itself skipped and touches
nothing.

#### What the dry run found — two things worth acting on

Running the rule against all 52 clients would act on only **two**, and both
are resumes, not pauses. **No churned or paused client is currently being
billed**, which is better hygiene than expected.

But:

**1. Two ACTIVE clients are not being billed.**

| Client | Subscription | Amount |
|---|---|---|
| BHGRE Base Camp | `sub_1SmhS8…` | **$1,500** |
| Discover Phx Team | `sub_1Tsb2d…` | $500 |

Both are `active` in the OS with collection paused in Stripe. **Deliberately
not auto-resumed** — somebody may have paused them for a reason (a credit
period, a dispute), and starting to charge a customer is not a side effect a
status field should have.

**2. Five paused subscriptions are accruing invoices they will be billed for.**

Stripe offers three pause behaviours and this account uses all three, with no
consistent practice: `keep_as_draft` ×5, `void` ×2, `mark_uncollectible` ×1.

`keep_as_draft` **accrues a draft invoice for every period of the pause and
bills them all on resume.** So these clients return to a bill covering the
entire time they were paused:

| Client | Status | Paused since | Behaviour |
|---|---|---|---|
| Front Range Collective | paused | started Apr 2026 | `keep_as_draft` |
| Hunter Dehn Realty | paused | started Jun 2026 | `mark_uncollectible` |
| **JM Properties** | **churned** | started Jun 2026 | `keep_as_draft` |
| Simien Properties | paused | started Aug 2026 | `keep_as_draft` |
| Discover Flag Team | paused | started Jul 2026 | `keep_as_draft` |

JM Properties is the one to look at first: a **churned** client still accruing
draft invoices. New pauses this system makes use `void`, which issues nothing
for the paused period — but it does not retro-fix these.

#### The 22 clients with no subscription recorded

* **3 need your call** — more than one active subscription, so the sheet cannot
  decide: `54 Realty` (two active, two different customers), `Douglas Elliman
  Las Vegas` (the sheet lists both Elliman subscriptions as Las Vegas, and
  Douglas Elliman Los Angeles appears nowhere), `Raintown Realty` (two active,
  one labelled "(JPAR)" — and `JPAR Iron Horse Real Estate` is an active client
  with no subscription, so these may be two clients on one customer).
* **6 have only cancelled subscriptions** — Kelly + Co, Maltos Realty Group,
  Rise Real Estate Antelope, Spotlight - A Compass Team, The Karp Group,
  The RE Home Group of Douglas Realty.
* **13 are not in the sheet**, of which five are active: Cain Realty Group,
  Douglas Elliman Los Angeles, JPAR Iron Horse Real Estate, The Toll Group,
  The Wurst Team. Stripe customers exist by name for three of them, so the
  sheet is probably incomplete rather than those being unbilled.

One row in the sheet, **"A Better Way"**, has an active subscription and is not
a client on the roster at all.

### 6.5 Needs a decision from the client, then minutes of work

| Decision | What is already built | What to do on a yes |
|---|---|---|
| **Where should drift alerts go?** Slack was paused | the whole daily check, off by default | set `OS_RECONCILE_ALERT_ENABLED=1` **and** `OS_RECONCILE_ALERT_SEND=1` **and** `OS_ALERT_SLACK_CHANNEL_ID`; optionally `OS_RECONCILE_ALERT_HOUR_UTC` (default 13) |
| **What should pause/churn do to billing?** | nothing — deliberately | wire a leg into `status-propagate.ts` alongside the campaigns leg |
| **Should a churned client's leads stop being scraped and enriched?** | lead *building* stops | tell `enrich-worker` and the scraper to read the same status feed |
| **One client with two portals — how should it count?** | both portals resolve to one master client via aliases | either give the second market its own Client Health row, or teach Client Health that one client has several portals |

> Do **not** enable the drift alerter before there is a destination. With
> `SEND` off and no channel, a daily run computes a report and discards it —
> cost without benefit. The two switches are deliberately separate so that
> turning the clock on cannot start messaging a channel by itself.

**The two-portal case affects two clients, not one:**

| Client | Portals (both open) | Client Health rows |
|---|---|---|
| Properties & Estates | Florida + Boston | 1 — Boston only |
| SERHANT. PA | "SERHANT. PA 15M+" + "SERHANT. PA" | 1 — base only |

In both cases the second portal's introductions are invisible to targets and
billing.

### 6.6 Needs the Database developer

* **The MLS relation.** Agreed design: a new table keyed on `orch_clients.id`,
  distinguishing `declared` from `derived`, with a 10% floor and a coverage
  share, and dropping the scalar `orch_clients.mls`. Measured basis: of 41
  clients, **41 sit at 0%** on the strict test and **16 clear 10%**; the median
  top-MLS share is **82.8%**. Until this lands, §8's MLS filtering cannot work
  — MLS is recorded on **1 of 44** Database rows and **0 of 52** master rows.
* **Saved views.** §2 asks the system to "create the appropriate saved view"
  when a client is created. That lives in the Database app and was decided to
  stay manual for now; it is the one §2 checklist item with no code anywhere.
* **Linking campaigns by ID rather than name.** §19's campaigns band and §14
  item 12 both read ◐ for this reason. Names work today and the six-hourly
  matcher is reliable, but a campaign named unlike its client is silently
  unmatched.

### 6.7 Needs data entry, not engineering — the single biggest gap

| Field | Recorded |
|---|---|
| Account Manager | **0 of 52** |
| Sender | **0 of 52** |
| Area | **0 of 52** |
| MLS | **0 of 52** |
| Market | 1 of 52 |
| Salesperson | 3 of 52 |
| Brokerage | 30 of 52 |

Until Account Manager is populated, §5's worked example ("change it once →
every tool updates") **cannot be demonstrated at all**, §23's checklist keeps a
✗, and §22's "changes propagate to relevant tools" stays ◐. The plumbing is
finished; nothing is flowing through it.

`/roster` → open a client → **Edit**. The dialog offers names already in use,
so this is mostly clicking.

### 6.8 Blocked on tools that do not exist

Commission Tracker (§1, §2, §8, §18) and future CRM / CSM. The architecture is
ready for them; §18's connection path is enforced in code.

### 6.9 Deliberately not done

* **Add Client buttons in the standalone tools** (§13, §22). They stay because
  the tools stay live.
* **Standalone tools' own status colours** (§11, §22). Left untouched on
  instruction — clients are using those interfaces.
* **Billing reacting to status** (§9, §12). A wrong churn flag that cancels a
  subscription cannot be undone by flipping the flag back.

---

## 7. Runbook

### 7.1 Re-measure everything

The drift check is the fastest whole-estate health read. It is report-only
without `?send=1`:

```bash
# OS_CRON_SECRET lives on the os service; read it by name, never print it
curl -s -H "Authorization: Bearer $OS_CRON_SECRET" \
  https://os.brokerstaffer.com/api/cron/reconcile-alert | python3 -m json.tool
```

Healthy output: `statusConflicts 0`, `unexplainedOneSided 0`, `duplicates 0`,
`brokenLinks 0`, `aliasDrift 0`, `failedChecks []`, `clientsChecked 52`.

`/consistency` in the UI is the same data with explanations attached.

### 7.2 Read the roster directly

`os_clients` lives in **Master Inbox's** Supabase.

```bash
cd brokerstaffer-os
g(){ grep -m1 "^$1=" .env.local | cut -d= -f2- | tr -d '"'"'"' \r'; }
curl -s "$(g MASTER_INBOX_SUPABASE_URL)/rest/v1/os_clients?select=name,status,aliases&limit=1000" \
  -H "apikey: $(g MASTER_INBOX_SUPABASE_SERVICE_ROLE_KEY)" \
  -H "Authorization: Bearer $(g MASTER_INBOX_SUPABASE_SERVICE_ROLE_KEY)"
```

> **PostgREST silently caps reads at 1,000 rows.** Always pass an explicit
> `limit` and page. Never treat a `0` as "unpopulated" without checking you got
> the whole table.

### 7.3 Changing a client's status

Never write `os_clients.status` directly. Use `/roster` or
`POST /api/workspace/clients/status`, which runs `status-propagate.ts` — four
legs, each reporting success or failure independently, so a partial failure is
visible rather than silent.

### 7.4 Adding a client

`/roster` → Add. This runs `lib/clients/onboard-run.ts`, which creates the
master record and then each tool's record. `POST /api/workspace/clients/onboard/execute`
is the same thing over HTTP; it supports `stopBefore` for dry runs.

---

### 7.5 Verification record

Re-run §7.1 and compare. Nothing here should change without somebody changing it.

| Checked | 25 Sep | 26 Sep |
|---|---|---|
| Clients in `os_clients` | 52 | 52 |
| active / paused / churned / onboarding | 32 / 8 / 10 / 2 | 32 / 8 / 10 / 2 |
| Client Health rows | 50 | 50 |
| Analytics rows | 53 | 53 |
| Portals open / closed | 38 / 19 | 38 / 19 |
| Database app client rows | 44 | 44 |
| Linked to the Database app | 43 | 43 |
| Account Manager / Sender / Area / MLS recorded | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| Drift check — all six | clean | clean |
| New commits by anyone | — | none, all four repos level |

On 26 Sep every host answered: OS, Master Inbox, Client Health, Analytics and
Agent Search healthy; Onboarding returns 401 at its root, which is its own auth,
not an outage. Two things changed that day: somebody else redeployed the
Database app overnight without the pushed commits, and it was then deployed
properly and switched on — §6.1.

---

### 7.6 Platform audit — 27 September

A full pass over the OS looking for gaps, dead ends and the class of bug a user
actually hits. Re-run these when something feels wrong.

| Check | Result |
|---|---|
| Nav destinations resolving to a real screen | **33 of 33** |
| Screens that exist but nothing imports | **none** |
| `fetch("/api/…")` calls resolving to a real route | **74 of 74** |
| §6 fields actually saved by the Edit dialog | **all six** |
| Dropdowns driven by a constant rather than a literal | all but one — see below |
| Env names referenced in code but unset in production | 8, **all deliberate or defaulted** |
| API routes | correct auth behaviour throughout |
| Typecheck · tests | clean · **1154 passing** |

**The one real bug, and its class.** The time zone field offered ten hard-coded
zones through a `<datalist>`, so typing "America/Toronto" showed nothing and
read as a broken filter — while SAVING that value worked, because the server
validates against the full IANA list. **UI offering less than the backend
accepts** is the class; it is worth grepping for `<datalist>` and `<option
value="` whenever a field "does not work". Every other dropdown in the client
dialogs maps over its exported constant (`PLANS`, `BILLING_INTERVALS`,
`CLIENT_STATUSES`) and therefore cannot drift.

**Two findings that are not bugs but are worth knowing:**

* **Two different `CanonicalClient` types** exist — `lib/clients/roster.ts` and
  `lib/clients/canonical.ts` — with different shapes. `overview.ts`, `links.ts`
  and `tool-index.ts` use the roster one. This is the duplicate-definition
  pattern that has caused real bugs here; worth collapsing.
* **`browserEnv` in `lib/tools/master-inbox/env.ts` is exported and consumed
  nowhere.** Its two non-null assertions are on variables that are unset in
  production, so it would throw if anything ever imported it. Dead today.

**Two lists that legitimately disagree.** The OS time zone field now offers
every IANA zone; Client Health's offers seven US zones with short labels (ET,
CT, MT…) because its timezone FILTER is bucketed by them. All 50 Client Health
rows use one of the seven, so the OS pins those seven to the top rather than
widening Client Health.

---

## 8. Traps that have already cost time

1. **`TOKEN_ROUTES` matches on the `x-admin-token` header, not the path.** A
   bearer-auth cron route listed there gets a proxy 401 before its own gate
   runs — production-only, while every local test passes. Use
   `CRON_BEARER_ROUTES`.
2. **React Query compares keys structurally.** `["campaign", 276]` is not
   `["campaign", "276"]`. This produced Eddy's "the save button is not working"
   report on Analytics: the save succeeded every time — the audit log proves it
   — but the cache key was built from a number in one place and a string in
   another, so the UI re-read a different entry. The same defect existed in
   **three** places; all three now share one builder,
   `src/lib/campaigns/query-keys.ts`, with a test pinning it.
3. **`Number(null) === 0`.** A NULL Instantly status was reported as "draft".
   Guard to non-integer → "error".
4. **Three different name normalisations exist, deliberately.**
   `keyOf` (roster) maps `&`→`and` and keeps word spacing;
   `normClientName` / `orchKey` (Database app) strips everything and also drops
   `copy of` and a leading `the`; `lifecycleKey` is the plain strip. They are
   not interchangeable. `keyOf` does **not** collapse RE/MAX → REMAX.
5. **Master Inbox keeps one row per PORTAL, not per client.** A multi-market
   client owns several rows. Any coverage check that reads `os_clients`
   **must select the `aliases` column** or it will invent orphans — this
   produced a false "seven unresolved rows" alarm on 25 Sep.
6. **Three alias stores** — `os_clients.aliases`,
   `analytics.clients.aliases`, `client_health.campaign_aliases` — and all
   three match campaigns by **name**.
7. **Node's `console.log` does not support `%-30s` padding.** Use `padEnd`.
8. **A hung `next build` can sit for hours at 0 bytes.** If a build has produced
   nothing for more than a few minutes, kill it.
9. **The alerter's first live finding was a false positive** — a client whose
   link pointed at one market and whose name matched another. Fixed with
   `ownsLinkedRow` in `link-integrity.ts`. Treat a single finding as a
   hypothesis until you have checked it by hand.

---

## 9. Open questions for the client

Four decisions. **Two are now answered and built**; two remain:

1. ~~What should pause and churn do to campaigns?~~ **Answered: pause, never
   delete.** Built.
2. ~~What should pause and churn do to billing?~~ **Answered and live**
   (27 Sep): pause the subscription, never cancel, so it can be reversed.
3. **Should a churned client's leads stop being scraped and enriched?** Lead
   building already stops; scraping and enrichment cost money per row.
4. **One client with two portals — how should it count?** Affects Properties &
   Estates and SERHANT. PA.

Also waiting on the client: the real status of the two remaining onboarding
clients (Cardinal Realty Group and Brokerage Realty — Cardinal may in fact be
churned); who owns the Bison campaign IDs; and whether the weekly target of 3,
set identically on all 44 rows of the Database app's client table, is
intentional — because a connector pauses campaigns once that target is reached.

---

## 10. Reference

* `docs/CLIENT-DATA-DICTIONARY.md` — 58 fields, nine categories, the answer to
  §7 and §15.
* `docs/STATUS-BEHAVIOUR.md` — what each status does in each system; every row
  says either where it is implemented or that it is undecided.
* `src/lib/workspace/nav.ts` — the screen inventory.
* `src/lib/reconcile/` — every §16 check.
* `src/lib/clients/` — the master record, propagation, onboarding, people.
* `.env.example` — every variable any connector reads, with comments.
