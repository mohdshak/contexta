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
  const [browserNotice, setBrowserNotice] = useState<string | null>(null);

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
    setBrowserNotice(null);
    try {
      const url = await createCheckoutUrl(payload);
      await window.contexta.openExternal(url);
      setBrowserNotice(
        "Checkout opened in your browser (supports Apple Pay, Google Pay, Link, cards & regional payment methods). Credits update automatically once payment completes."
      );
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
      <div className="flex-1 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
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
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
            {error}
          </div>
        )}

        {browserNotice && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-indigo-800">
            <span>{browserNotice}</span>
            <button
              type="button"
              onClick={() => void load()}
              className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 transition"
            >
              Refresh Balance
            </button>
          </div>
        )}

        {/* Current Wallet Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                  <Crown className="h-3 w-3 text-amber-500" />
                  {planMeta?.name ?? "Free"} Plan
                </span>
                {summary?.user.subscriptionStatus && (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 capitalize">
                    {summary.user.subscriptionStatus.replace("_", " ")}
                  </span>
                )}
              </div>
              <div className="text-2xl font-semibold text-slate-900 flex items-center gap-2">
                <Coins className="h-5 w-5 text-amber-500" />
                {totalRem.toLocaleString()} credits available
              </div>
              <p className="text-[11px] text-slate-500">
                Active AI model:{" "}
                <strong className="text-slate-800">{planMeta?.modelLabel ?? "Gemini 3.5 Flash Lite"}</strong>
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
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 transition"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              {summary?.user.hasPortalAccess && (
                <button
                  type="button"
                  disabled={busyId === "portal"}
                  onClick={() => void openPortal()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 transition"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  {busyId === "portal" ? "Opening..." : "Manage Subscription"}
                </button>
              )}
              <button
                type="button"
                onClick={() => void window.contexta.openExternal(`${API_BASE_URL}/billing`)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 transition"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Web Billing
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">Monthly Plan Credits</span>
                <span className="text-slate-900 font-semibold">
                  {subRem.toLocaleString()} / {allowance.toLocaleString()}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-cyan-500"
                  style={{ width: `${subPct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">Spent first each billing cycle.</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">Add-On Credit Reserve</span>
                <span className="text-emerald-700 font-semibold">
                  {topupRem.toLocaleString()} cr
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Purchased top-up packs never expire and stack cleanly on top of any plan.
              </p>
            </div>
          </div>

          {summary && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
              <span>Usage costs:</span>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                Text · {summary.catalog.creditCosts.analyze_text} cr
              </span>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                Chat / AI Action · {summary.catalog.creditCosts.chat_followup} cr
              </span>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                URL · {summary.catalog.creditCosts.analyze_url} cr
              </span>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                Crop · {summary.catalog.creditCosts.analyze_region} cr
              </span>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                Screen · {summary.catalog.creditCosts.analyze_screen} cr
              </span>
            </div>
          )}
        </div>

        {/* Subscription Plans */}
        {summary && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Subscription Plans</h2>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              {summary.catalog.plans.map((plan) => {
                const isCurrent = plan.id === currentPlan;
                return (
                  <div
                    key={plan.id}
                    className={`rounded-2xl border p-4 flex flex-col justify-between space-y-4 bg-white shadow-sm ${
                      plan.popular
                        ? "border-indigo-400 ring-1 ring-indigo-500/20"
                        : "border-slate-200"
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-900">{plan.name}</span>
                        {isCurrent && (
                          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                            Current
                          </span>
                        )}
                      </div>
                      <div className="text-xl font-semibold text-slate-900">
                        ${plan.priceMonthlyUsd}
                        <span className="text-[11px] font-normal text-slate-500">
                          {plan.priceMonthlyUsd === 0 ? " / forever" : " / mo"}
                        </span>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] flex items-center justify-between">
                        <span className="text-slate-800 font-medium">
                          {plan.monthlyCredits.toLocaleString()} cr/mo
                        </span>
                        <span className="text-[10px] font-medium text-indigo-600">{plan.modelLabel}</span>
                      </div>
                      <ul className="space-y-1.5 text-[11px] text-slate-600">
                        {plan.features.map((f) => (
                          <li key={f} className="flex items-start gap-1.5">
                            <Check className="h-3 w-3 text-indigo-600 shrink-0 mt-0.5" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {plan.id === "free" ? (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-center text-[11px] text-slate-500">
                        {isCurrent ? "Active Base Plan" : "Free Tier"}
                      </div>
                    ) : isCurrent ? (
                      <button
                        type="button"
                        disabled={!summary.user.hasPortalAccess || busyId === "portal"}
                        onClick={() => void openPortal()}
                        className="w-full rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 transition"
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
                            ? "bg-indigo-600 text-white hover:bg-indigo-500 shadow-sm"
                            : "bg-slate-900 text-white hover:bg-slate-800"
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
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Zap className="h-4 w-4 text-amber-500" />
              One-Time Credit Top-Ups
            </h2>
            <div className="grid gap-3 md:grid-cols-3">
              {summary.catalog.packs.map((pack) => (
                <div
                  key={pack.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col justify-between space-y-3 shadow-sm"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-900">{pack.name}</span>
                      {pack.badge && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                          {pack.badge}
                        </span>
                      )}
                    </div>
                    <div className="text-xl font-semibold text-slate-900">
                      ${pack.priceUsd}{" "}
                      <span className="text-[11px] font-normal text-slate-500">one-time</span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">{pack.description}</p>
                  </div>

                  <button
                    type="button"
                    disabled={!pack.configured || busyId !== null}
                    onClick={() => void startCheckout({ kind: "topup", packId: pack.id })}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 transition"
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
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              Recent Credit Activity
            </h2>
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              {summary.ledger.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No credit activity recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {summary.ledger.slice(0, 12).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-slate-800 font-medium truncate">{entry.reason}</div>
                        <div className="text-[10px] text-slate-500 capitalize">
                          {entry.bucket} wallet · {formatShortDate(entry.createdAt) || "Just now"}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-semibold ${
                            entry.amount >= 0 ? "text-emerald-600" : "text-slate-700"
                          }`}
                        >
                          {entry.amount >= 0 ? `+${entry.amount}` : entry.amount} cr
                        </div>
                        <div className="text-[10px] text-slate-400">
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

