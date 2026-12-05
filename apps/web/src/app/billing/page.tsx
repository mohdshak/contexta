"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Coins,
  CreditCard,
  Crown,
  ExternalLink,
  Loader2,
  LogIn,
  LogOut,
  PlusCircle,
  RefreshCw,
  Sparkles,
  XCircle,
  Zap,
} from "lucide-react";
import {
  getFirebaseClientAuth,
  isFirebaseClientConfigured,
} from "@/lib/firebase-client";

type PlanId = "free" | "plus" | "pro" | "max";
type PackId = "pack_100" | "pack_500" | "pack_1500";

interface BillingSummaryResponse {
  user: {
    uid: string;
    email: string;
    plan: PlanId;
    subscriptionCreditsRemaining: number;
    topupCreditsRemaining: number;
    totalCreditsRemaining: number;
    creditResetCycle: string;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    subscriptionStatus: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    hasPortalAccess: boolean;
  };
  catalog: {
    plans: Array<{
      id: PlanId;
      name: string;
      tagline: string;
      priceMonthlyUsd: number;
      monthlyCredits: number;
      modelLabel: string;
      customPrompts: boolean;
      popular?: boolean;
      configured: boolean;
      features: string[];
    }>;
    packs: Array<{
      id: PackId;
      name: string;
      credits: number;
      priceUsd: number;
      badge?: string;
      description: string;
      configured: boolean;
    }>;
    creditCosts: {
      analyze_text: number;
      chat_followup: number;
      analyze_url: number;
      analyze_region: number;
      analyze_screen: number;
    };
  };
  ledger: Array<{
    id: string;
    type: string;
    amount: number;
    bucket: string;
    reason: string;
    planAfter: string;
    subscriptionAfter: number;
    topupAfter: number;
    createdAt: string | null;
  }>;
}

function formatDateLabel(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function BillingPageInner() {
  const searchParams = useSearchParams();
  const checkoutStatus = searchParams.get("checkout") || searchParams.get("upgrade");

  const configured = isFirebaseClientConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(() => !configured);
  const [summary, setSummary] = useState<BillingSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!configured) return;
    const auth = getFirebaseClientAuth();
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setSummary(null);
      }
    });
  }, [configured]);

  const fetchSummaryForUser = useCallback(async (targetUser: User) => {
    const token = await targetUser.getIdToken();
    const res = await fetch("/api/billing/summary", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as BillingSummaryResponse & {
      error?: string;
      message?: string;
    };
    if (!res.ok) {
      throw new Error(data.message || data.error || "Failed to load billing summary.");
    }
    return data;
  }, []);

  const loadSummary = useCallback(
    async (targetUser: User) => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchSummaryForUser(targetUser);
        setSummary(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load billing details.");
      } finally {
        setLoading(false);
      }
    },
    [fetchSummaryForUser]
  );

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void fetchSummaryForUser(user)
      .then((data) => {
        if (!cancelled) {
          setSummary(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load billing details.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user, fetchSummaryForUser]);

  async function startCheckout(payload: {
    kind: "subscription" | "topup";
    planId?: Exclude<PlanId, "free">;
    packId?: PackId;
  }) {
    if (!user) return;
    const key = payload.planId || payload.packId || payload.kind;
    setBusyAction(key);
    setError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...payload, returnPath: "/billing" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        checkoutUrl?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.checkoutUrl) {
        throw new Error(data.message || data.error || "Failed to start Stripe Checkout.");
      }
      window.location.assign(data.checkoutUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed.");
      setBusyAction(null);
    }
  }

  async function openCustomerPortal() {
    if (!user) return;
    setBusyAction("portal");
    setError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/stripe/portal", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        portalUrl?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.portalUrl) {
        throw new Error(data.message || data.error || "Failed to open Stripe Customer Portal.");
      }
      window.location.assign(data.portalUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open billing portal.");
      setBusyAction(null);
    }
  }

  const currentPlanId: PlanId = summary?.user.plan ?? "free";
  const activePlanMeta = summary?.catalog.plans.find((p) => p.id === currentPlanId);
  const monthlyAllowance = activePlanMeta?.monthlyCredits ?? 15;
  const subRemaining = summary?.user.subscriptionCreditsRemaining ?? 0;
  const topupRemaining = summary?.user.topupCreditsRemaining ?? 0;
  const totalRemaining = summary?.user.totalCreditsRemaining ?? 0;
  const subPct = Math.min(100, Math.round((subRemaining / Math.max(1, monthlyAllowance)) * 100));

  return (
    <div className="min-h-screen bg-[#07090f] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#07090f]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-4">
            <Link href="/" className="flex items-center gap-2.5 text-lg font-semibold text-white">
              <span className="h-3 w-3 rounded-full bg-gradient-to-tr from-indigo-500 to-cyan-400 shadow-[0_0_12px_rgba(99,102,241,0.85)]" />
              Contexta
            </Link>
            <span className="text-slate-600">/</span>
            <span className="text-sm font-medium text-slate-300">Billing &amp; Credits</span>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 transition"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Home
            </Link>
            {user ? (
              <>
                <span className="hidden sm:inline text-xs text-slate-400 px-2">{user.email}</span>
                <button
                  type="button"
                  onClick={() => void signOut(getFirebaseClientAuth())}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </>
            ) : (
              <Link
                href="/auth?mode=signin"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 transition"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10 space-y-10">
        {checkoutStatus === "success" && (
          <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-sm text-emerald-100">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
              <span>
                Payment complete! Your subscription or credit add-on updates automatically in both
                Web &amp; Contexta Desktop.
              </span>
            </div>
            <div className="flex items-center gap-2">
              {user && (
                <button
                  type="button"
                  onClick={() => void loadSummary(user)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 px-3 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/20 transition"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh Balance
                </button>
              )}
              <a
                href="contexta://billing?checkout=success"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Desktop App
              </a>
            </div>
          </div>
        )}

        {checkoutStatus === "cancelled" && (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 flex items-center gap-2.5 text-sm text-amber-100">
            <XCircle className="h-5 w-5 text-amber-400 shrink-0" />
            <span>Checkout was cancelled. No charges were made.</span>
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-5 py-3.5 text-sm text-rose-200">
            {error}
          </div>
        )}

        {!authReady || (user && loading && !summary) ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-12 flex items-center justify-center gap-3 text-slate-400 text-sm">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Loading your subscription &amp; credit wallet...
          </div>
        ) : !user ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-10 text-center space-y-4">
            <Coins className="h-8 w-8 text-indigo-400 mx-auto" />
            <h1 className="text-2xl font-semibold text-white">
              Sign in to manage your Contexta Plan &amp; Credits
            </h1>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              View your remaining monthly and add-on credits, upgrade subscriptions, or purchase
              non-expiring credit packs.
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Link
                href="/auth?mode=signin"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-400 transition"
              >
                <LogIn className="h-4 w-4" />
                Sign In to Account
              </Link>
              <Link
                href="/auth?mode=signup"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 px-5 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 transition"
              >
                Create Free Account
              </Link>
            </div>
          </div>
        ) : summary ? (
          <>
            {/* Wallet & Current Subscription Overview */}
            <section className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-900/90 to-slate-950/90 p-6 sm:p-7 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3 py-1 text-xs font-semibold text-indigo-200">
                      <Crown className="h-3.5 w-3.5 text-amber-400" />
                      {activePlanMeta?.name ?? "Free"} Plan
                    </span>
                    {summary.user.subscriptionStatus && (
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 capitalize">
                        {summary.user.subscriptionStatus.replace("_", " ")}
                      </span>
                    )}
                    {summary.user.cancelAtPeriodEnd && summary.user.currentPeriodEnd && (
                      <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] text-amber-200">
                        Cancels {formatDateLabel(summary.user.currentPeriodEnd)}
                      </span>
                    )}
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-semibold text-white">
                    {totalRemaining.toLocaleString()} credits available
                  </h1>
                  <p className="text-xs text-slate-400">
                    Active AI model tier:{" "}
                    <span className="text-slate-200 font-medium">
                      {activePlanMeta?.modelLabel ?? "Gemini 3.5 Flash Lite"}
                    </span>
                    {summary.user.currentPeriodEnd && !summary.user.cancelAtPeriodEnd
                      ? ` · Renews ${formatDateLabel(summary.user.currentPeriodEnd)}`
                      : ` · Cycle ${summary.user.creditResetCycle}`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void loadSummary(user)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                    Refresh
                  </button>
                  {summary.user.hasPortalAccess && (
                    <button
                      type="button"
                      disabled={busyAction === "portal"}
                      onClick={() => void openCustomerPortal()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-3.5 py-2 text-xs font-medium text-indigo-100 hover:bg-indigo-500/25 disabled:opacity-50 transition"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      {busyAction === "portal" ? "Opening..." : "Manage Subscription"}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400 font-medium">Monthly Plan Credits</span>
                    <span className="text-white font-semibold">
                      {subRemaining.toLocaleString()} / {monthlyAllowance.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all"
                      style={{ width: `${subPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Spent first. Refills cleanly each billing cycle.
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400 font-medium">Add-On Credit Wallet</span>
                    <span className="text-emerald-300 font-semibold">
                      {topupRemaining.toLocaleString()} credits
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Purchased top-up packs never expire and automatically cover actions once your
                    monthly plan credits reach 0.
                  </p>
                </div>
              </div>

              {/* Action Credit Pricing */}
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-300">
                <span className="text-slate-500 font-medium mr-1">Credit usage:</span>
                <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
                  Text Capture · <strong>{summary.catalog.creditCosts.analyze_text} cr</strong>
                </span>
                <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
                  AI Action / Follow-up · <strong>{summary.catalog.creditCosts.chat_followup} cr</strong>
                </span>
                <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
                  URL Analysis · <strong>{summary.catalog.creditCosts.analyze_url} cr</strong>
                </span>
                <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
                  Region Crop · <strong>{summary.catalog.creditCosts.analyze_region} cr</strong>
                </span>
                <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
                  Full Screen · <strong>{summary.catalog.creditCosts.analyze_screen} cr</strong>
                </span>
              </div>
            </section>

            {/* Subscription Plans */}
            <section className="space-y-4">
              <div>
                <h2 className="text-xl font-semibold text-white">Subscription Plans</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Upgrade anytime for larger monthly credit pools, custom Studio prompts, and faster
                  Gemini Flash models.
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                {summary.catalog.plans.map((plan) => {
                  const isCurrent = plan.id === currentPlanId;
                  return (
                    <div
                      key={plan.id}
                      className={`rounded-2xl border p-5 flex flex-col justify-between space-y-5 ${
                        plan.popular
                          ? "border-indigo-500/60 bg-gradient-to-b from-indigo-950/50 to-slate-900/90 shadow-xl"
                          : "border-slate-800 bg-slate-900/60"
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-base font-semibold text-white">{plan.name}</h3>
                          {isCurrent ? (
                            <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                              Current
                            </span>
                          ) : plan.popular ? (
                            <span className="rounded-full bg-indigo-500/20 border border-indigo-400/40 px-2 py-0.5 text-[10px] font-medium text-indigo-200">
                              Popular
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-slate-400 min-h-[32px]">{plan.tagline}</p>

                        <div className="flex items-baseline gap-1">
                          <span className="text-2xl font-semibold text-white">
                            ${plan.priceMonthlyUsd}
                          </span>
                          <span className="text-xs text-slate-400">
                            {plan.priceMonthlyUsd === 0 ? "/ forever" : "/ month"}
                          </span>
                        </div>

                        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs flex items-center justify-between">
                          <span className="text-slate-300 font-medium">
                            {plan.monthlyCredits.toLocaleString()} credits / mo
                          </span>
                          <span className="text-[10px] text-indigo-300">{plan.modelLabel}</span>
                        </div>

                        <ul className="space-y-2 text-xs text-slate-300 pt-1">
                          {plan.features.map((feat) => (
                            <li key={feat} className="flex items-start gap-2">
                              <Check className="h-3.5 w-3.5 text-indigo-400 shrink-0 mt-0.5" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {plan.id === "free" ? (
                        <button
                          type="button"
                          disabled
                          className="w-full rounded-xl border border-slate-800 px-3 py-2 text-xs font-medium text-slate-500"
                        >
                          {isCurrent ? "Active Base Plan" : "Included Free Tier"}
                        </button>
                      ) : isCurrent ? (
                        <button
                          type="button"
                          disabled={!summary.user.hasPortalAccess || busyAction === "portal"}
                          onClick={() => void openCustomerPortal()}
                          className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-60 transition"
                        >
                          {summary.user.hasPortalAccess ? "Manage in Portal" : "Active Plan"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!plan.configured || busyAction !== null}
                          onClick={() =>
                            void startCheckout({ kind: "subscription", planId: plan.id as Exclude<PlanId, "free"> })
                          }
                          className={`w-full rounded-xl px-3 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                            plan.popular
                              ? "bg-indigo-500 text-white hover:bg-indigo-400"
                              : "bg-white/10 text-white hover:bg-white/20"
                          }`}
                        >
                          {busyAction === plan.id
                            ? "Redirecting..."
                            : plan.configured
                              ? `Subscribe to ${plan.name}`
                              : "Coming Soon (Price Unset)"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Credit Top-Up Add-Ons */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-xl font-semibold text-white flex items-center gap-2">
                    <Zap className="h-5 w-5 text-amber-400" />
                    Credit Top-Up Add-Ons
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    One-time purchases that never expire and stack on top of any Free or paid
                    subscription.
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                {summary.catalog.packs.map((pack) => (
                  <div
                    key={pack.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-semibold text-white">{pack.name}</h3>
                        {pack.badge && (
                          <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-medium text-amber-200">
                            {pack.badge}
                          </span>
                        )}
                      </div>
                      <div className="text-2xl font-semibold text-white">
                        ${pack.priceUsd}{" "}
                        <span className="text-xs font-normal text-slate-400">one-time</span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">{pack.description}</p>
                    </div>

                    <button
                      type="button"
                      disabled={!pack.configured || busyAction !== null}
                      onClick={() => void startCheckout({ kind: "topup", packId: pack.id })}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-4 py-2.5 text-xs font-semibold text-indigo-100 hover:bg-indigo-500/25 disabled:opacity-50 transition"
                    >
                      <PlusCircle className="h-3.5 w-3.5" />
                      {busyAction === pack.id
                        ? "Redirecting..."
                        : pack.configured
                          ? `Buy ${pack.credits.toLocaleString()} Credits`
                          : "Coming Soon (Price Unset)"}
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* Credit Ledger */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-400" />
                Recent Credit Activity
              </h2>
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400 bg-slate-950/60">
                    <tr>
                      <th className="px-4 py-3">Activity</th>
                      <th className="px-4 py-3">Wallet</th>
                      <th className="px-4 py-3">Credits</th>
                      <th className="px-4 py-3">Balance After</th>
                      <th className="px-4 py-3 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {summary.ledger.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          No credit activity recorded yet.
                        </td>
                      </tr>
                    ) : (
                      summary.ledger.map((item) => (
                        <tr key={item.id} className="hover:bg-white/[0.02]">
                          <td className="px-4 py-3 text-slate-200 font-medium">{item.reason}</td>
                          <td className="px-4 py-3 text-slate-400 capitalize">{item.bucket}</td>
                          <td
                            className={`px-4 py-3 font-semibold ${
                              item.amount >= 0 ? "text-emerald-400" : "text-slate-300"
                            }`}
                          >
                            {item.amount >= 0 ? `+${item.amount}` : item.amount}
                          </td>
                          <td className="px-4 py-3 text-slate-400">
                            {(item.subscriptionAfter + item.topupAfter).toLocaleString()} total
                          </td>
                          <td className="px-4 py-3 text-right text-slate-500">
                            {formatDateLabel(item.createdAt) || "Just now"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}

export default function BillingPage() {
  return (
    <Suspense fallback={null}>
      <BillingPageInner />
    </Suspense>
  );
}
