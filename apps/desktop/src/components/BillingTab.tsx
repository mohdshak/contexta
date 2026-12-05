import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Coins,
  CreditCard,
  Crown,
  ExternalLink,
  Loader2,
  PlusCircle,
  RefreshCw,
  Sparkles,
  Zap,
} from "lucide-react";
import {
  API_BASE_URL,
  type DesktopBillingSummary,
  createBillingPortalUrl,
  createCheckoutUrl,
  fetchBillingSummary,
} from "../lib/api";
import type { PackId, PaidPlanId, UserProfileState } from "../types";

interface BillingTabProps {
  profile: UserProfileState | null;
  checkoutSignal?: number;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function BillingTab({ profile, checkoutSignal = 0 }: BillingTabProps) {
  const [summary, setSummary] = useState<DesktopBillingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchBillingSummary();
      setSummary(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load billing summary.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [
    load,
    checkoutSignal,
    profile?.plan,
    profile?.subscriptionCreditsRemaining,
    profile?.topupCreditsRemaining,
  ]);

  async function startCheckout(payload: {
    kind: "subscription" | "topup";
    planId?: PaidPlanId;
    packId?: PackId;
  }) {
    const key = payload.planId || payload.packId || payload.kind;
    setBusyId(key);
    setError(null);
    try {
      const url = await createCheckoutUrl(payload);
      await window.contexta.openStripeCheckout(url);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open Stripe Checkout.");
    } finally {
      setBusyId(null);
    }
  }

  async function openPortal() {
    setBusyId("portal");
    setError(null);
    try {
      const url = await createBillingPortalUrl();
      await window.contexta.openExternal(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open Customer Portal.");
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !summary) {
    return (
      <div className="flex-1 flex items-center justify-center gap-2 text-xs text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
        <span>Loading plans &amp; credit wallet...</span>
      </div>
    );
  }

  const currentPlan = summary?.user.plan ?? profile?.plan ?? "free";
  const planMeta = summary?.catalog.plans.find((p) => p.id === currentPlan);
  const allowance = planMeta?.monthlyCredits ?? 15;
  const subRem = summary?.user.subscriptionCreditsRemaining ?? profile?.subscriptionCreditsRemaining ?? 0;
  const topupRem = summary?.user.topupCreditsRemaining ?? profile?.topupCreditsRemaining ?? 0;
  const totalRem = subRem + topupRem;
  const subPct = Math.min(100, Math.round((subRem / Math.max(1, allowance)) * 100));

  return (
    <div className="flex-1 overflow-y-auto contexta-scroll p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Current Wallet Card */}
        <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-200">
                  <Crown className="h-3 w-3 text-amber-400" />
                  {planMeta?.name ?? "Free"} Plan
                </span>
                {summary?.user.subscriptionStatus && (
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300 capitalize">
                    {summary.user.subscriptionStatus.replace("_", " ")}
                  </span>
                )}
              </div>
              <div className="text-2xl font-semibold text-white flex items-center gap-2">
                <Coins className="h-5 w-5 text-amber-400" />
                {totalRem.toLocaleString()} credits available
              </div>
              <p className="text-[11px] text-slate-400">
                Active AI model:{" "}
                <strong className="text-slate-200">{planMeta?.modelLabel ?? "Gemini 3.5 Flash Lite"}</strong>
                {summary?.user.currentPeriodEnd
                  ? summary.user.cancelAtPeriodEnd
                    ? ` · Cancels ${formatShortDate(summary.user.currentPeriodEnd)}`
                    : ` · Renews ${formatShortDate(summary.user.currentPeriodEnd)}`
                  : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void load()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5 transition"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              {summary?.user.hasPortalAccess && (
                <button
                  type="button"
                  disabled={busyId === "portal"}
                  onClick={() => void openPortal()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-100 hover:bg-indigo-500/25 disabled:opacity-50 transition"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  {busyId === "portal" ? "Opening..." : "Manage Subscription"}
                </button>
              )}
              <button
                type="button"
                onClick={() => void window.contexta.openExternal(`${API_BASE_URL}/billing`)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5 transition"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Web Billing
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Monthly Plan Credits</span>
                <span className="text-white font-semibold">
                  {subRem.toLocaleString()} / {allowance.toLocaleString()}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400"
                  style={{ width: `${subPct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">Spent first each billing cycle.</p>
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Add-On Credit Reserve</span>
                <span className="text-emerald-300 font-semibold">
                  {topupRem.toLocaleString()} cr
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Purchased top-up packs never expire and stack cleanly on top of any plan.
              </p>
            </div>
          </div>

          {summary && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span>Usage costs:</span>
              <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-slate-200">
                Text · {summary.catalog.creditCosts.analyze_text} cr
              </span>
              <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-slate-200">
                Chat / AI Action · {summary.catalog.creditCosts.chat_followup} cr
              </span>
              <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-slate-200">
                URL · {summary.catalog.creditCosts.analyze_url} cr
              </span>
              <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-slate-200">
                Crop · {summary.catalog.creditCosts.analyze_region} cr
              </span>
              <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-slate-200">
                Screen · {summary.catalog.creditCosts.analyze_screen} cr
              </span>
            </div>
          )}
        </div>

        {/* Subscription Plans */}
        {summary && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-white">Subscription Plans</h2>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              {summary.catalog.plans.map((plan) => {
                const isCurrent = plan.id === currentPlan;
                return (
                  <div
                    key={plan.id}
                    className={`rounded-2xl border p-4 flex flex-col justify-between space-y-4 ${
                      plan.popular
                        ? "border-indigo-500/60 bg-gradient-to-b from-indigo-950/50 to-slate-900/90"
                        : "border-white/10 bg-slate-900/60"
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-white">{plan.name}</span>
                        {isCurrent && (
                          <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-300">
                            Current
                          </span>
                        )}
                      </div>
                      <div className="text-xl font-semibold text-white">
                        ${plan.priceMonthlyUsd}
                        <span className="text-[11px] font-normal text-slate-400">
                          {plan.priceMonthlyUsd === 0 ? " / forever" : " / mo"}
                        </span>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-slate-950/60 px-2.5 py-1.5 text-[11px] flex items-center justify-between">
                        <span className="text-slate-200 font-medium">
                          {plan.monthlyCredits.toLocaleString()} cr/mo
                        </span>
                        <span className="text-[10px] text-indigo-300">{plan.modelLabel}</span>
                      </div>
                      <ul className="space-y-1.5 text-[11px] text-slate-300">
                        {plan.features.map((f) => (
                          <li key={f} className="flex items-start gap-1.5">
                            <Check className="h-3 w-3 text-indigo-400 shrink-0 mt-0.5" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {plan.id === "free" ? (
                      <div className="rounded-xl border border-white/10 px-3 py-1.5 text-center text-[11px] text-slate-500">
                        {isCurrent ? "Active Base Plan" : "Free Tier"}
                      </div>
                    ) : isCurrent ? (
                      <button
                        type="button"
                        disabled={!summary.user.hasPortalAccess || busyId === "portal"}
                        onClick={() => void openPortal()}
                        className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50 transition"
                      >
                        {summary.user.hasPortalAccess ? "Manage Plan" : "Active Plan"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!plan.configured || busyId !== null}
                        onClick={() =>
                          void startCheckout({
                            kind: "subscription",
                            planId: plan.id as PaidPlanId,
                          })
                        }
                        className={`w-full rounded-xl px-3 py-1.5 text-[11px] font-semibold transition disabled:opacity-50 ${
                          plan.popular
                            ? "bg-indigo-500 text-white hover:bg-indigo-400"
                            : "bg-white/10 text-white hover:bg-white/20"
                        }`}
                      >
                        {busyId === plan.id
                          ? "Opening..."
                          : plan.configured
                            ? `Subscribe · $${plan.priceMonthlyUsd}/mo`
                            : "Price Not Configured"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Credit Top-Up Add-Ons */}
        {summary && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <Zap className="h-4 w-4 text-amber-400" />
              One-Time Credit Top-Ups
            </h2>
            <div className="grid gap-3 md:grid-cols-3">
              {summary.catalog.packs.map((pack) => (
                <div
                  key={pack.id}
                  className="rounded-2xl border border-white/10 bg-slate-900/60 p-4 flex flex-col justify-between space-y-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-white">{pack.name}</span>
                      {pack.badge && (
                        <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200">
                          {pack.badge}
                        </span>
                      )}
                    </div>
                    <div className="text-xl font-semibold text-white">
                      ${pack.priceUsd}{" "}
                      <span className="text-[11px] font-normal text-slate-400">one-time</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{pack.description}</p>
                  </div>

                  <button
                    type="button"
                    disabled={!pack.configured || busyId !== null}
                    onClick={() => void startCheckout({ kind: "topup", packId: pack.id })}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-100 hover:bg-indigo-500/25 disabled:opacity-50 transition"
                  >
                    <PlusCircle className="h-3.5 w-3.5" />
                    {busyId === pack.id
                      ? "Opening..."
                      : pack.configured
                        ? `Buy ${pack.credits.toLocaleString()} Credits`
                        : "Price Not Configured"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent Ledger */}
        {summary && (
          <div className="space-y-2.5">
            <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              Recent Credit Activity
            </h2>
            <div className="rounded-2xl border border-white/10 bg-slate-900/60 overflow-hidden">
              {summary.ledger.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No credit activity recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-white/5 text-xs">
                  {summary.ledger.slice(0, 12).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-slate-200 font-medium truncate">{entry.reason}</div>
                        <div className="text-[10px] text-slate-500 capitalize">
                          {entry.bucket} wallet · {formatShortDate(entry.createdAt) || "Just now"}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-semibold ${
                            entry.amount >= 0 ? "text-emerald-400" : "text-slate-300"
                          }`}
                        >
                          {entry.amount >= 0 ? `+${entry.amount}` : entry.amount} cr
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {(entry.subscriptionAfter + entry.topupAfter).toLocaleString()} left
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

