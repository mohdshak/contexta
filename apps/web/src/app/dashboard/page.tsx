"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  Bookmark,
  Crown,
  History,
  LogOut,
  Monitor,
  Search,
  Sliders,
  Sparkles,
} from "lucide-react";
import {
  CaptureDetail,
  type DashboardCaptureItem,
} from "@/components/dashboard/CaptureDetail";
import { DashboardAuthGate } from "@/components/dashboard/DashboardAuthGate";
import { PersonaStudio } from "@/components/dashboard/PersonaStudio";
import {
  getFirebaseClientAuth,
  getFirebaseClientDb,
  isFirebaseClientConfigured,
} from "@/lib/firebase-client";
import type { CaptureMode, PersonaId, UserPlan } from "@/lib/types";

function extractMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (
    ts &&
    typeof ts === "object" &&
    "toMillis" in ts &&
    typeof (ts as { toMillis: unknown }).toMillis === "function"
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function DashboardContent() {
  const searchParams = useSearchParams();
  const upgradeParam = searchParams.get("upgrade");

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(() => !isFirebaseClientConfigured());
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [plan, setPlan] = useState<UserPlan>("free");
  const [usedToday, setUsedToday] = useState(0);
  const [activePersona, setActivePersona] = useState<PersonaId>("strategist");
  const [customSystemPrompt, setCustomSystemPrompt] = useState("");
  const [autoSuggest, setAutoSuggest] = useState(true);
  const [desktopFlag, setDesktopFlag] = useState(false);
  const [desktopLastSeenMs, setDesktopLastSeenMs] = useState(0);

  const [captures, setCaptures] = useState<DashboardCaptureItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [tab, setTab] = useState<"history" | "studio">("history");
  const [searchTerm, setSearchTerm] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | CaptureMode>("all");
  const [dateFilter, setDateFilter] = useState<"all" | "today" | "7d" | "30d">("all");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseClientConfigured()) {
      return;
    }
    const auth = getFirebaseClientAuth();
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
  }, []);

  useEffect(() => {
    if (!user?.uid) return;
    const db = getFirebaseClientDb();

    const unsubUser = onSnapshot(doc(db, "users", user.uid), (snap) => {
      const data = snap.data();
      if (!data) return;
      setPlan(data.plan === "pro" ? "pro" : "free");
      const todayUtc = new Date().toISOString().slice(0, 10);
      setUsedToday(
        data.lastResetDate === todayUtc && typeof data.freeCapturesUsedToday === "number"
          ? data.freeCapturesUsedToday
          : 0
      );
    });

    const unsubSettings = onSnapshot(doc(db, "settings", user.uid), (snap) => {
      const data = snap.data();
      if (!data) return;
      if (
        data.activePersona === "strategist" ||
        data.activePersona === "builder" ||
        data.activePersona === "eli5" ||
        data.activePersona === "custom"
      ) {
        setActivePersona(data.activePersona);
      }
      setCustomSystemPrompt(
        typeof data.customSystemPrompt === "string" ? data.customSystemPrompt : ""
      );
      setAutoSuggest(data.autoSuggest !== false);
      setDesktopFlag(Boolean(data.desktopConnected));
      setDesktopLastSeenMs(extractMillis(data.desktopLastSeenAt));
    });

    const capturesQuery = query(
      collection(db, "captures"),
      where("userId", "==", user.uid)
    );

    const unsubCaptures = onSnapshot(capturesQuery, (snap) => {
      const items: DashboardCaptureItem[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        const mode: CaptureMode =
          d.mode === "url" || d.mode === "region" || d.mode === "screen" ? d.mode : "text";
        const personaUsed: PersonaId =
          d.personaUsed === "builder" ||
          d.personaUsed === "eli5" ||
          d.personaUsed === "custom"
            ? d.personaUsed
            : "strategist";

        return {
          id: docSnap.id,
          mode,
          sourcePreview: typeof d.sourcePreview === "string" ? d.sourcePreview : "",
          personaUsed,
          expandedContext: typeof d.expandedContext === "string" ? d.expandedContext : "",
          suggestedQuestions: Array.isArray(d.suggestedQuestions)
            ? d.suggestedQuestions.filter((q): q is string => typeof q === "string")
            : [],
          messages: Array.isArray(d.messages)
            ? d.messages
                .filter(
                  (m): m is { role: "user" | "assistant"; content: string } =>
                    Boolean(m) &&
                    (m.role === "user" || m.role === "assistant") &&
                    typeof m.content === "string"
                )
                .map((m) => ({ role: m.role, content: m.content }))
            : [],
          pinned: Boolean(d.pinned),
          createdAtMs: extractMillis(d.createdAt),
        };
      });

      items.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAtMs - a.createdAtMs;
      });

      setCaptures(items);
      setSelectedId((prev) =>
        prev && items.some((item) => item.id === prev) ? prev : items[0]?.id ?? null
      );
    });

    return () => {
      unsubUser();
      unsubSettings();
      unsubCaptures();
    };
  }, [user?.uid]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const isDesktopConnected =
    desktopFlag && desktopLastSeenMs > 0 && nowMs - desktopLastSeenMs < 2 * 60 * 1000;

  const filteredCaptures = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const startOfToday = new Date(nowMs);
    startOfToday.setHours(0, 0, 0, 0);

    return captures.filter((item) => {
      if (pinnedOnly && !item.pinned) return false;
      if (modeFilter !== "all" && item.mode !== modeFilter) return false;

      if (dateFilter === "today" && item.createdAtMs < startOfToday.getTime()) return false;
      if (dateFilter === "7d" && item.createdAtMs < nowMs - 7 * 86400 * 1000) return false;
      if (dateFilter === "30d" && item.createdAtMs < nowMs - 30 * 86400 * 1000) return false;

      if (!q) return true;
      return (
        item.sourcePreview.toLowerCase().includes(q) ||
        item.expandedContext.toLowerCase().includes(q) ||
        item.messages.some((m) => m.content.toLowerCase().includes(q))
      );
    });
  }, [captures, searchTerm, modeFilter, dateFilter, pinnedOnly, nowMs]);

  const selectedCapture =
    filteredCaptures.find((c) => c.id === selectedId) ?? filteredCaptures[0] ?? null;

  async function handleUpgrade() {
    setBillingError(null);
    setUpgrading(true);
    try {
      const token = await getFirebaseClientAuth().currentUser?.getIdToken();
      if (!token) throw new Error("Sign in required.");

      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        checkoutUrl?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.checkoutUrl) {
        throw new Error(data.message || data.error || "Unable to create checkout session.");
      }
      window.location.href = data.checkoutUrl;
    } catch (err) {
      setBillingError(err instanceof Error ? err.message : "Upgrade failed.");
      setUpgrading(false);
    }
  }

  async function handleTogglePin(item: DashboardCaptureItem) {
    const db = getFirebaseClientDb();
    await updateDoc(doc(db, "captures", item.id), { pinned: !item.pinned });
  }

  async function handleDelete(captureId: string) {
    const db = getFirebaseClientDb();
    await deleteDoc(doc(db, "captures", captureId));
  }

  if (!authReady) {
    return (
      <main className="min-h-screen flex items-center justify-center text-sm text-slate-400">
        Loading workspace...
      </main>
    );
  }

  if (!user) {
    return (
      <main className="min-h-screen px-6 py-8 max-w-6xl mx-auto">
        <header className="flex items-center justify-between pb-8">
          <Link href="/" className="text-lg font-semibold text-white tracking-tight">
            Contexta
          </Link>
          <Link href="/" className="text-sm text-slate-400 hover:text-white transition">
            Back to Home
          </Link>
        </header>
        <DashboardAuthGate />
      </main>
    );
  }

  return (
    <main className="min-h-screen px-4 sm:px-6 py-6 max-w-7xl mx-auto space-y-6">
      {/* Top Navbar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-2 text-lg font-semibold text-white">
            <span className="h-3 w-3 rounded-full bg-gradient-to-tr from-indigo-500 to-cyan-400 shadow-[0_0_12px_rgba(99,102,241,0.8)]" />
            Contexta
          </Link>

          <nav className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/70 p-1">
            <button
              type="button"
              onClick={() => setTab("history")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === "history"
                  ? "bg-indigo-500 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              History ({captures.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("studio")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === "studio"
                  ? "bg-indigo-500 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              Customization Studio
            </button>
          </nav>
        </div>

        {/* Billing & Account */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs">
            {plan === "pro" ? (
              <>
                <Crown className="h-3.5 w-3.5 text-amber-400" />
                <span className="font-medium text-amber-200">Contexta Pro · Unlimited</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                <span className="text-slate-300">
                  Free Plan · <strong className="text-white">{usedToday}/5</strong> today
                </span>
              </>
            )}
          </div>

          {plan !== "pro" && (
            <button
              type="button"
              disabled={upgrading}
              onClick={() => void handleUpgrade()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-indigo-500 px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50 transition"
            >
              <Crown className="h-3.5 w-3.5" />
              {upgrading ? "Redirecting..." : "Upgrade to Pro"}
            </button>
          )}

          <Link
            href="/auth/desktop"
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
              isDesktopConnected
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
                : "border-slate-700 text-slate-200 hover:bg-slate-800"
            }`}
            title={
              isDesktopConnected
                ? "Desktop app is connected — click to reconnect if needed"
                : "Connect Contexta Desktop"
            }
          >
            {isDesktopConnected ? (
              <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
            ) : (
              <Monitor className="h-3.5 w-3.5" />
            )}
            {isDesktopConnected ? "Connected Desktop" : "Connect Desktop"}
          </Link>

          <button
            type="button"
            onClick={() => void signOut(getFirebaseClientAuth())}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 px-3 py-1.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-white transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      {upgradeParam === "success" && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          Stripe Checkout completed! Your account updates to <strong>Contexta Pro</strong>{" "}
          automatically as soon as the webhook finishes processing.
        </div>
      )}
      {upgradeParam === "cancelled" && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Checkout was cancelled. You can upgrade to Contexta Pro anytime.
        </div>
      )}
      {billingError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {billingError}
        </div>
      )}

      {tab === "studio" ? (
        <PersonaStudio
          uid={user.uid}
          plan={plan}
          initialPersona={activePersona}
          initialCustomPrompt={customSystemPrompt}
          initialAutoSuggest={autoSuggest}
          onUpgrade={() => void handleUpgrade()}
        />
      ) : (
        <div className="space-y-4">
          {/* Search & Filters */}
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search captures, URLs, insights, or Q&A..."
                className="w-full rounded-xl border border-slate-800 bg-slate-950 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "text", "url", "region", "screen"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModeFilter(m)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium capitalize transition ${
                    modeFilter === m
                      ? "bg-indigo-500 text-white"
                      : "bg-slate-950 text-slate-400 hover:text-white border border-slate-800"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <select
              value={dateFilter}
              onChange={(e) => {
                setNowMs(Date.now());
                setDateFilter(e.target.value as "all" | "today" | "7d" | "30d");
              }}
              className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              <option value="all">All time</option>
              <option value="today">Today</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </select>

            <button
              type="button"
              onClick={() => setPinnedOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                pinnedOnly
                  ? "border-amber-400/40 bg-amber-500/15 text-amber-200"
                  : "border-slate-800 bg-slate-950 text-slate-400 hover:text-white"
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" fill={pinnedOnly ? "currentColor" : "none"} />
              Pinned
            </button>
          </div>

          {/* Two-pane History + Detail */}
          <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-2.5 space-y-2 max-h-[760px] overflow-y-auto">
              {filteredCaptures.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-400 space-y-2">
                  <p>No matching captures yet.</p>
                  <p className="text-xs text-slate-500">
                    Press <code>Cmd+Shift+Space</code> in Contexta Desktop to capture anything on
                    your screen.
                  </p>
                </div>
              ) : (
                filteredCaptures.map((item) => {
                  const active = selectedCapture?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`w-full text-left rounded-xl border p-3 transition space-y-1.5 ${
                        active
                          ? "border-indigo-500 bg-indigo-500/10"
                          : "border-slate-800/80 bg-slate-950/50 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium uppercase text-indigo-300">
                            {item.mode}
                          </span>
                          <span className="text-[11px] text-slate-500">{item.personaUsed}</span>
                        </div>
                        {item.pinned && (
                          <Bookmark className="h-3.5 w-3.5 text-amber-400" fill="currentColor" />
                        )}
                      </div>
                      <p className="text-xs font-medium text-white line-clamp-2">
                        {item.sourcePreview || "Captured context"}
                      </p>
                      <p className="text-[11px] text-slate-400 line-clamp-2">
                        {item.expandedContext}
                      </p>
                    </button>
                  );
                })
              )}
            </div>

            {selectedCapture ? (
              <CaptureDetail
                capture={selectedCapture}
                onTogglePin={(item) => void handleTogglePin(item)}
                onDelete={(id) => void handleDelete(id)}
              />
            ) : (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/40 flex items-center justify-center min-h-[400px] text-sm text-slate-500">
                Select a capture to inspect its expanded context and Q&amp;A thread.
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center text-sm text-slate-400">
          Loading dashboard...
        </main>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
