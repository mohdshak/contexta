import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  Crop,
  Crown,
  GripVertical,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  LogIn,
  LogOut,
  Maximize2,
  ShieldAlert,
  Sliders,
  Sparkles,
  User as UserIcon,
  X,
} from "lucide-react";
import { AiCard, type AnalyzeUiError } from "./components/AiCard";
import { CropOverlay } from "./components/CropOverlay";
import { PermissionCard } from "./components/PermissionCard";
import { WorkspaceWindow } from "./components/WorkspaceWindow";
import {
  API_BASE_URL,
  AuthRequiredError,
  PayloadTooLargeError,
  QuotaExceededError,
  UrlRequiresCaptureError,
  analyzeCaptureRequest,
  createCheckoutUrl,
  sendFollowUpRequest,
} from "./lib/api";
import {
  isFirebaseConfigured,
  setCapturePinned,
  signInDesktopWithCustomToken,
  signOutDesktop,
  subscribeDesktopAuth,
  subscribeUserProfile,
  subscribeUserSettings,
  updateDesktopPresence,
} from "./lib/firebase";
import { compressImageDataUrl } from "./lib/image";
import type {
  AnalyzeResult,
  CapturePayload,
  ChatMessageItem,
  ClipboardImageEvent,
  PermissionStatus,
  PersonaId,
  UserProfileState,
  UserSettingsState,
} from "./types";

function mapAnalyzeError(err: unknown): AnalyzeUiError {
  if (err instanceof AuthRequiredError) {
    return { kind: "auth", message: err.message };
  }
  if (err instanceof QuotaExceededError) {
    return { kind: "quota", message: err.message };
  }
  if (err instanceof UrlRequiresCaptureError) {
    return { kind: "url_capture", message: err.message };
  }
  if (err instanceof PayloadTooLargeError) {
    return { kind: "payload", message: err.message };
  }
  if (err instanceof Error && err.message === "FIREBASE_NOT_CONFIGURED") {
    return {
      kind: "generic",
      message:
        "Desktop Firebase env variables are not set. Populate apps/desktop/.env to connect auth & AI.",
    };
  }
  return {
    kind: "generic",
    message: err instanceof Error ? err.message : "Failed to analyze capture.",
  };
}

function FloatingAssistant() {
  const [permissions, setPermissions] = useState<PermissionStatus | null>(null);
  const [showPermissions, setShowPermissions] = useState(false);
  const [showAccountPanel, setShowAccountPanel] = useState(false);
  const [showQuickInput, setShowQuickInput] = useState(false);
  const [quickInputText, setQuickInputText] = useState("");
  const [quickInputHint, setQuickInputHint] = useState<string | null>(null);
  const [clipboardImg, setClipboardImg] = useState<ClipboardImageEvent>({ available: false });

  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfileState | null>(null);
  const [settings, setSettings] = useState<UserSettingsState | null>(null);

  const [capture, setCapture] = useState<CapturePayload | null>(null);
  const [analysis, setAnalysis] = useState<AnalyzeResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<AnalyzeUiError | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [sendingChat, setSendingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [persona, setPersona] = useState<PersonaId>("strategist");
  const [pinned, setPinned] = useState(false);
  const [busyMode, setBusyMode] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const personaRef = useRef<PersonaId>(persona);
  personaRef.current = persona;
  const contentRef = useRef<HTMLDivElement | null>(null);

  const refreshPermissions = useCallback(async () => {
    const status = await window.contexta.getPermissions();
    setPermissions(status);
    if (status.platform === "darwin" && status.screen !== "granted") {
      setShowPermissions(true);
    }
  }, []);

  const runAnalysis = useCallback(
    async (payload: CapturePayload, activePersona: PersonaId) => {
      setAnalyzing(true);
      setAnalyzeError(null);
      setChatError(null);
      try {
        const result = await analyzeCaptureRequest(payload, activePersona);
        setAnalysis(result);
      } catch (err) {
        setAnalysis(null);
        setAnalyzeError(mapAnalyzeError(err));
      } finally {
        setAnalyzing(false);
      }
    },
    []
  );

  const startCaptureAnalysis = useCallback(
    (payload: CapturePayload) => {
      setErrorBanner(null);
      setShowQuickInput(false);
      setShowPermissions(false);
      setShowAccountPanel(false);
      setPinned(false);
      setMessages([]);
      setAnalysis(null);
      setCapture(payload);
      void runAnalysis(payload, personaRef.current);
    },
    [runAnalysis]
  );

  // Firebase Auth subscription + contexta:// deep link handoff
  useEffect(() => {
    const unsubAuth = subscribeDesktopAuth((nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setSettings(null);
      }
    });

    const handleCustomToken = async (customToken: string) => {
      try {
        await signInDesktopWithCustomToken(customToken);
        setErrorBanner(null);
        setShowAccountPanel(false);
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Failed to complete desktop sign-in."
        );
      }
    };

    const unsubToken = window.contexta.onAuthToken((token) => {
      void handleCustomToken(token);
    });

    void window.contexta.consumePendingAuthToken().then((pending) => {
      if (pending) {
        void handleCustomToken(pending);
      }
    });

    return () => {
      unsubAuth();
      unsubToken();
    };
  }, []);

  // Real-time Firestore listeners for user plan (Pro unlock), settings, and desktop presence
  useEffect(() => {
    if (!user?.uid) return;
    const uid = user.uid;

    const unsubProfile = subscribeUserProfile(uid, (nextProfile) => {
      setProfile(nextProfile);
    });
    const unsubSettings = subscribeUserSettings(uid, (nextSettings) => {
      setSettings(nextSettings);
      if (nextSettings?.activePersona) {
        setPersona(nextSettings.activePersona);
      }
    });

    void updateDesktopPresence(uid, true).catch(() => {});
    const heartbeat = setInterval(() => {
      void updateDesktopPresence(uid, true).catch(() => {});
    }, 30000);

    return () => {
      clearInterval(heartbeat);
      unsubProfile();
      unsubSettings();
    };
  }, [user?.uid]);

  // Electron capture & permission listeners
  useEffect(() => {
    void refreshPermissions();

    const unsubCapture = window.contexta.onCaptureResult((payload) => {
      startCaptureAnalysis(payload);
    });

    const unsubError = window.contexta.onCaptureError((err) => {
      setErrorBanner(err.message);
      if (err.code === "SCREEN_PERMISSION_REQUIRED") {
        setShowPermissions(true);
      }
    });

    const unsubFallback = window.contexta.onSmartCaptureFallback((fallback) => {
      setShowPermissions(false);
      setShowAccountPanel(false);
      setCapture(null);
      setShowQuickInput(true);
      setQuickInputText(fallback.fallbackClipboardText ?? "");
      setQuickInputHint(
        "Accessibility permission is off — paste text/URL below or use Crop / Screen."
      );
    });

    const unsubClipboardImg = window.contexta.onClipboardImage((evt) => {
      setClipboardImg(evt);
    });

    return () => {
      unsubCapture();
      unsubError();
      unsubFallback();
      unsubClipboardImg();
    };
  }, [refreshPermissions, startCaptureAnalysis]);

  // Keep the frameless Electron window sized to the exact rendered content height.
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const targetWidth = 530;
      const targetHeight = Math.max(58, Math.ceil(rect.height) + 4);
      void window.contexta.resizeWindow(targetWidth, targetHeight);
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [capture, showPermissions, showAccountPanel, showQuickInput, clipboardImg.available, errorBanner]);

  function openDesktopSignIn() {
    void window.contexta.openExternal(`${API_BASE_URL}/auth/desktop`);
  }

  async function handleUpgradeToPro() {
    setErrorBanner(null);
    if (!user) {
      openDesktopSignIn();
      return;
    }
    try {
      const checkoutUrl = await createCheckoutUrl();
      await window.contexta.openExternal(checkoutUrl);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to start checkout.");
    }
  }

  async function handleSmartCapture() {
    setErrorBanner(null);
    setBusyMode("smart");
    try {
      await window.contexta.smartCapture(true);
    } finally {
      setBusyMode(null);
    }
  }

  async function handleRegionCrop() {
    setErrorBanner(null);
    setBusyMode("region");
    try {
      await window.contexta.startRegionCapture();
    } finally {
      setBusyMode(null);
    }
  }

  async function handleFullScreen() {
    setErrorBanner(null);
    setBusyMode("screen");
    try {
      const res = await window.contexta.captureFullScreen();
      if (!res.ok) {
        if (res.error === "SCREEN_PERMISSION_REQUIRED") {
          setShowPermissions(true);
          setErrorBanner("Grant Screen Recording permission to capture the screen.");
        } else {
          setErrorBanner(res.error);
        }
        return;
      }
      const compressed = await compressImageDataUrl(res.dataUrl, {
        maxWidth: 1440,
        quality: 0.75,
      });
      startCaptureAnalysis({
        mode: "screen",
        imageBase64: compressed.imageBase64,
        previewDataUrl: compressed.dataUrl,
        width: compressed.width,
        height: compressed.height,
        bytes: compressed.bytes,
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Screen capture failed.");
    } finally {
      setBusyMode(null);
    }
  }

  async function handleAnalyzeClipboardImage() {
    setErrorBanner(null);
    setBusyMode("clipboard-image");
    try {
      const clip = await window.contexta.readClipboardImage();
      if (!clip) {
        setClipboardImg({ available: false });
        return;
      }
      const compressed = await compressImageDataUrl(clip.dataUrl, {
        maxWidth: 1440,
        quality: 0.75,
      });
      await window.contexta.dismissClipboardImage();
      startCaptureAnalysis({
        mode: "region",
        imageBase64: compressed.imageBase64,
        previewDataUrl: compressed.dataUrl,
        width: compressed.width,
        height: compressed.height,
        bytes: compressed.bytes,
      });
    } finally {
      setBusyMode(null);
    }
  }

  function submitQuickInput() {
    const trimmed = quickInputText.trim();
    if (!trimmed) return;
    if (/^https?:\/\/\S+$/i.test(trimmed)) {
      startCaptureAnalysis({ mode: "url", url: trimmed });
    } else {
      startCaptureAnalysis({ mode: "text", content: trimmed });
    }
  }

  function handleChangePersona(next: PersonaId) {
    setPersona(next);
    if (capture) {
      setMessages([]);
      setPinned(false);
      void runAnalysis(capture, next);
    }
  }

  async function handleTogglePin() {
    if (!analysis?.captureId) return;
    const nextPinned = !pinned;
    setPinned(nextPinned);
    try {
      await setCapturePinned(analysis.captureId, nextPinned);
    } catch {
      setPinned(!nextPinned);
    }
  }

  async function handleSendQuestion(question: string) {
    if (!analysis?.captureId) return;
    setChatError(null);
    setMessages((prev) => [...prev, { role: "user", content: question }]);
    setSendingChat(true);
    try {
      const answer = await sendFollowUpRequest(analysis.captureId, question);
      setMessages((prev) => [...prev, { role: "assistant", content: answer }]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Failed to send follow-up.");
    } finally {
      setSendingChat(false);
    }
  }

  async function handleQuitApp() {
    if (user?.uid) {
      await Promise.race([
        updateDesktopPresence(user.uid, false).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    }
    await window.contexta.quitApp();
  }

  async function handleSignOut() {
    if (user?.uid) {
      await Promise.race([
        updateDesktopPresence(user.uid, false).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    }
    await signOutDesktop();
  }

  const userPlan = profile?.plan ?? "free";
  const freeRemaining = Math.max(0, 5 - (profile?.freeCapturesUsedToday ?? 0));
  const needsAttention =
    permissions?.platform === "darwin" &&
    (permissions.screen !== "granted" || !permissions.accessibility);

  return (
    <div ref={contentRef} className="w-full p-2 flex flex-col items-center gap-2 bg-transparent">
      {/* Always-On-Top Translucent Floating Pill */}
      <div className="drag-region flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/88 backdrop-blur-2xl px-2.5 py-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.55)]">
        <div
          className="flex items-center gap-1 pl-1 pr-1 text-slate-400 cursor-grab active:cursor-grabbing"
          title="Drag Contexta pill"
        >
          <GripVertical className="h-3.5 w-3.5" />
          <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-tr from-indigo-500 to-cyan-400 shadow-[0_0_10px_rgba(99,102,241,0.8)]" />
        </div>

        <button
          type="button"
          onClick={() => void handleSmartCapture()}
          disabled={busyMode !== null}
          className="no-drag inline-flex items-center gap-1.5 rounded-full bg-indigo-500/90 hover:bg-indigo-400 px-3 py-1 text-xs font-medium text-white transition disabled:opacity-50"
          title="Smart capture selected text, URL, or region (Cmd/Ctrl+Shift+Space)"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{busyMode === "smart" ? "Capturing..." : "Understand"}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setCapture(null);
            setShowPermissions(false);
            setShowAccountPanel(false);
            setQuickInputHint(null);
            setShowQuickInput((v) => !v);
          }}
          className={`no-drag rounded-full p-1.5 transition ${
            showQuickInput
              ? "bg-white/15 text-white"
              : "text-slate-300 hover:bg-white/10 hover:text-white"
          }`}
          title="Paste URL or text"
        >
          <Link2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void handleRegionCrop()}
          disabled={busyMode !== null}
          className="no-drag rounded-full p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition disabled:opacity-50"
          title="Crop screen region"
        >
          <Crop className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void handleFullScreen()}
          disabled={busyMode !== null}
          className="no-drag rounded-full p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition disabled:opacity-50"
          title="Capture full screen"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void window.contexta.openWorkspace("history")}
          className="no-drag rounded-full p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
          title="Open Contexta Workspace (History & Studio)"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => {
            setCapture(null);
            setShowQuickInput(false);
            setShowAccountPanel(false);
            setShowPermissions((v) => !v);
          }}
          className="no-drag relative rounded-full p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
          title="Permissions status"
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          {needsAttention && (
            <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-amber-400" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setCapture(null);
            setShowQuickInput(false);
            setShowPermissions(false);
            setShowAccountPanel((v) => !v);
          }}
          className={`no-drag inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium transition ${
            user
              ? userPlan === "pro"
                ? "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                : "bg-white/10 text-slate-200 hover:bg-white/15"
              : "bg-white/5 text-slate-300 hover:bg-white/15"
          }`}
          title={user ? "Account & plan" : "Sign in"}
        >
          {user ? (
            userPlan === "pro" ? (
              <>
                <Crown className="h-3 w-3 text-amber-400" />
                <span>Pro</span>
              </>
            ) : (
              <>
                <UserIcon className="h-3 w-3" />
                <span>{freeRemaining}/5</span>
              </>
            )
          ) : (
            <>
              <LogIn className="h-3 w-3" />
              <span>Sign in</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleQuitApp()}
          className="no-drag rounded-full p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300 transition"
          title="Quit Contexta"
          aria-label="Quit Contexta"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Clipboard Image Bonus Chip */}
      {clipboardImg.available && !capture && !showPermissions && !showAccountPanel && (
        <div className="no-drag flex items-center gap-2 rounded-full border border-indigo-400/30 bg-slate-950/90 backdrop-blur-xl px-3 py-1 text-xs text-indigo-200 shadow-lg">
          <button
            type="button"
            onClick={() => void handleAnalyzeClipboardImage()}
            className="inline-flex items-center gap-1.5 hover:text-white transition"
          >
            <ImageIcon className="h-3.5 w-3.5 text-indigo-400" />
            <span>
              Analyze Copied Image ({clipboardImg.width}×{clipboardImg.height})
            </span>
          </button>
          <button
            type="button"
            onClick={() => void window.contexta.dismissClipboardImage()}
            className="text-slate-400 hover:text-white transition"
            aria-label="Dismiss clipboard image chip"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Error Banner */}
      {errorBanner && !capture && !showPermissions && !showAccountPanel && (
        <div className="no-drag rounded-xl border border-rose-500/40 bg-slate-950/90 px-3 py-1.5 text-[11px] text-rose-300 shadow-lg">
          {errorBanner}
        </div>
      )}

      {/* Account & Plan Panel */}
      {showAccountPanel && !capture && !showPermissions && (
        <div className="no-drag w-full rounded-2xl border border-white/15 bg-slate-950/92 backdrop-blur-2xl p-4 text-slate-100 shadow-2xl space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-white">
                {user ? profile?.email || user.email || "Signed in" : "Connect Contexta Account"}
              </div>
              <div className="text-[11px] text-slate-400">
                {user
                  ? userPlan === "pro"
                    ? "Contexta Pro — Unlimited captures & custom personas"
                    : `Free Plan — ${freeRemaining} of 5 captures remaining today`
                  : isFirebaseConfigured()
                    ? "Sign in via browser to sync history, personas, and Pro status."
                    : "Set VITE_FIREBASE_* keys in apps/desktop/.env to enable sign-in."}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAccountPanel(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!user ? (
              <button
                type="button"
                onClick={openDesktopSignIn}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-400 transition"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In via Browser
              </button>
            ) : (
              <>
                {userPlan !== "pro" && (
                  <button
                    type="button"
                    onClick={() => void handleUpgradeToPro()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-indigo-500 px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 transition"
                  >
                    <Crown className="h-3.5 w-3.5" />
                    Upgrade to Pro
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowAccountPanel(false);
                    void window.contexta.openWorkspace("history");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 transition"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Open Workspace
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAccountPanel(false);
                    void window.contexta.openWorkspace("studio");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 transition"
                >
                  <Sliders className="h-3.5 w-3.5" />
                  Studio
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-xs font-medium text-slate-400 hover:bg-white/5 hover:text-white transition"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Quick-Paste / URL Input */}
      {showQuickInput && !capture && !showPermissions && !showAccountPanel && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuickInput();
          }}
          className="no-drag w-full rounded-2xl border border-white/15 bg-slate-950/90 backdrop-blur-2xl p-3 shadow-2xl space-y-2"
        >
          {quickInputHint && <p className="text-[11px] text-amber-300">{quickInputHint}</p>}
          <div className="flex items-center gap-2">
            <input
              type="text"
              autoFocus
              value={quickInputText}
              onChange={(e) => setQuickInputText(e.target.value)}
              placeholder="Paste a URL (https://...) or any text snippet..."
              className="flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400"
            />
            <button
              type="submit"
              disabled={!quickInputText.trim()}
              className="rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-40 transition"
            >
              Analyze
            </button>
          </div>
        </form>
      )}

      {/* Guided Permission Card */}
      {showPermissions && permissions && (
        <PermissionCard
          permissions={permissions}
          onRecheck={() => void refreshPermissions()}
          onClose={() => setShowPermissions(false)}
        />
      )}

      {/* Expandable Glassmorphic AI Card */}
      {capture && !showPermissions && (
        <AiCard
          capture={capture}
          analysis={analysis}
          analyzing={analyzing}
          analyzeError={analyzeError}
          messages={messages}
          sendingChat={sendingChat}
          chatError={chatError}
          persona={persona}
          userPlan={userPlan}
          autoSuggest={settings?.autoSuggest ?? true}
          pinned={pinned}
          onChangePersona={handleChangePersona}
          onTogglePin={() => void handleTogglePin()}
          onSendQuestion={(q) => void handleSendQuestion(q)}
          onSignIn={openDesktopSignIn}
          onUpgrade={() => void handleUpgradeToPro()}
          onCaptureRegionFallback={() => {
            setCapture(null);
            void handleRegionCrop();
          }}
          onRetryAnalyze={() => void runAnalysis(capture, persona)}
          onClose={() => setCapture(null)}
        />
      )}
    </div>
  );
}

export default function App() {
  const [hash, setHash] = useState(() => window.location.hash);

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  if (hash === "#/crop") {
    return <CropOverlay />;
  }

  if (hash.startsWith("#/workspace")) {
    const initialTab = hash.includes("tab=studio") ? "studio" : "history";
    return <WorkspaceWindow initialTab={initialTab} />;
  }

  return <FloatingAssistant />;
}
