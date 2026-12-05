"use client";

import { useState } from "react";
import type { User } from "firebase/auth";
import {
  Activity,
  CheckCircle2,
  Cpu,
  Crown,
  Monitor,
  Play,
  Users,
  XCircle,
} from "lucide-react";
import { runServiceProbes } from "@/lib/client-api";
import type { AdminOverviewResponse, ServiceProbeResult } from "@/lib/types";

interface OverviewAndTelemetryProps {
  authUser: User;
  overview: AdminOverviewResponse;
  mode: "overview" | "ai";
}

export function OverviewAndTelemetry({
  authUser,
  overview,
  mode,
}: OverviewAndTelemetryProps) {
  const [probing, setProbing] = useState(false);
  const [probes, setProbes] = useState<ServiceProbeResult[] | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [probeErr, setProbeErr] = useState<string | null>(null);

  async function handleRunProbes() {
    setProbing(true);
    setProbeErr(null);
    try {
      const res = await runServiceProbes(authUser);
      setProbes(res.probes);
      setCheckedAt(res.checkedAt);
    } catch (err) {
      setProbeErr(err instanceof Error ? err.message : "Health probe failed.");
    } finally {
      setProbing(false);
    }
  }

  if (mode === "overview") {
    const cards = [
      {
        label: "Total Users",
        value: overview.stats.totalUsers,
        sub: `${overview.stats.freeUsers} free · ${overview.stats.proUsers} paid`,
        icon: Users,
        accent: "text-sky-400",
      },
      {
        label: "Paid Subscribers",
        value: overview.stats.proUsers,
        sub: "Active Plus / Pro / Max plans",
        icon: Crown,
        accent: "text-amber-400",
      },
      {
        label: "Connected Desktops",
        value: overview.stats.onlineDesktops,
        sub: `${overview.stats.totalDesktopLinked} total linked · live < 5m`,
        icon: Monitor,
        accent: "text-emerald-400",
      },
      {
        label: "Free Captures Today",
        value: overview.stats.capturesToday,
        sub: `${overview.stats.recentCapturesSampled} recent captures loaded`,
        icon: Cpu,
        accent: "text-indigo-400",
      },
    ];

    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((c) => {
            const Icon = c.icon;
            return (
              <div
                key={c.label}
                className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">{c.label}</span>
                  <Icon className={`h-4 w-4 ${c.accent}`} />
                </div>
                <div className="text-3xl font-semibold text-white">{c.value}</div>
                <div className="text-[11px] text-slate-500">{c.sub}</div>
              </div>
            );
          })}
        </div>

        {/* Connected Services Health Matrix */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Activity className="h-5 w-5 text-indigo-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Connected Services &amp; Live Diagnostics
                </h2>
                <p className="text-xs text-slate-400">
                  Verifies {overview.webBaseUrl}, Desktop OTA, Firebase, Stripe, and Gemini AI in
                  real time.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={probing}
              onClick={() => void handleRunProbes()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50 transition"
            >
              <Play className="h-3.5 w-3.5" />
              {probing ? "Probing all services..." : "Run Live Diagnostics"}
            </button>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-5 text-xs">
            {[
              ["Firebase Admin", overview.envStatus.firebaseAdmin],
              ["Stripe Secret", overview.envStatus.stripeSecret],
              ["Stripe Pro Price", overview.envStatus.stripeProPrice],
              ["Gemini API Key", overview.envStatus.geminiKey],
              ["GitHub Release Token", overview.envStatus.githubToken],
            ].map(([label, ok]) => (
              <div
                key={String(label)}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2"
              >
                <span className="text-slate-300">{label}</span>
                {ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                )}
              </div>
            ))}
          </div>

          {probeErr && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {probeErr}
            </div>
          )}

          {probes && (
            <div className="space-y-2 pt-2">
              <div className="text-[11px] text-slate-500">
                Checked at {checkedAt ? new Date(checkedAt).toLocaleTimeString() : "now"}
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {probes.map((p) => (
                  <div
                    key={p.name}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                      p.ok
                        ? "border-emerald-500/25 bg-emerald-500/5"
                        : "border-rose-500/35 bg-rose-500/10"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-white">{p.name}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {p.detail} · {p.target}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-semibold ${
                          p.ok ? "text-emerald-300" : "text-rose-300"
                        }`}
                      >
                        {p.status}
                      </div>
                      <div className="text-[10px] text-slate-500">{p.latencyMs}ms</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const modeEntries = Object.entries(overview.modeBreakdown).sort((a, b) => b[1] - a[1]);
  const personaEntries = Object.entries(overview.personaBreakdown).sort(
    (a, b) => b[1] - a[1]
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Capture Modes (Recent {overview.stats.recentCapturesSampled})
          </h3>
          <div className="space-y-2 text-xs">
            {modeEntries.map(([m, count]) => (
              <div key={m} className="flex items-center justify-between">
                <span className="text-slate-200 capitalize">{m}</span>
                <span className="font-mono text-indigo-300">{count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Persona Usage (Recent {overview.stats.recentCapturesSampled})
          </h3>
          <div className="space-y-2 text-xs">
            {personaEntries.map(([p, count]) => (
              <div key={p} className="flex items-center justify-between">
                <span className="text-slate-200 capitalize">{p}</span>
                <span className="font-mono text-emerald-300">{count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 text-xs font-semibold text-white">
          Recent AI Captures Feed
        </div>
        <div className="divide-y divide-slate-800/70 text-xs">
          {overview.recentCaptures.length === 0 ? (
            <div className="px-4 py-8 text-center text-slate-500">No captures recorded yet.</div>
          ) : (
            overview.recentCaptures.map((c) => (
              <div key={c.id} className="px-4 py-3 flex items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase text-indigo-300">
                      {c.mode}
                    </span>
                    <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                      {c.persona}
                    </span>
                    <span className="text-slate-300 font-medium truncate">{c.userEmail}</span>
                  </div>
                  <p className="text-slate-400 truncate max-w-2xl">{c.sourcePreview}</p>
                </div>
                <div className="text-right shrink-0 text-[11px] text-slate-500">
                  <div>{c.messageCount} follow-ups</div>
                  <div>{c.createdAt ? new Date(c.createdAt).toLocaleString() : "—"}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

