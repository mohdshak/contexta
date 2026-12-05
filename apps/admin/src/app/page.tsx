"use client";

import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import {
  Activity,
  Cpu,
  CreditCard,
  Laptop,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { AdminSignInCard } from "@/components/AdminSignInCard";
import { DesktopRolloutPanel } from "@/components/DesktopRolloutPanel";
import { OverviewAndTelemetry } from "@/components/OverviewAndTelemetry";
import { StripePanel } from "@/components/StripePanel";
import { UsersTable } from "@/components/UsersTable";
import { fetchAdminOverview, fetchStripeOverview } from "@/lib/client-api";
import {
  getFirebaseClientAuth,
  isFirebaseClientConfigured,
} from "@/lib/firebase-client";
import type {
  AdminOverviewResponse,
  AdminTab,
  StripeOverviewResponse,
} from "@/lib/types";

export default function SuperAdminPage() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(() => !isFirebaseClientConfigured());
  const [tab, setTab] = useState<AdminTab>("overview");

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [stripeData, setStripeData] = useState<StripeOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [loadingStripe, setLoadingStripe] = useState(false);
  const [accessDenied, setAccessDenied] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const configured = isFirebaseClientConfigured();

  const loadOverview = useCallback(async (activeUser: User) => {
    setLoadingOverview(true);
    setErrorBanner(null);
    setAccessDenied(null);
    try {
      const data = await fetchAdminOverview(activeUser);
      setOverview(data);
    } catch (err) {
      const status = (err as Error & { status?: number }).status;
      const msg = err instanceof Error ? err.message : "Failed to load admin overview.";
      if (status === 401 || status === 403) {
        setAccessDenied(msg);
        setOverview(null);
      } else {
        setErrorBanner(msg);
      }
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const loadStripe = useCallback(async (activeUser: User) => {
    setLoadingStripe(true);
    try {
      const data = await fetchStripeOverview(activeUser);
      setStripeData(data);
    } catch (err) {
      const status = (err as Error & { status?: number }).status;
      if (status !== 401 && status !== 403) {
        setErrorBanner(
          err instanceof Error ? err.message : "Failed to load Stripe data."
        );
      }
    } finally {
      setLoadingStripe(false);
    }
  }, []);

  useEffect(() => {
    if (!configured) return;
    const auth = getFirebaseClientAuth();
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setOverview(null);
        setStripeData(null);
        setAccessDenied(null);
        setErrorBanner(null);
      } else {
        void loadOverview(nextUser);
        void loadStripe(nextUser);
      }
    });
  }, [configured, loadOverview, loadStripe]);

  async function handleRefreshAll() {
    if (!user) return;
    await Promise.all([loadOverview(user), loadStripe(user)]);
  }

  async function handleSignOut() {
    await signOut(getFirebaseClientAuth());
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#07090f] text-xs text-slate-400">
        Checking Super Admin session...
      </div>
    );
  }

  if (!user || accessDenied) {
    return <AdminSignInCard currentUser={user} accessDeniedMessage={accessDenied} />;
  }

  return (
    <div className="min-h-screen bg-[#07090f] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#07090f]/90 backdrop-blur-xl px-6 py-3.5">
        <div className="mx-auto max-w-7xl flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center">
              <ShieldCheck className="h-5 w-5 text-indigo-400" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">Contexta Super Admin</div>
              <div className="text-[11px] text-slate-400">
                Web · Desktop · Firebase · Stripe · Gemini AI
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <span className="hidden sm:inline rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-emerald-300">
              {overview?.adminEmail || user.email}
            </span>

            <button
              type="button"
              disabled={loadingOverview || loadingStripe}
              onClick={() => void handleRefreshAll()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingOverview || loadingStripe ? "animate-spin" : ""}`}
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 px-3 py-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* Navigation Tabs */}
      <div className="border-b border-white/10 bg-slate-950/50 px-6">
        <nav className="mx-auto max-w-7xl flex items-center gap-1 overflow-x-auto py-2 text-xs font-medium">
          {(
            [
              ["overview", "Overview & Health", Activity],
              ["users", "Users & Desktops", Users],
              ["desktop", "Desktop Rollout", Laptop],
              ["stripe", "Stripe Billing", CreditCard],
              ["ai", "AI & Captures", Cpu],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 whitespace-nowrap transition ${
                tab === id
                  ? "bg-indigo-500 text-white shadow"
                  : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </nav>
      </div>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-6 space-y-6">
        {errorBanner && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {errorBanner}
          </div>
        )}

        {!overview ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-10 text-center text-xs text-slate-400">
            {loadingOverview
              ? "Loading connected services telemetry..."
              : "No admin telemetry loaded yet."}
          </div>
        ) : (
          <>
            {tab === "overview" && (
              <OverviewAndTelemetry authUser={user} overview={overview} mode="overview" />
            )}
            {tab === "users" && (
              <UsersTable
                authUser={user}
                users={overview.users}
                onChanged={() => loadOverview(user)}
              />
            )}
            {tab === "desktop" && (
              <DesktopRolloutPanel
                key={`${overview.desktopConfig.minShellVersion}-${overview.desktopConfig.latestShellVersion}-${overview.desktopConfig.updatedAt ?? ""}`}
                authUser={user}
                webBaseUrl={overview.webBaseUrl}
                initialConfig={overview.desktopConfig}
                onSaved={() => loadOverview(user)}
              />
            )}
            {tab === "stripe" && (
              <StripePanel
                authUser={user}
                stripeData={stripeData}
                loading={loadingStripe}
                onRefresh={() => loadStripe(user)}
              />
            )}
            {tab === "ai" && (
              <OverviewAndTelemetry authUser={user} overview={overview} mode="ai" />
            )}
          </>
        )}
      </main>
    </div>
  );
}

