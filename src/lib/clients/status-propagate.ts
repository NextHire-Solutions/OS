import "server-only";

import { updateAnalyticsClient } from "./analytics-direct";
import { updateClientRow } from "@/lib/tools/client-health/clientWrites";
import { getSupabase as getClientHealthDb } from "@/lib/tools/client-health/supabase";
import { pushPortalStatus } from "@/lib/portals/status-push";
import { pauseCampaignsForClient } from "./pause-campaigns";
import { billingEnabled, syncBillingForClient } from "./stripe-billing-live";
import { otherCollectingSubscriptions } from "./billing-account";
import type { ClientStatus } from "./client-status";
import type { OsClient } from "./os-clients";
import { getOnboardingDb } from "@/lib/tools/onboarding/db";
import { analyticsSecondRows, miRowsFor, writeMiStatusMirror } from "./mi-status-mirror";

/*
 * CHANGE ONCE -> UPDATE EVERYWHERE, for a client's status.
 *
 * The architecture spec's §10 and §21: a status is changed in one place, and
 * every system that needs to know follows. Until now the OS recorded the
 * status and told nobody, which made it a note in a table rather than a
 * decision — and in practice meant a churned client kept an open portal until
 * somebody remembered.
 *
 * ---------------------------------------------------------------------------
 * THE ORDER IS LOAD-BEARING
 *
 *   1. Client Health   the status feed Master Inbox reads
 *   2. Analytics       independent, no reader downstream
 *   3. Portal nudge    makes Master Inbox re-read the feed
 *
 * The nudge must come AFTER Client Health, not with it. Master Inbox does not
 * take a status in the nudge — it re-reads the feed and reconciles from what
 * it finds. Nudging first would make it read the status we are replacing, and
 * the portal would settle on the old answer with everything reporting success.
 *
 * ---------------------------------------------------------------------------
 * THE STANDALONE TOOLS KEEP WORKING
 *
 * Nothing here replaces the Client Health -> Master Inbox push. That path
 * stays, because the tools are still used directly and will be. This adds a
 * second entry point rather than a replacement: a status set in Client Health
 * still propagates on its own, and a status set here lands in Client Health
 * and then travels the same road.
 *
 * ---------------------------------------------------------------------------
 * FAILURE IS PER-LEG, AND ALWAYS REPORTED
 *
 * The os_clients write has already committed by the time this runs. A tool
 * being down must not undo it or fail the request — but it must not be
 * silent either, or the screen would claim a propagation that never happened.
 * Every leg returns its own outcome and the caller shows them.
 */

export type PropagationTool = "client_health" | "database" | "analytics" | "master_inbox" | "portal" | "campaigns" | "billing";

export interface PropagationLeg {
  tool: PropagationTool;
  label: string;
  ok: boolean;
  /** Set when the leg did not apply — e.g. the client has no row in that tool. */
  skipped?: string;
  error?: string;
}

export interface PropagationResult {
  legs: PropagationLeg[];
  /** True when nothing failed. Skipped legs are not failures. */
  ok: boolean;
}

const LABELS: Record<PropagationTool, string> = {
  client_health: "Client Health",
  database: "Database",
  analytics: "Analytics",
  master_inbox: "Master Inbox",
  portal: "Client portal",
  campaigns: "Campaigns",
  billing: "Billing",
};

const leg = (
  tool: PropagationTool,
  over: Partial<PropagationLeg> = {},
): PropagationLeg => ({ tool, label: LABELS[tool], ok: true, ...over });

export async function propagateStatus(
  client: Pick<OsClient, "id" | "name" | "links" | "aliases"> & {
    record?: Pick<OsClient["record"], "stripeSubscriptionId">;
  },
  status: ClientStatus,
): Promise<PropagationResult> {
  const legs: PropagationLeg[] = [];
  // Where this client lives in each tool, as os_clients recorded it.
  const chClientId = client.links.clientHealth;
  const anClientId = client.links.analytics;

  /* ------------------------------------------------- 1. Client Health ---- */
  let healthWritten = false;
  if (!chClientId) {
    legs.push(
      leg("client_health", {
        skipped:
          "No Client Health record is linked to this client, so there is nothing to update there.",
      }),
    );
  } else {
    try {
      const res = await updateClientRow(getClientHealthDb(), {
        id: chClientId,
        status,
      });
      if (res.ok) {
        healthWritten = true;
        legs.push(leg("client_health"));
      } else {
        legs.push(leg("client_health", { ok: false, error: res.error }));
      }
    } catch (error) {
      legs.push(
        leg("client_health", {
          ok: false,
          error: error instanceof Error ? error.message : "Client Health write failed",
        }),
      );
    }
  }

  /* ------------------------------------------------ 1b. Database ------ */
  /*
   * The Database's own status column (orch_clients.health_status), written
   * now — the client, 30 Sep: "database status should be synced instantly, it
   * should not wait for cron". It used to follow Client Health on the
   * Onboarding scheduler's daily pass, so a client paused here read "active"
   * in the Database for up to a day. The daily pass still runs, and now finds
   * nothing to change.
   */
  const orchClientId = client.links.onboarding;
  if (!orchClientId) {
    legs.push(leg("database", { skipped: "No Database record is linked to this client." }));
  } else {
    try {
      const { data, error } = await getOnboardingDb().from("orch_clients")
        .update({ health_status: status, updated_at: new Date().toISOString() })
        .eq("id", orchClientId).select("id");
      if (error) legs.push(leg("database", { ok: false, error: error.message }));
      else if (!data?.length) legs.push(leg("database", { ok: false, error: "The linked Database record was not found." }));
      else legs.push(leg("database"));
    } catch (error) {
      legs.push(leg("database", { ok: false, error: error instanceof Error ? error.message : "Database write failed" }));
    }
  }

  /* ----------------------------------------------------- 2. Analytics ---- */
  if (!anClientId) {
    legs.push(
      leg("analytics", {
        skipped: "No Analytics record is linked to this client.",
      }),
    );
  } else {
    try {
      // Straight into Analytics' database (analytics-direct.ts) — the same
      // write the standalone app's PATCH /api/clients/:id made.
      await updateAnalyticsClient(anClientId, { status });
      // A second portal's row (e.g. "SERHANT. PA 15M+") follows its client.
      for (const id of await analyticsSecondRows({ id: client.id, name: client.name, aliases: client.aliases, anClientId })) {
        await updateAnalyticsClient(id, { status });
      }
      legs.push(leg("analytics"));
    } catch (error) {
      legs.push(
        leg("analytics", {
          ok: false,
          error: error instanceof Error ? error.message : "Analytics write failed",
        }),
      );
    }
  }

  /* ------------------------------------------ 2b. Master Inbox status --- */
  /*
   * Master Inbox's own `clients.status` column, which nothing kept current.
   * Only that column is written — the portal itself follows the nudge below.
   */
  try {
    const ids = await miRowsFor({ id: client.id, name: client.name, aliases: client.aliases, miClientId: client.links.masterInbox });
    if (!ids.length) {
      legs.push(leg("master_inbox", { skipped: "No Master Inbox record is linked to this client." }));
    } else {
      await writeMiStatusMirror(ids, status);
      legs.push(leg("master_inbox"));
    }
  } catch (error) {
    legs.push(leg("master_inbox", { ok: false, error: error instanceof Error ? error.message : "Master Inbox write failed" }));
  }

  /* --------------------------------------------------- 3. Portal nudge --- */
  /*
   * Only worth firing when Client Health actually changed: Master Inbox
   * reconciles from that feed, so a nudge after a failed or skipped health
   * write would re-read the same answer and report a confident no-op.
   */
  if (healthWritten) {
    pushPortalStatus(`${client.name} -> ${status}`);
    legs.push(leg("portal"));
  } else {
    legs.push(
      leg("portal", {
        skipped:
          "The portal follows the Client Health status feed, which was not updated — so there is nothing new for it to read.",
      }),
    );
  }

  /* ------------------------------------------------ 4. Campaigns -------- */
  /*
   * Pause the client's campaigns when they pause or churn -- §21 steps 8 and 9,
   * decided: a paused or churned client's campaigns are PAUSED, never deleted.
   *
   * Runs LAST, and its failure does not undo anything before it. The status
   * change has already committed and the portal is already shut; a campaign
   * platform being unreachable must not make the client look active again. It
   * is reported, not swallowed.
   *
   * Only ever pauses. Reactivation does not resume: on EmailBison resume does
   * not restore a previous state, it QUEUES the campaign to send, so a client
   * coming back would start emailing everyone still attached to their
   * campaigns without anyone choosing to. That stays a human decision.
   */
  if (status !== "paused" && status !== "churned") {
    legs.push(
      leg("campaigns", {
        skipped: `Campaigns are only paused when a client pauses or churns; this client is ${status}.`,
      }),
    );
  } else {
    try {
      const result = await pauseCampaignsForClient(
        { id: client.id, name: client.name, aliases: client.aliases, anClientId },
        { apply: true },
      );
      if (result.error) {
        legs.push(leg("campaigns", { ok: false, error: result.error }));
      } else if (result.plan.pausable.length === 0) {
        legs.push(
          leg("campaigns", {
            skipped:
              result.plan.skipped.length === 0
                ? "This client has no campaigns."
                : `Nothing to pause — all ${result.plan.skipped.length} campaigns are already stopped.`,
          }),
        );
      } else {
        const failed = result.results.filter((r) => !r.ok);
        legs.push(
          leg("campaigns", {
            ok: failed.length === 0,
            error: failed.length
              ? `${failed.length} of ${result.results.length} could not be paused: ` +
                failed.map((f) => `${f.campaign.name} (${f.error ?? "refused"})`).join("; ")
              : undefined,
          }),
        );
      }
    } catch (error) {
      legs.push(
        leg("campaigns", {
          ok: false,
          error: error instanceof Error ? error.message : "Campaign pause failed",
        }),
      );
    }
  }

  /*
   * 5. BILLING — pause on paused and churned, resume on active and onboarding.
   *
   * Last, and deliberately so: it is the only leg that touches money, and
   * every other system should already reflect the new status by the time it
   * runs. A Stripe outage then costs the billing change alone rather than
   * stranding the propagation half-done.
   *
   * NEVER CANCELS. The decision, as given: "it should not be canceled or
   * deleted. just a simple subscription pause so that we can resume or reverse
   * this action later." That reversibility is the whole reason billing can
   * join the other legs at all — see stripe-billing.ts, where a test asserts
   * no code path can send a cancellation.
   *
   * There is no backfill anywhere: this fires on a status CHANGE and nothing
   * sweeps existing clients. A subscription somebody paused by hand stays
   * paused until that client's status actually moves.
   */
  if (!billingEnabled()) {
    legs.push(
      leg("billing", {
        skipped: "Billing sync is off (OS_STRIPE_BILLING_ENABLED is not 1).",
      }),
    );
  } else {
    const subscriptionId = client.record?.stripeSubscriptionId ?? null;
    try {
      const out = await syncBillingForClient(subscriptionId, status);
      /*
       * Paused or churned: every OTHER subscription the client owns that is
       * still collecting is paused too (6 Oct — 54 Realty pays through two).
       * Never on the way back to active: only the record's resumes.
       */
      const extra: string[] = [];
      const extraFailed: string[] = [];
      if (status === "paused" || status === "churned") {
        try {
          for (const sid of await otherCollectingSubscriptions(client.id, subscriptionId)) {
            const r = await syncBillingForClient(sid, status);
            if (!r.ok) extraFailed.push(`${sid}: ${r.error ?? r.decision.reason}`);
            else if (r.changed) extra.push(sid);
          }
        } catch (e) {
          extraFailed.push(e instanceof Error ? e.message : "the client's other subscriptions could not be read");
        }
      }
      if (!out.ok || extraFailed.length) {
        legs.push(leg("billing", { ok: false, error: [out.ok ? null : out.error ?? out.decision.reason, ...extraFailed].filter(Boolean).join("; ") }));
      } else if (!out.changed && !extra.length) {
        legs.push(leg("billing", { skipped: out.decision.reason }));
      } else {
        legs.push(leg("billing"));
      }
    } catch (error) {
      legs.push(
        leg("billing", {
          ok: false,
          error: error instanceof Error ? error.message : "Billing sync failed",
        }),
      );
    }
  }

  return { legs, ok: legs.every((l) => l.ok) };
}
