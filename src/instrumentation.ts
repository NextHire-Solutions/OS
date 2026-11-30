/*
 * Server boot hook. Runs once per Node process before any request.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS FILE EXISTS
 *
 * The tools this workspace absorbed each ran their background work from a
 * separate Railway cron service. The OS has no cron service, so their
 * schedulers run in-process — and an in-process scheduler that starts lazily,
 * from the first request that happens to import it, does nothing until
 * somebody opens the right screen after a deploy. Overnight, nobody does.
 *
 * Starting them here means a deploy at 05:59 still fires the 06:00 sweep, which
 * is exactly what a fresh cron container used to guarantee.
 *
 * Each `ensure*` is idempotent (a process-wide guard) and gated by its own
 * ENABLE flag, so this file is safe to call and cheap when everything is off.
 * Only the Node runtime runs schedulers; the Edge runtime (the proxy) does not.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  /*
   * One switch for a local server pointed at production data (6 Oct): no
   * schedulers, no payment-link settling, no warm-ups — it serves pages and
   * nothing else. Never set in production.
   */
  if (process.env.OS_BACKGROUND_DISABLED === "1") {
    console.log("[instrumentation] OS_BACKGROUND_DISABLED=1 — no background jobs in this process");
    return;
  }

  /*
   * Each registration on its own (audit, 30 Nov). This function is one async chain: one import or ensure*() that
   * throws (a new strict env read in a module's import graph, say) used to reject register() itself — every job after
   * it never started, and Next then fails every request on the rejected prepare(). A job that can't start now logs
   * and leaves the others, and the site, running.
   */
  const start = async (name: string, run: () => Promise<unknown>): Promise<void> => {
    try {
      await run();
    } catch (e) {
      console.error(`[instrumentation] ${name} did not start:`, e instanceof Error ? e.message : e);
    }
  };

  await start("analytics scheduler", async () => {
    const { ensureScheduler } = await import("./lib/tools/analytics/sync/scheduler");
    ensureScheduler();
  });

  await start("client-health scheduler", async () => {
    const { ensureClientHealthScheduler } = await import("./lib/tools/client-health/sync/scheduler");
    ensureClientHealthScheduler();
  });

  await start("master-inbox cron", async () => {
    const { ensureCronScheduler } = await import("./lib/tools/master-inbox/sync/scheduler");
    ensureCronScheduler();
  });

  await start("onboarding scheduler", async () => {
    const { ensureOnboardingScheduler } = await import("./lib/tools/onboarding/scheduler");
    ensureOnboardingScheduler();
  });

  /*
   * §16's drift check. Unlike the four above it belongs to no single tool — it
   * reads all of them and reports where they disagree. Daily, and off unless
   * OS_RECONCILE_ALERT_ENABLED=1; see lib/reconcile/schedule.ts.
   */
  await start("reconcile scheduler", async () => {
    const { ensureReconcileScheduler } = await import("./lib/reconcile/scheduler");
    ensureReconcileScheduler();
  });

  /*
   * Warm the one cache whose first miss is unbearable.
   *
   * Open Responses walks every open thread's labels and last message: 12–13
   * seconds, measured on every deploy's first visit. The cache serves stale
   * results while refreshing, but only once it holds a result — so the first
   * person after each deploy still waited. Compute it here, for every
   * workspace, a few seconds after boot, and nobody ever sees the cold path.
   * Fire-and-forget, never fatal: a failure here only means the old behaviour.
   */
  setTimeout(async () => {
    try {
      if (!process.env.MASTER_INBOX_SUPABASE_URL) return;
      const { createAdminSupabase } = await import("./lib/supabase/admin");
      const { openResponsesThreadIds } = await import("./lib/tools/master-inbox/inbox/open-responses");
      const admin = createAdminSupabase();
      const { data } = await admin.from("workspaces").select("id");
      for (const row of (data ?? []) as Array<{ id: string }>) {
        openResponsesThreadIds(admin as never, row.id).catch(() => {});
      }
    } catch {
      /* warm-up is best effort */
    }
  }, 5_000).unref?.();

  /*
   * The Inboxes page's replies and positive replies (14 Nov) read all of
   * Master Inbox's conversations — seconds, not instant. Kept a day once read,
   * so one read after boot means the first person after a deploy never waits.
   * Once only: after that it is read again only while someone views the page.
   */
  setTimeout(async () => {
    try {
      if (!process.env.MASTER_INBOX_SUPABASE_URL) return;
      const { loadReplies } = await import("./lib/tools/analytics/inbox-positives-load");
      await loadReplies();
    } catch {
      /* warm-up is best effort */
    }
  }, 12_000).unref?.();

  /*
   * The master client list (Clients page) spans six databases — ~15s cold.
   * Warm it after boot, then every four minutes so its stale-while-refresh
   * window never lapses; the first person to open Clients never waits.
   */
  const warmClients = async () => {
    try {
      if (!process.env.MASTER_INBOX_SUPABASE_URL) return;
      const { getMasterClientList } = await import("./lib/clients/master-list");
      await getMasterClientList();
    } catch {
      /* warm-up is best effort */
    }
  };
  setTimeout(warmClients, 8_000).unref?.();
  setInterval(warmClients, 240_000).unref?.();

  /*
   * What EVERY page waits on: the rail's status dots (a probe of each tool),
   * the rail's unread and reminder counts, and Home's numbers. Each is served
   * stale-while-refresh for ten minutes, so keeping them no older than four
   * means no click ever waits on them — measured, the first click after an
   * idle spell waited ~2s on the counts and ~2.4s on the probes.
   */
  const warmShell = async () => {
    if (!process.env.MASTER_INBOX_SUPABASE_URL) return;
    const [{ getAllSnapshots }, { loadRailBadges }, { getOverview }, { getPerformance }] = await Promise.all([
      import("./lib/status/store"),
      import("./lib/workspace/badges"),
      import("./lib/workspace/overview"),
      import("./lib/workspace/performance"),
    ]);
    // Performance reads every linked Stripe subscription; warm it so opening the page never waits on Stripe.
    await Promise.allSettled([getAllSnapshots(), loadRailBadges(), getOverview(), getPerformance()]);
  };
  const warmShellSafely = () => { warmShell().catch(() => { /* best effort */ }); };

  /*
   * Payment links created from a client's record (0024): a paid one becomes
   * that client's subscription within a few minutes, even if nobody opens
   * the record. Reads Stripe only; links a subscription only once it is paid.
   */
  // Railway only, like every other writer here: settling edits the client's record in every tool, and a local server
  // pointed at the live database must not (audit J7). A slow pass is never overlapped by the next.
  let settleRunning = false;
  const settleLinks = async () => {
    if (settleRunning) return;
    if (!process.env.MASTER_INBOX_SUPABASE_URL || !(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT)) return;
    settleRunning = true;
    try {
      const { settle } = await import("./lib/clients/payment-links");
      await settle();
    } finally {
      settleRunning = false;
    }
  };
  setInterval(() => { settleLinks().catch(() => { /* best effort */ }); }, 180_000).unref?.();

  /*
   * Campaign → portal (0025): for clients with several portals, each new
   * campaign gets its portal chosen automatically, once, and saved — Master
   * Inbox reads that choice when the campaign's first reply arrives. Rows
   * that exist are never changed. Railway only: a local run against the live
   * database must not write choices.
   */
  const assignCampaignPortals = async () => {
    if (!process.env.MASTER_INBOX_SUPABASE_URL || !(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT)) return;
    const { assignAutoRoutes } = await import("./lib/clients/campaign-portals");
    const r = await assignAutoRoutes();
    if (r.assigned) console.log(`[campaign-portals] chose a portal for ${r.assigned} new campaign(s)`);
  };
  const assignSafely = () => { assignCampaignPortals().catch((e) => console.error("[campaign-portals] auto pass failed:", e instanceof Error ? e.message : e)); };
  setTimeout(assignSafely, 90_000).unref?.();
  setInterval(assignSafely, 600_000).unref?.();
  setTimeout(warmShellSafely, 6_000).unref?.();
  setInterval(warmShellSafely, 240_000).unref?.();

  /*
   * Failed payments → the bell, and the portal block (0030, 6 Oct). Reads the
   * Stripe snapshot; writes only os_notifications / os_portal_blocks. Blocks
   * are dry runs unless OS_PORTAL_BLOCK_ENABLED=1. Railway only, every 15
   * minutes; OS_BILLING_WATCH_ENABLED=0 switches it off. The first pass also
   * warms the Stripe snapshot, so Clients and Performance open fast.
   */
  const watchBilling = async () => {
    if (process.env.OS_BILLING_WATCH_ENABLED === "0") return;
    if (!process.env.MASTER_INBOX_SUPABASE_URL || !(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT)) return;
    const { runBillingWatch } = await import("./lib/clients/billing-watch");
    const r = await runBillingWatch();
    if (r.notified || r.blocked || r.lifted) console.log(`[billing-watch] ${r.notified} notified · ${r.blocked} blocked · ${r.lifted} lifted`);
  };
  const watchSafely = () => { watchBilling().catch((e) => console.error("[billing-watch] failed:", e instanceof Error ? e.message : e)); };
  setTimeout(watchSafely, 45_000).unref?.();
  setInterval(watchSafely, 15 * 60_000).unref?.();

  /*
   * New payments → the bell (6 Nov): a payment no client has, a customer found by email for a client (to confirm), one
   * counted by an automatic name match, a new subscription, a new client nothing in Stripe matches. Read-only on Stripe; writes only os_notifications. Every 5 minutes (the user's
   * choice), Railway only; OS_PAYMENT_WATCH_ENABLED=0 switches it off. See lib/clients/stripe-payment-watch.ts.
   */
  const watchPayments = async () => {
    const { paymentWatchAllowed, runPaymentWatch } = await import("./lib/clients/stripe-payment-watch");
    if (!paymentWatchAllowed()) return;
    const r = await runPaymentWatch();
    if (r.notified) console.log(`[payment-watch] ${r.notified} notified · ${r.checkouts} recent payments`);
  };
  const paymentsSafely = () => { watchPayments().catch((e) => console.error("[payment-watch] failed:", e instanceof Error ? e.message : e)); };
  setTimeout(paymentsSafely, 75_000).unref?.();
  setInterval(paymentsSafely, 5 * 60_000).unref?.();

  /*
   * "A lead is Interested" → Slack (14 Oct, #client-interested-updates). Every
   * minute, conversations newly labelled Interested — by the AI in the
   * standalone inbox or by a person in either app — are posted once each; see
   * lib/tools/master-inbox/interested-alerts.ts. Off until
   * MASTER_INBOX_SLACK_CHANNEL_INTERESTED is set, and posts nothing until
   * migration 0033 has run. Railway only: a local server never posts.
   */
  let interestedRunning = false;
  const sweepInterested = async () => {
    if (interestedRunning) return; // a slow sweep is never overlapped
    if (!process.env.MASTER_INBOX_SUPABASE_URL || !process.env.MASTER_INBOX_SLACK_CHANNEL_INTERESTED) return;
    if (!(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT)) return;
    interestedRunning = true;
    try {
      const { sweepInterestedAlerts } = await import("./lib/tools/master-inbox/interested-alerts");
      const r = await sweepInterestedAlerts();
      if (r.claimed || r.failed || r.errors.length) {
        console.log(`[interested-alerts] ${r.posted} posted · ${r.skipped} skipped · ${r.failed} failed${r.off ? ` · off: ${r.off}` : ""}${r.errors.length ? ` · ${r.errors.join(" | ")}` : ""}`);
      }
    } finally {
      interestedRunning = false;
    }
  };
  const sweepInterestedSafely = () => { sweepInterested().catch((e) => console.error("[interested-alerts] failed:", e instanceof Error ? e.message : e)); };
  setTimeout(sweepInterestedSafely, 30_000).unref?.();
  setInterval(sweepInterestedSafely, 60_000).unref?.();

  /*
   * Tickets (20 Nov): client emails from the team's connected Gmail, every minute — see lib/tools/tickets/runner.ts.
   * Read-only towards Gmail; writes only the OS's own ticket tables. Does nothing until someone connects an inbox
   * (and migration 0053 has run). OS_TICKETS_SYNC=0 switches it off. Railway only.
   */
  let ticketsRunning = false;
  const sweepTickets = async () => {
    if (ticketsRunning) return;
    if (!process.env.MASTER_INBOX_SUPABASE_URL || process.env.OS_TICKETS_SYNC === "0") return;
    if (!(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT)) return;
    ticketsRunning = true;
    try {
      const { runTicketsSync } = await import("./lib/tools/tickets/runner");
      const r = await runTicketsSync();
      const busy = r.synced.filter((s) => s.error || s.stored || s.created || s.mode !== "history");
      if (busy.length || r.woke) {
        console.log(`[tickets] ${busy.map((s) => s.error ? `${s.email}: ${s.error}` : `${s.email}: ${s.mode} ${s.created ?? 0} new · ${s.stored ?? 0} emails · ${s.copies ?? 0} copies · ${s.units ?? 0} units`).join(" | ")}${r.woke ? ` · ${r.woke} snoozes ended` : ""}`);
      }
    } finally {
      ticketsRunning = false;
    }
  };
  const sweepTicketsSafely = () => { sweepTickets().catch((e) => console.error("[tickets] failed:", e instanceof Error ? e.message : e)); };
  setTimeout(sweepTicketsSafely, 45_000).unref?.();
  setInterval(sweepTicketsSafely, 60_000).unref?.();

  /*
   * Introductions that reached their portal late (15 Oct): Master Inbox
   * migration 0078 creates the portal entry when a labelled conversation gets
   * its client afterwards; this sends the three introduction notices once for
   * each — see lib/tools/master-inbox/late-introductions.ts. Nothing before
   * 15 Oct, nothing until migration 0034 has run. Railway only.
   * OS_LATE_INTRO_NOTICES=0 switches it off.
   */
  let lateRunning = false;
  const sweepLate = async () => {
    if (lateRunning) return;
    if (!process.env.MASTER_INBOX_SUPABASE_URL || !(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT)) return;
    lateRunning = true;
    try {
      const { sweepLateIntroductions } = await import("./lib/tools/master-inbox/late-introductions");
      const r = await sweepLateIntroductions();
      if (r.seen || r.failed.length) {
        console.log(`[late-introductions] ${r.notified} notified of ${r.seen}${r.off ? ` · off: ${r.off}` : ""}${r.failed.length ? ` · ${r.failed.join(" | ")}` : ""}`);
      }
    } finally {
      lateRunning = false;
    }
  };
  const sweepLateSafely = () => { sweepLate().catch((e) => console.error("[late-introductions] failed:", e instanceof Error ? e.message : e)); };
  setTimeout(sweepLateSafely, 40_000).unref?.();
  setInterval(sweepLateSafely, 60_000).unref?.();

  /*
   * Interested replies → the brokerage, by Postmark (the approved plan, Oct
   * 2026; lib/tools/master-inbox/relay/). Every minute. Does NOTHING until
   * migration 0035 has run and the switch in Inbox → Settings → Brokerage
   * hand-off is on — and then only PRACTISES (records what it would have sent,
   * to whom) until practice mode is off there, the brokerage's own switch is
   * on, POSTMARK_SERVER_TOKEN is set and OS_BROKERAGE_RELAY_LIVE_SEND=1.
   * Railway only: a local server never runs it. OS_BROKERAGE_RELAY=0 stops it.
   */
  let relayRunning = false;
  const sweepRelay = async () => {
    if (relayRunning) return;
    if (process.env.OS_BROKERAGE_RELAY === "0") return;
    if (!process.env.MASTER_INBOX_SUPABASE_URL || !(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT)) return;
    relayRunning = true;
    try {
      const { sweepBrokerageRelay } = await import("./lib/tools/master-inbox/relay/relay");
      const r = await sweepBrokerageRelay();
      if (r.claimed || r.rechecked || r.followUps || r.bounced || r.errors.length) {
        const outcomes = Object.entries(r.outcomes).map(([k, v]) => `${v} ${k}`).join(" · ") || "nothing decided";
        console.log(`[brokerage-relay] ${outcomes}${r.bounced ? ` · ${r.bounced} bounced` : ""}${r.errors.length ? ` · ${r.errors.join(" | ")}` : ""}`);
      }
    } finally {
      relayRunning = false;
    }
  };
  const sweepRelaySafely = () => { sweepRelay().catch((e) => console.error("[brokerage-relay] failed:", e instanceof Error ? e.message : e)); };
  setTimeout(sweepRelaySafely, 50_000).unref?.();
  setInterval(sweepRelaySafely, 60_000).unref?.();

  /*
   * The My Agents / DNC campaign clean-up (lib/clients/campaign-lists/) is
   * retired and no longer scheduled (27 Oct, the user: "we do not have to
   * remove the lead from campaigns. blacklisting and unsubscribing is
   * enough"). It never left practice: nothing was ever removed.
   */

  /*
   * The new portal's markets, kept warm (27 Oct; lib/crm-preview/market.ts
   * warmMarkets): the Demo, clients in Onboarding and the portals used in the
   * last two days are held in memory with their filter lists loaded, so a
   * client watching an onboarding call never waits for the first load. Every
   * two minutes, Railway only; reads only. OS_MARKET_MEMORY=0 switches it off.
   */
  let warmRunning = false;
  const warmMarketsNow = async () => {
    if (warmRunning || process.env.OS_MARKET_MEMORY === "0") return;
    if (!process.env.MASTER_INBOX_SUPABASE_URL || !(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT)) return;
    warmRunning = true;
    try {
      const { warmMarkets } = await import("./lib/crm-preview/market");
      await warmMarkets();
    } finally {
      warmRunning = false;
    }
  };
  const warmMarketsSafely = () => { warmMarketsNow().catch((e) => console.error("[market-memory] warm failed:", e instanceof Error ? e.message : e)); };
  setTimeout(warmMarketsSafely, 60_000).unref?.();
  setInterval(warmMarketsSafely, 120_000).unref?.();

  /*
   * Pay per lead (26 Oct; lib/clients/usage-billing/). Does not exist unless
   * OS_USAGE_BILLING_ENABLED=1 is set AND it runs on Railway. Then, for each
   * enabled client's ended periods, it records previews, unless:
   *   - OS_USAGE_BILLING_CHARGE=1 and a Stripe TEST key: a test client is charged
   *     in test mode (OS_USAGE_BILLING_STRIPE_KEY — a live key is refused);
   *   - OS_USAGE_BILLING_LIVE_AUTO=1 and the live key: a LIVE client is charged
   *     (4 Nov, the client's decision), if every lead reached its inbox;
   *     otherwise held for a person (billing.ts).
   * Hourly; a period is billed once however many replicas run it (the period
   * row's claim).
   */
  const { schedulerAllowed } = await import("./lib/clients/usage-billing/model").catch((e: unknown) => {
    console.error("[instrumentation] usage billing did not start:", e instanceof Error ? e.message : e);
    return { schedulerAllowed: () => false };
  });
  if (schedulerAllowed(process.env)) {
    let usageRunning = false;
    const runUsage = async () => {
      if (usageRunning || !schedulerAllowed(process.env)) return;
      usageRunning = true;
      try {
        const { runUsageBilling } = await import("./lib/clients/usage-billing/billing");
        const { usageBillingLiveKey } = await import("./lib/clients/usage-billing/live-key");
        const { usageStripe } = await import("./lib/clients/usage-billing/stripe");
        const r = await runUsageBilling({ liveStripe: () => usageStripe(usageBillingLiveKey(), fetch, "live") });
        // Every run, even a quiet one: the log is how anyone can tell the hourly run is alive.
        console.log(`[usage-billing] ${r.clients} client(s) · ${r.previews} preview(s) · ${r.charged} charged · ${r.held} held · ${r.refused} refused${r.errors.length ? ` · ${r.errors.join(" | ")}` : ""}`);
      } finally {
        usageRunning = false;
      }
    };
    const runUsageSafely = () => { runUsage().catch((e) => console.error("[usage-billing] failed:", e instanceof Error ? e.message : e)); };

    /*
     * Lead and spend caps (5 Nov; usage-billing/caps.ts). Every 15 minutes, so a client that hits its cap stops
     * emailing soon after. Without OS_LEAD_CAPS=1 it only logs what it would do.
     */
    let capsRunning = false;
    const runCaps = async () => {
      if (capsRunning || !schedulerAllowed(process.env)) return;
      capsRunning = true;
      try {
        const { runLeadCaps } = await import("./lib/clients/usage-billing/caps");
        const r = await runLeadCaps();
        console.log(`[lead-caps] ${r.live ? "live" : "dry run"} · ${r.clients} client(s) · ${r.reached} at cap · ${r.paused} paused · ${r.restarted} restarted${r.notes.length ? ` · ${r.notes.join(" | ").slice(0, 500)}` : ""}${r.errors.length ? ` · errors: ${r.errors.join(" | ").slice(0, 300)}` : ""}`);
      } finally {
        capsRunning = false;
      }
    };
    const runCapsSafely = () => { runCaps().catch((e) => console.error("[lead-caps] failed:", e instanceof Error ? e.message : e)); };
    setTimeout(runCapsSafely, 120_000).unref?.();
    setInterval(runCapsSafely, 15 * 60_000).unref?.();
    setTimeout(runUsageSafely, 120_000).unref?.();
    setInterval(runUsageSafely, 60 * 60_000).unref?.();
  }

  /*
   * A portal's Prospects kept in step with the client's campaign (2 Nov; lib/clients/prospect-sync/): every minute,
   * the changes the portals recorded — an agent added goes into the client's Prospects campaign (a new client's first
   * campaign, a draft, is made here once), one removed comes out of the client's campaigns. Railway only, and only
   * with OS_PROSPECT_SYNC=1 (while OS_PROSPECT_SYNC_ONLY lists portals, only theirs). A slow run is never overlapped;
   * each change is claimed before anything is done, so replicas never do the same work.
   */
  let prospectsRunning = false;
  const syncProspects = async () => {
    if (prospectsRunning || process.env.OS_PROSPECT_SYNC !== "1") return;
    if (!process.env.MASTER_INBOX_SUPABASE_URL || !(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT)) return;
    prospectsRunning = true;
    try {
      const { runProspectSync } = await import("./lib/clients/prospect-sync/run");
      const r = await runProspectSync();
      if (r.claimed || r.notes.length) {
        console.log(`[prospect-sync] ${r.claimed} claimed · ${r.done} done · ${r.skipped} skipped · ${r.waiting} waiting · ${r.failed} failed${r.notes.length ? ` · ${r.notes.slice(0, 5).join(" | ")}` : ""}`);
      }
    } finally {
      prospectsRunning = false;
    }
  };
  const syncProspectsSafely = () => { syncProspects().catch((e) => console.error("[prospect-sync] failed:", e instanceof Error ? e.message : e)); };
  setTimeout(syncProspectsSafely, 50_000).unref?.();
  setInterval(syncProspectsSafely, 60_000).unref?.();

  /*
   * Agents from the agent database into a campaign, asked through Claude (28 Nov; lib/clients/campaign-agents/run.ts):
   * every minute, each job's next page of agents collected, or its next batch added. Railway only; OS_CAMPAIGN_AGENTS=0
   * pauses it (the jobs wait, nothing is lost). A slow run is never overlapped; every item is claimed before it is worked.
   */
  let agentJobsRunning = false;
  const runAgentJobs = async () => {
    if (agentJobsRunning || process.env.OS_CAMPAIGN_AGENTS === "0") return;
    if (!process.env.MASTER_INBOX_SUPABASE_URL || !(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT)) return;
    agentJobsRunning = true;
    try {
      const { runCampaignAgentJobs } = await import("./lib/clients/campaign-agents/run");
      const r = await runCampaignAgentJobs();
      if (r.jobs) console.log(`[campaign-agents] ${r.jobs} job(s) · ${r.collected} collected · ${r.claimed} worked${r.finished.length ? ` · finished ${r.finished.join(",")}` : ""}${r.notes.length ? ` · ${r.notes.slice(0, 3).join(" | ")}` : ""}`);
    } finally {
      agentJobsRunning = false;
    }
  };
  const runAgentJobsSafely = () => { runAgentJobs().catch((e) => console.error("[campaign-agents] failed:", e instanceof Error ? e.message : e)); };
  setTimeout(runAgentJobsSafely, 55_000).unref?.();
  setInterval(runAgentJobsSafely, 60_000).unref?.();

  /*
   * The billing-cycle pause (20 Nov; lib/tools/client-health/cycle-pause.ts): every 15 minutes, a client whose billing
   * cycle reached its required introductions has its sending campaigns paused, once per cycle, never restarted by
   * itself. Railway only. Without OS_CYCLE_PAUSE=1 it pauses nothing and writes nothing: the log says what it would do.
   */
  const { cyclePauseScheduled } = await import("./lib/tools/client-health/cycle-pause-model").catch((e: unknown) => {
    console.error("[instrumentation] billing-cycle pause did not start:", e instanceof Error ? e.message : e);
    return { cyclePauseScheduled: () => false };
  });
  if (cyclePauseScheduled(process.env)) {
    let cycleRunning = false;
    const runCycle = async () => {
      if (cycleRunning) return;
      cycleRunning = true;
      try {
        const { runCyclePauses } = await import("./lib/tools/client-health/cycle-pause");
        const r = await runCyclePauses();
        if (r.reached || r.paused || r.notes.length || r.errors.length) {
          console.log(`[cycle-pause] ${r.live ? "live" : "dry run"} · ${r.clients} at target · ${r.reached} newly reached · ${r.paused} paused · ${r.leftRunning} left running${r.notes.length ? ` · ${r.notes.join(" | ").slice(0, 1500)}` : ""}${r.errors.length ? ` · errors: ${r.errors.join(" | ").slice(0, 500)}` : ""}`);
        }
      } finally {
        cycleRunning = false;
      }
    };
    const runCycleSafely = () => { runCycle().catch((e) => console.error("[cycle-pause] failed:", e instanceof Error ? e.message : e)); };
    setTimeout(runCycleSafely, 150_000).unref?.();
    setInterval(runCycleSafely, 15 * 60_000).unref?.();
  }
}
