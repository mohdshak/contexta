"use client";

import { useState } from "react";
import type { User } from "firebase/auth";
import { CheckCircle2, CreditCard, RefreshCw, Webhook } from "lucide-react";
import { reconcileStripeSession } from "@/lib/client-api";
import type { StripeOverviewResponse } from "@/lib/types";

interface StripePanelProps {
  authUser: User;
  stripeData: StripeOverviewResponse | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
}

function formatMoney(cents: number, currency = "usd") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(cents / 100);
}

export function StripePanel({
  authUser,
  stripeData,
  loading,
  onRefresh,
}: StripePanelProps) {
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncErr, setSyncErr] = useState<string | null>(null);

  async function handleSyncSession(sessionId: string) {
    setSyncingId(sessionId);
    setSyncMsg(null);
    setSyncErr(null);
    try {
      const res = await reconcileStripeSession(authUser, sessionId);
      setSyncMsg(`Synced Stripe session ${sessionId} -> Firestore users/${res.uid} set to Pro.`);
      await onRefresh();
    } catch (err) {
      setSyncErr(err instanceof Error ? err.message : "Failed to reconcile session.");
    } finally {
      setSyncingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <CreditCard className="h-5 w-5 text-indigo-400" />
          <h2 className="text-base font-semibold text-white">Stripe Billing &amp; Webhooks</h2>
          {stripeData && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                stripeData.mode === "live"
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : stripeData.mode === "test"
                    ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                    : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
              }`}
            >
              {stripeData.mode === "live"
                ? "Live Mode"
                : stripeData.mode === "test"
                  ? "Test Mode"
                  : "Unconfigured"}
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Stripe Data
        </button>
      </div>

      {syncMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{syncMsg}</span>
        </div>
      )}

      {syncErr && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {syncErr}
        </div>
      )}

      {!stripeData ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
          Loading Stripe telemetry...
        </div>
      ) : !stripeData.configured ? (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-6 text-xs text-amber-200">
          `STRIPE_SECRET_KEY` is not configured in `apps/admin` environment variables.
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-[11px] text-slate-400">Paid Volume (Recent 25)</div>
              <div className="mt-1 text-2xl font-semibold text-white">
                {formatMoney(stripeData.summary.grossPaidCents, stripeData.summary.currency)}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-[11px] text-slate-400">Paid Checkouts</div>
              <div className="mt-1 text-2xl font-semibold text-white">
                {stripeData.summary.paidSessionsCount}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-[11px] text-slate-400">Active Subscriptions</div>
              <div className="mt-1 text-2xl font-semibold text-white">
                {stripeData.summary.activeSubscriptionsCount}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-[11px] text-slate-400">Stripe Customers</div>
              <div className="mt-1 text-2xl font-semibold text-white">
                {stripeData.summary.customersCount}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 text-xs font-semibold text-white">
              Recent Checkout Sessions
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/60 text-[11px] uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Customer / UID</th>
                    <th className="px-4 py-2.5">Amount</th>
                    <th className="px-4 py-2.5">Payment</th>
                    <th className="px-4 py-2.5">Created</th>
                    <th className="px-4 py-2.5 text-right">Sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {stripeData.sessions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        No checkout sessions found yet.
                      </td>
                    </tr>
                  ) : (
                    stripeData.sessions.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5">
                          <div className="text-white font-medium">
                            {s.customerEmail || "Unknown email"}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {s.uid ? `uid: ${s.uid}` : s.id}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-slate-200">
                          {typeof s.amountTotal === "number"
                            ? formatMoney(s.amountTotal, s.currency || "usd")
                            : "—"}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              s.paymentStatus === "paid"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {s.paymentStatus}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-400">
                          {new Date(s.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {s.paymentStatus === "paid" && (
                            <button
                              type="button"
                              disabled={syncingId === s.id}
                              onClick={() => void handleSyncSession(s.id)}
                              className="rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/20 disabled:opacity-50 transition"
                            >
                              {syncingId === s.id ? "Syncing..." : "Sync Pro"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2 text-xs font-semibold text-white">
              <Webhook className="h-4 w-4 text-indigo-400" />
              Firestore Webhook Log (`stripe_events`)
            </div>
            <div className="divide-y divide-slate-800/70 text-xs">
              {stripeData.webhookEvents.length === 0 ? (
                <div className="px-4 py-6 text-center text-slate-500">
                  No Stripe webhook events recorded yet.
                </div>
              ) : (
                stripeData.webhookEvents.map((ev) => (
                  <div key={ev.id} className="px-4 py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <span className="font-medium text-white">{ev.type}</span>
                      <span className="ml-2 font-mono text-[11px] text-slate-500">{ev.id}</span>
                    </div>
                    <span className="text-slate-400">
                      {ev.processedAt ? new Date(ev.processedAt).toLocaleString() : "—"}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

