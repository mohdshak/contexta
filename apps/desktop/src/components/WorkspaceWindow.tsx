import { useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import {
  ArrowUpRight,
  Bookmark,
  Check,
  Coins,
  Copy,
  CreditCard,
  Crown,
  Download,
  History,
  Loader2,
  LogOut,
  RefreshCw,
  Save,
  Search,
  Send,
  Sliders,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { insertTextOrCopy, resolveSuggestedActions } from "../lib/actions";
import { QuotaExceededError, sendFollowUpRequest } from "../lib/api";
import { PLAN_LABELS, isPaidPlan } from "../lib/billing";
import { useDesktopUpdater } from "../lib/useDesktopUpdater";
import { BillingTab } from "./BillingTab";
import { DesktopSignInForm } from "./DesktopSignInForm";
import {
  type DesktopCaptureItem,
  deleteCapture,
  isFirebaseConfigured,
  saveUserSettings,
  setCapturePinned,
  signInDesktopWithCustomToken,
  signOutDesktop,
  subscribeDesktopAuth,
  subscribeUserCaptures,
  subscribeUserProfile,
  subscribeUserSettings,
  updateDesktopPresence,
} from "../lib/firebase";
import type {
  CaptureMode,
  PersonaId,
  UserProfileState,
  UserSettingsState,
  WorkspaceTabId,
} from "../types";
import { MarkdownView } from "./MarkdownView";

const PERSONA_CHOICES: {
  id: PersonaId;
  label: string;
  description: string;
  proOnly?: boolean;
}[] = [
  {
    id: "strategist",
    label: "Strategist",
    description:
      "Sharp executive synthesis: core insight, implications, trade-offs, and next moves.",
  },
  {
    id: "builder",
    label: "Builder / Dev",
    description:
      "Technical breakdown: architecture, implementation mechanics, edge cases, and code takeaways.",
  },
  {
    id: "eli5",
    label: "ELI5",
    description: "Plain-English explanation using simple analogies and zero jargon.",
  },
  {
    id: "custom",
    label: "Custom Prompt",
    description: "Use your own tailored system instructions for every capture.",
    proOnly: true,
  },
];

export function WorkspaceWindow({ initialTab = "history" }: { initialTab?: WorkspaceTabId }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(() => !isFirebaseConfigured());
  const [profile, setProfile] = useState<UserProfileState | null>(null);
  const [settings, setSettings] = useState<UserSettingsState>({
    activePersona: "strategist",
    customSystemPrompt: "",
    autoSuggest: true,
  });
  const [captures, setCaptures] = useState<DesktopCaptureItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [tab, setTab] = useState<WorkspaceTabId>(initialTab);
  const [searchTerm, setSearchTerm] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | CaptureMode>("all");
  const [dateFilter, setDateFilter] = useState<"all" | "today" | "7d" | "30d">("all");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [question, setQuestion] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [checkoutBanner, setCheckoutBanner] = useState<string | null>(null);
  const [checkoutSignal, setCheckoutSignal] = useState(0);

  const updater = useDesktopUpdater();

  // Studio draft state
  const [draftPersona, setDraftPersona] = useState<PersonaId | null>(null);
  const [draftCustomPrompt, setDraftCustomPrompt] = useState<string | null>(null);
  const [draftAutoSuggest, setDraftAutoSuggest] = useState<boolean | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savedSettings, setSavedSettings] = useState(false);

  useEffect(() => {
    const unsubTab = window.contexta.onWorkspaceTab((nextTab) => {
      setTab(nextTab);
    });
    const unsubToken = window.contexta.onAuthToken((customToken) => {
      void signInDesktopWithCustomToken(customToken);
    });
    const unsubCheckout = window.contexta.onCheckoutStatus((status) => {
      if (status === "success") {
        setCheckoutSignal((n) => n + 1);
        setCheckoutBanner("Payment complete! Your plan & credit balance are updating.");
      } else if (status === "cancelled") {
        setCheckoutBanner("Checkout cancelled.");
      }
    });

    return () => {
      unsubTab();
      unsubToken();
      unsubCheckout();
    };
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured()) return;
    return subscribeDesktopAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setCaptures([]);
      }
    });
  }, []);

  useEffect(() => {
    if (!user?.uid) return;
    const uid = user.uid;
    const unsubProfile = subscribeUserProfile(uid, (p) => setProfile(p));
    const unsubSettings = subscribeUserSettings(uid, (s) => {
      if (s) setSettings(s);
    });
    const unsubCaptures = subscribeUserCaptures(uid, (items) => {
      setCaptures(items);
      setSelectedId((prev) =>
        prev && items.some((item) => item.id === prev) ? prev : items[0]?.id ?? null
      );
    });

    return () => {
      unsubProfile();
      unsubSettings();
      unsubCaptures();
    };
  }, [user?.uid]);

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

  const userPlan = profile?.plan ?? "free";
  const paidPlan = isPaidPlan(userPlan);
  const totalCredits = profile?.totalCreditsRemaining ?? 0;

  const activePersona = draftPersona ?? settings.activePersona;
  const customSystemPrompt = draftCustomPrompt ?? settings.customSystemPrompt;
  const autoSuggest = draftAutoSuggest ?? settings.autoSuggest;

  function openBillingTab() {
    setBannerError(null);
    setTab("billing");
  }

  async function handleSignOut() {
    if (user?.uid) {
      await Promise.race([
        updateDesktopPresence(user.uid, false).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 500)),
      ]);
    }
    await signOutDesktop();
  }

  async function handleCopy(item: DesktopCaptureItem) {
    const latestAssistant = [...item.messages]
      .reverse()
      .find((m) => m.role === "assistant")?.content;
    await window.contexta.copyText(latestAssistant ?? item.expandedContext);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  async function handleAsk(rawQuestion: string, actionLabel?: string) {
    if (!selectedCapture || sendingChat) return;
    const trimmed = rawQuestion.trim();
    if (!trimmed) return;
    setChatError(null);
    setSendingChat(true);
    setQuestion("");
    try {
      await sendFollowUpRequest(selectedCapture.id, trimmed, actionLabel);
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        setChatError(`${err.message} Open the Billing & Credits tab above to top up.`);
      } else {
        setChatError(err instanceof Error ? err.message : "Failed to send follow-up.");
      }
    } finally {
      setSendingChat(false);
    }
  }

  async function handleSaveStudio() {
    if (!user?.uid) return;
    setBannerError(null);
    setSavingSettings(true);
    setSavedSettings(false);
    try {
      await saveUserSettings(user.uid, {
        activePersona,
        customSystemPrompt,
        autoSuggest,
      });
      setDraftPersona(null);
      setDraftCustomPrompt(null);
      setDraftAutoSuggest(null);
      setSavedSettings(true);
      setTimeout(() => setSavedSettings(false), 2000);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSavingSettings(false);
    }
  }

  return (
    <div className="w-screen h-screen bg-slate-50 text-slate-900 flex flex-col overflow-hidden select-text">
      {/* Top Bar (with macOS traffic light clearance + drag region) */}
      <header className="drag-region h-14 shrink-0 border-b border-slate-200 bg-white/95 backdrop-blur-xl pl-20 pr-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 whitespace-nowrap">
            <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-tr from-indigo-600 to-cyan-500 shadow-[0_0_8px_rgba(79,70,229,0.45)]" />
            <span>Contexta</span>
          </div>

          {user && (
            <nav className="no-drag flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setTab("history")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition ${
                  tab === "history"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <History className="h-3.5 w-3.5" />
                History ({captures.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("studio")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition ${
                  tab === "studio"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Sliders className="h-3.5 w-3.5" />
                Studio
              </button>
              <button
                type="button"
                onClick={() => setTab("billing")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition ${
                  tab === "billing"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <CreditCard className="h-3.5 w-3.5" />
                Billing &amp; Credits
              </button>
            </nav>
          )}
        </div>

        <div className="no-drag flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void window.contexta.showPill()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap transition"
            title="Show floating capture pill"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            <span>Show Pill</span>
          </button>

          {user && (
            <>
              <button
                type="button"
                onClick={openBillingTab}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs whitespace-nowrap hover:bg-slate-100 transition"
                title="Open Billing & Credits"
              >
                {paidPlan ? (
                  <Crown className="h-3.5 w-3.5 text-amber-500" />
                ) : (
                  <Coins className="h-3.5 w-3.5 text-indigo-600" />
                )}
                <span className="text-slate-700 font-medium">
                  {PLAN_LABELS[userPlan]} ·{" "}
                  <strong className="text-slate-950">{totalCredits.toLocaleString()}</strong> cr
                </span>
              </button>

              <button
                type="button"
                onClick={openBillingTab}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 whitespace-nowrap shadow-sm transition"
              >
                <Crown className="h-3.5 w-3.5" />
                {paidPlan ? "Add Credits" : "Upgrade"}
              </button>

              <span className="hidden xl:inline text-xs text-slate-500 px-1 truncate max-w-[160px]">
                {profile?.email || user.email}
              </span>

              <button
                type="button"
                disabled={updater.checking}
                onClick={() => void updater.checkForUpdates(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap transition"
                title="Check for Contexta updates"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${updater.checking ? "animate-spin" : ""}`} />
                {updater.shellVersion ? `v${updater.shellVersion}` : "Updates"}
              </button>

              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap transition"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </>
          )}
        </div>
      </header>

      {updater.availableUpdate && !updater.dismissed && (
        <div className="mx-5 mt-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-indigo-900">
          <div className="space-y-0.5">
            <div>
              Contexta <strong>v{updater.availableUpdate.latestShellVersion}</strong> is available
              {updater.shellVersion ? ` (installed v${updater.shellVersion})` : ""}.
              {updater.availableUpdate.releaseNotes ? ` ${updater.availableUpdate.releaseNotes}` : ""}
            </div>
            {updater.updating && updater.progress && (
              <div className="text-[11px] text-indigo-700">{updater.progress.message}</div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={updater.updating}
              onClick={() => void updater.installUpdate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-500 disabled:opacity-60 transition"
            >
              {updater.updating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {updater.updating ? "Updating..." : "Update & Restart"}
            </button>
          </div>
        </div>
      )}

      {updater.updateMessage && (
        <div className="mx-5 mt-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 flex items-center justify-between gap-3 text-xs text-indigo-900">
          <span>{updater.updateMessage}</span>
          <div className="flex items-center gap-2 shrink-0">
            {updater.availableUpdate && (
              <button
                type="button"
                onClick={() => void updater.openBrowserDownload()}
                className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 transition"
              >
                Open in Browser
              </button>
            )}
            <button
              type="button"
              onClick={updater.clearMessage}
              className="text-indigo-600 hover:text-indigo-900 text-[11px]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {checkoutBanner && (
        <div className="mx-5 mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">
          {checkoutBanner}
        </div>
      )}

      {bannerError && (
        <div className="mx-5 mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          {bannerError}
        </div>
      )}

      {/* Main Content */}
      {!authReady ? (
        <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
          Loading workspace...
        </div>
      ) : !user ? (
        <div className="flex-1 flex items-center justify-center px-6">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-xl">
            <div className="text-center space-y-1.5">
              <div className="mx-auto h-10 w-10 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center">
                <Sparkles className="h-5 w-5 text-indigo-600" />
              </div>
              <h2 className="text-lg font-semibold text-slate-900">Welcome to Contexta Workspace</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Sign in or register an account to sync captures, personas, and credits.
              </p>
            </div>
            <DesktopSignInForm />
          </div>
        </div>
      ) : tab === "billing" ? (
        <BillingTab profile={profile} checkoutSignal={checkoutSignal} />
      ) : tab === "studio" ? (
        <div className="flex-1 overflow-y-auto contexta-scroll p-6">
          <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 space-y-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  Customization Studio
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Changes sync immediately to your floating capture pill.
                </p>
              </div>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveStudio()}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 shadow-sm transition"
              >
                {savedSettings ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                {savingSettings ? "Saving..." : savedSettings ? "Saved" : "Save Settings"}
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {PERSONA_CHOICES.map((choice) => {
                const selected = activePersona === choice.id;
                const locked = choice.proOnly && !paidPlan;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    onClick={() => {
                      if (locked) {
                        openBillingTab();
                        return;
                      }
                      setDraftPersona(choice.id);
                    }}
                    className={`text-left rounded-xl border p-4 transition ${
                      selected
                        ? "border-indigo-500 bg-indigo-50/70 shadow-sm"
                        : "border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{choice.label}</span>
                      {choice.proOnly && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                          <Crown className="h-2.5 w-2.5 text-amber-500" />
                          Plus+
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                      {choice.description}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="desktop-custom-prompt" className="text-xs font-medium text-slate-700">
                  Custom System Prompt
                </label>
                {!paidPlan && (
                  <button
                    type="button"
                    onClick={openBillingTab}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-500"
                  >
                    Unlock with Plus, Pro or Max →
                  </button>
                )}
              </div>
              <textarea
                id="desktop-custom-prompt"
                rows={4}
                disabled={!paidPlan}
                value={customSystemPrompt}
                onChange={(e) => setDraftCustomPrompt(e.target.value)}
                placeholder={
                  paidPlan
                    ? "e.g., You are my senior staff engineer and strategist..."
                    : "Upgrade to Plus, Pro, or Max to define a custom system prompt."
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white disabled:opacity-60"
              />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Auto-Suggest Follow-Up Questions
                </div>
                <p className="text-xs text-slate-500">
                  Show 3 mode-specific prompt chips below each expanded capture.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoSuggest}
                onClick={() => setDraftAutoSuggest(!autoSuggest)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  autoSuggest ? "bg-indigo-600" : "bg-slate-300"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    autoSuggest ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0 p-4 gap-3">
          {/* Search & Filters */}
          <div className="shrink-0 flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search captures, URLs, insights, or Q&A..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white"
              />
            </div>

            <div className="flex items-center gap-1">
              {(["all", "text", "url", "region", "screen"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModeFilter(m)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition ${
                    modeFilter === m
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "bg-slate-50 text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200"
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
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 focus:outline-none focus:border-indigo-500"
            >
              <option value="all">All time</option>
              <option value="today">Today</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </select>

            <button
              type="button"
              onClick={() => setPinnedOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-medium transition ${
                pinnedOnly
                  ? "border-amber-300 bg-amber-50 text-amber-800"
                  : "border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50"
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" fill={pinnedOnly ? "currentColor" : "none"} />
              Pinned
            </button>
          </div>

          {/* Two-Pane History & Detail */}
          <div className="flex-1 min-h-0 grid gap-3 grid-cols-[330px_1fr]">
            <div className="contexta-scroll overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 space-y-2 shadow-sm">
              {filteredCaptures.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 space-y-2">
                  <p>No matching captures yet.</p>
                  <p className="text-slate-400">
                    Use the floating pill or <code>Cmd+Shift+Space</code> to capture anything on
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
                          ? "border-indigo-500 bg-indigo-50/70 shadow-sm"
                          : "border-slate-200/80 bg-slate-50/50 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-md bg-indigo-50 border border-indigo-200/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-700">
                            {item.mode}
                          </span>
                          <span className="text-[11px] text-slate-500">{item.personaUsed}</span>
                        </div>
                        {item.pinned && (
                          <Bookmark className="h-3.5 w-3.5 text-amber-500" fill="currentColor" />
                        )}
                      </div>
                      <p className="text-xs font-medium text-slate-900 line-clamp-2">
                        {item.sourcePreview || "Captured context"}
                      </p>
                      <p className="text-[11px] text-slate-500 line-clamp-2">
                        {item.expandedContext}
                      </p>
                    </button>
                  );
                })
              )}
            </div>

            {selectedCapture ? (
              <div className="rounded-2xl border border-slate-200 bg-white flex flex-col min-h-0 overflow-hidden shadow-sm">
                <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-4 shrink-0 bg-slate-50/50">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-indigo-700">
                        {selectedCapture.mode}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] text-slate-600">
                        {selectedCapture.personaUsed}
                      </span>
                      <span className="text-xs text-slate-400">
                        {selectedCapture.createdAtMs
                          ? new Date(selectedCapture.createdAtMs).toLocaleString()
                          : "Just now"}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-slate-900 break-words">
                      {selectedCapture.sourcePreview}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopy(selectedCapture)}
                      className="rounded-lg p-2 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition"
                      title="Copy answer"
                    >
                      {copiedId === selectedCapture.id ? (
                        <Check className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void setCapturePinned(selectedCapture.id, !selectedCapture.pinned)
                      }
                      className={`rounded-lg p-2 transition ${
                        selectedCapture.pinned
                          ? "text-amber-600 bg-amber-50"
                          : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                      }`}
                      title={selectedCapture.pinned ? "Unpin" : "Pin capture"}
                    >
                      <Bookmark
                        className="h-4 w-4"
                        fill={selectedCapture.pinned ? "currentColor" : "none"}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteCapture(selectedCapture.id)}
                      className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition"
                      title="Delete capture"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="contexta-scroll flex-1 overflow-y-auto p-5 space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <MarkdownView content={selectedCapture.expandedContext} />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                      <Wand2 className="h-3.5 w-3.5 text-indigo-600" />
                      Quick AI Actions
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {resolveSuggestedActions(selectedCapture.suggestedActions).map(
                        (action) => (
                          <button
                            key={action.id}
                            type="button"
                            disabled={sendingChat}
                            onClick={() => void handleAsk(action.prompt, action.label)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 transition"
                            title={action.prompt}
                          >
                            <Wand2 className="h-3 w-3 text-indigo-600" />
                            <span>{action.label}</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {selectedCapture.suggestedQuestions.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                        Suggested Questions
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {selectedCapture.suggestedQuestions.map((q) => (
                          <button
                            key={q}
                            type="button"
                            disabled={sendingChat}
                            onClick={() => void handleAsk(q)}
                            className="text-left rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50 transition"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedCapture.messages.length > 0 && (
                    <div className="space-y-3 pt-2 border-t border-slate-200">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                        Follow-Up Thread
                      </div>
                      {selectedCapture.messages.map((msg, idx) =>
                        msg.role === "user" ? (
                          <div
                            key={idx}
                            className="ml-auto max-w-[85%] rounded-2xl bg-indigo-600 px-4 py-2 text-xs text-white shadow-sm"
                          >
                            {msg.content}
                          </div>
                        ) : (
                          <div
                            key={idx}
                            className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5"
                          >
                            <MarkdownView content={msg.content} />
                            <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-slate-200">
                              <button
                                type="button"
                                onClick={() => void window.contexta.copyText(msg.content)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-100 transition"
                              >
                                <Copy className="h-3 w-3" />
                                Copy
                              </button>
                              <button
                                type="button"
                                onClick={() => void insertTextOrCopy(msg.content)}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 transition"
                              >
                                <ArrowUpRight className="h-3 w-3" />
                                Insert into App
                              </button>
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {sendingChat && (
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                      <span>Generating follow-up answer...</span>
                    </div>
                  )}

                  {chatError && <p className="text-xs text-rose-600">{chatError}</p>}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAsk(question);
                  }}
                  className="shrink-0 flex items-center gap-2 border-t border-slate-200 p-3.5 bg-slate-50/70"
                >
                  <input
                    type="text"
                    value={question}
                    disabled={sendingChat}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask a follow-up question about this capture..."
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    disabled={!question.trim() || sendingChat}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40 transition"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Ask
                  </button>
                </form>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-white flex items-center justify-center text-xs text-slate-500 shadow-sm">
                Select a capture to inspect its expanded context and Q&amp;A thread.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

