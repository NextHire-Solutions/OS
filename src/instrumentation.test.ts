/*
 * The boot hook (audit, 30 Nov; 23 Nov J12): one registration that throws must not stop the ones after it, nor make
 * register() reject — Next fails every request on a rejected instrumentation register().
 *
 * Every scheduler module is mocked: nothing starts, nothing is read. The interval jobs register() also sets up are
 * unref'd and gated on Railway / MASTER_INBOX_SUPABASE_URL, both unset here.
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

const started: string[] = [];
const ok = (name: string) => () => { started.push(name); return "started"; };

mock.module("./lib/tools/analytics/sync/scheduler", { namedExports: { ensureScheduler: ok("analytics") } });
mock.module("./lib/tools/client-health/sync/scheduler", {
  namedExports: { ensureClientHealthScheduler: () => { throw new Error("CLIENT_HEALTH_DB=master-inbox needs MASTER_INBOX_SUPABASE_URL"); } },
});
mock.module("./lib/tools/master-inbox/sync/scheduler", { namedExports: { ensureCronScheduler: ok("master-inbox") } });
mock.module("./lib/tools/onboarding/scheduler", { namedExports: { ensureOnboardingScheduler: ok("onboarding") } });
mock.module("./lib/reconcile/scheduler", { namedExports: { ensureReconcileScheduler: ok("reconcile") } });
mock.module("./lib/clients/usage-billing/model", { namedExports: { schedulerAllowed: () => { started.push("usage-billing checked"); return false; } } });
mock.module("./lib/tools/client-health/cycle-pause-model", { namedExports: { cyclePauseScheduled: () => { started.push("cycle-pause checked"); return false; } } });

for (const k of ["OS_BACKGROUND_DISABLED", "MASTER_INBOX_SUPABASE_URL", "RAILWAY_ENVIRONMENT", "RAILWAY_ENVIRONMENT_NAME"]) delete process.env[k];
process.env.NEXT_RUNTIME = "nodejs";

const { register } = await import("./instrumentation.ts");

test("a scheduler that throws while starting leaves every later job registered, and register() resolves", async () => {
  const errors = mock.method(console, "error", () => {});
  mock.method(console, "log", () => {});
  await register();
  assert.deepEqual(started, ["analytics", "master-inbox", "onboarding", "reconcile", "usage-billing checked", "cycle-pause checked"]);
  assert.match(String(errors.mock.calls[0]?.arguments.join(" ")), /client-health scheduler did not start/);
});
