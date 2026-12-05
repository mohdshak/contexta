import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  ArrowUpCircle,
  Coins,
  CreditCard,
  Crop,
  Crown,
  ExternalLink,
  GripVertical,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Maximize2,
  MousePointerClick,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Sparkles,
  User as UserIcon,
  X,
} from "lucide-react";
import { AiCard, type AnalyzeUiError } from "./components/AiCard";
import { CropOverlay } from "./components/CropOverlay";
import { DesktopSignInForm } from "./components/DesktopSignInForm";
import { PermissionCard } from "./components/PermissionCard";
import { WorkspaceWindow } from "./components/WorkspaceWindow";
import {
  API_BASE_URL,
  AuthRequiredError,
  PayloadTooLargeError,
  QuotaExceededError,
  UrlRequiresCaptureError,
  analyzeCaptureRequest,
  sendFollowUpRequest,
} from "./lib/api";
import { PLAN_LABELS, isPaidPlan } from "./lib/billing";
import {
  setCapturePinned,
  signInDesktopWithCustomToken,
  signOutDesktop,
  subscribeDesktopAuth,
  subscribeUserProfile,
  subscribeUserSettings,
  updateDesktopPresence,
} from "./lib/firebase";
import { compressImageDataUrl } from "./lib/image";
import { useDesktopUpdater } from "./lib/useDesktopUpdater";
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
  const [pendingAutoCapture, setPendingAutoCapture] = useState<CapturePayload | null>(null);
  const [analysis, setAnalysis] = useState<AnalyzeResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<AnalyzeUiError | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [sendingChat, setSendingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [persona, setPersona] = useState<PersonaId>("strategist");
  const [pinned, setPinned] = useState(false);
  const [busyMode, setBusyMode] = useState<string | null>(null);
  const [autoDetect, setAutoDetect] = useState(false);
  const [autoNotice, setAutoNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const updater = useDesktopUpdater();

  const personaRef = useRef<PersonaId>(persona);
  personaRef.current = persona;
  const contentRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);

  const refreshPermissions = useCallback(async () => {
    const status = await window.contexta.getPermissions();
    setPermissions(status);
    if (status.platform === "darwin" && (status.screen !== "granted" || !status.accessibility)) {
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
      setPendingAutoCapture(null);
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

    const unsubAutoDetected = window.contexta.onAutoDetected?.((payload) => {
      setErrorBanner(null);
      setAutoNotice(null);
      setPendingAutoCapture(payload);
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
        fallback.reason === "ACCESSIBILITY_REQUIRED"
          ? "Accessibility permission is off — paste text/URL below or grant access."
          : fallback.message ||
              "Could not read active selection automatically — paste text/URL below."
      );
    });

    const unsubClipboardImg = window.contexta.onClipboardImage((evt) => {
      setClipboardImg(evt);
    });

    const unsubAutoStatus = window.contexta.onAutoDetectStatus?.((status) => {
      setAutoDetect(status.enabled);
      setPermissions((prev) =>
        prev ? { ...prev, accessibility: status.axTrusted } : prev
      );
      if (status.enabled && status.axTrusted) {
        setAutoNotice(null);
      }
    });

    void window.contexta.getAutoDetect?.().then((enabled) => {
      setAutoDetect(Boolean(enabled));
    });

    return () => {
      unsubCapture();
      unsubAutoDetected?.();
      unsubError();
      unsubFallback();
      unsubClipboardImg();
      unsubAutoStatus?.();
    };
  }, [refreshPermissions, startCaptureAnalysis]);

  // Fallback clipboard Auto-Detect ONLY when running inside an older v0.1.0 shell without native watcher IPC
  useEffect(() => {
    if (!autoDetect || typeof window.contexta.setAutoDetect === "function") return;
    let baselineText = "";
    let baselineImg = "";
    let initialized = false;

    const timer = setInterval(async () => {
      try {
        const text = await window.contexta.readClipboardText();
        const img = await window.contexta.readClipboardImage();
        const imgSig = img ? `${img.width}x${img.height}:${img.dataUrl.slice(0, 64)}` : "";

        if (!initialized) {
          baselineText = text;
          baselineImg = imgSig;
          initialized = true;
          return;
        }

        if (img && imgSig && imgSig !== baselineImg) {
          baselineImg = imgSig;
          const compressed = await compressImageDataUrl(img.dataUrl, {
            maxWidth: 1440,
            quality: 0.75,
          });
          await window.contexta.dismissClipboardImage();
          setPendingAutoCapture({
            mode: "region",
            imageBase64: compressed.imageBase64,
            previewDataUrl: compressed.dataUrl,
            width: compressed.width,
            height: compressed.height,
            bytes: compressed.bytes,
          });
          return;
        }

        const trimmed = text.trim();
        if (text !== baselineText && trimmed.length >= 2 && trimmed.length <= 12000) {
          baselineText = text;
          if (/^https?:\/\/\S+$/i.test(trimmed)) {
            setPendingAutoCapture({ mode: "url", url: trimmed });
          } else {
            setPendingAutoCapture({ mode: "text", content: trimmed });
          }
        }
      } catch {
        // Ignore transient clipboard read errors.
      }
    }, 850);

    return () => clearInterval(timer);
  }, [autoDetect, startCaptureAnalysis]);

  // Toggle floating pill focusability only when keyboard input panels are open (and reset when cards close)
  useEffect(() => {
    const needsKeyboard = showQuickInput || showAccountPanel || showPermissions;
    if (needsKeyboard) {
      void window.contexta.setPillFocusable?.(true);
    } else if (!capture) {
      void window.contexta.setPillFocusable?.(false);
    }
  }, [capture, showQuickInput, showAccountPanel, showPermissions]);

  // Keep the frameless Electron window sized to the exact rendered content height.
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const pillWidth = pillRef.current?.getBoundingClientRect().width ?? 510;
      const expanded = Boolean(
        capture ||
          pendingAutoCapture ||
          showPermissions ||
          showAccountPanel ||
          showQuickInput ||
          errorBanner
      );
      const targetWidth = Math.max(Math.ceil(pillWidth) + 28, expanded ? 560 : 510);
      const targetHeight = Math.max(58, Math.ceil(rect.height) + 4);
      void window.contexta.resizeWindow(targetWidth, targetHeight);
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [
    capture,
    pendingAutoCapture,
    showPermissions,
    showAccountPanel,
    showQuickInput,
    clipboardImg.available,
    errorBanner,
    autoNotice,
    updater.availableUpdate,
    updater.updating,
    updater.progress,
    updater.updateMessage,
    updater.dismissed,
  ]);

  function openDesktopSignIn() {
    setCapture(null);
    setShowPermissions(false);
    setShowQuickInput(false);
    setShowAccountPanel(true);
  }

  function openBillingPlans() {
    setErrorBanner(null);
    if (!user) {
      openDesktopSignIn();
      return;
    }
    setShowAccountPanel(false);
    void window.contexta.openExternal(`${API_BASE_URL}/billing`);
  }

  function openWorkspaceBilling() {
    setShowAccountPanel(false);
    void window.contexta.openWorkspace("billing");
  }

  async function handleSmartCapture() {
    setErrorBanner(null);
    setAutoNotice(null);
    setBusyMode("smart");
    try {
      await window.contexta.smartCapture(true);
    } finally {
      setBusyMode(null);
    }
  }

  async function handleToggleAutoDetect() {
    setErrorBanner(null);
    const next = !autoDetect;
    if (typeof window.contexta.setAutoDetect === "function") {
      const res = await window.contexta.setAutoDetect(next);
      setAutoDetect(res.enabled);
      if (res.enabled) {
        if (!res.axTrusted && permissions?.platform === "darwin") {
          setAutoNotice(
            "Clipboard auto-detect active. Grant Accessibility to also auto-detect clicks & text selection."
          );
        } else {
          setAutoNotice("Auto-Detect ON — select text/URL or click an image anywhere.");
        }
      } else {
        setAutoNotice(null);
      }
      return;
    }

    setAutoDetect(next);
    setAutoNotice(
      next
        ? "Auto-Detect (Clipboard) ON — update Contexta app to enable click/selection detection."
        : null
    );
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

  async function handleSendQuestion(question: string, actionLabel?: string) {
    if (!analysis?.captureId) return;
    setChatError(null);
    setMessages((prev) => [...prev, { role: "user", content: actionLabel || question }]);
    setSendingChat(true);
    try {
      const answer = await sendFollowUpRequest(analysis.captureId, question, actionLabel);
      setMessages((prev) => [...prev, { role: "assistant", content: answer }]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Failed to send follow-up.");
    } finally {
      setSendingChat(false);
    }
  }

  async function handleHidePill() {
    await window.contexta.hidePill();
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
  const paidPlan = isPaidPlan(userPlan);
  const subCredits = profile?.subscriptionCreditsRemaining ?? 0;
  const topupCredits = profile?.topupCreditsRemaining ?? 0;
  const totalCredits = profile?.totalCreditsRemaining ?? 0;
  const needsAttention =
    permissions?.platform === "darwin" &&
    (permissions.screen !== "granted" || !permissions.accessibility);

  return (
    <div ref={contentRef} className="w-full p-2 flex flex-col items-center gap-2 bg-transparent">
      {/* Always-On-Top Translucent Light Floating Pill */}
      <div
        ref={pillRef}
        className="drag-region flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/94 backdrop-blur-2xl px-2.5 py-1.5 shadow-[0_12px_36px_rgba(15,23,42,0.14)]"
      >
        <div
          className="flex items-center gap-1 pl-1 pr-1 text-slate-400 cursor-grab active:cursor-grabbing"
          title="Drag Contexta pill"
        >
          <GripVertical className="h-3.5 w-3.5" />
          <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-tr from-indigo-600 to-cyan-500 shadow-[0_0_8px_rgba(79,70,229,0.45)]" />
        </div>

        <button
          type="button"
          onClick={() => void handleSmartCapture()}
          disabled={busyMode !== null}
          className="no-drag inline-flex items-center gap-1.5 rounded-full bg-indigo-600 hover:bg-indigo-500 px-3 py-1 text-xs font-medium text-white transition disabled:opacity-50 shadow-sm"
          title="Smart capture selected text, URL, or region (Cmd/Ctrl+Shift+Space)"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{busyMode === "smart" ? "Capturing..." : "Understand"}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleToggleAutoDetect()}
          className={`no-drag inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium border transition ${
            autoDetect
              ? "border-emerald-300 bg-emerald-50 text-emerald-700 shadow-sm"
              : "border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
          title={
            autoDetect
              ? "Auto-Detect ON: previews clicked/selected text, URLs & images before using credits (click to pause)"
              : "Enable Auto-Detect for clicked/selected text, URLs & images"
          }
        >
          <MousePointerClick className="h-3 w-3" />
          <span>Auto</span>
          {autoDetect && (
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
          )}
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
              ? "bg-slate-200 text-slate-900"
              : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          }`}
          title="Paste URL or text"
        >
          <Link2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void handleRegionCrop()}
          disabled={busyMode !== null}
          className="no-drag rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition disabled:opacity-50"
          title="Crop screen region"
        >
          <Crop className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void handleFullScreen()}
          disabled={busyMode !== null}
          className="no-drag rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition disabled:opacity-50"
          title="Capture full screen"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void window.contexta.openWorkspace("history")}
          className="no-drag rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition"
          title="Open Contexta Workspace (History & Studio)"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
        </button>

        {needsAttention && (
          <button
            type="button"
            onClick={() => {
              setCapture(null);
              setShowQuickInput(false);
              setShowAccountPanel(false);
              setShowPermissions((v) => !v);
            }}
            className="no-drag relative rounded-full p-1.5 text-amber-600 hover:bg-amber-50 transition"
            title="macOS permissions required for full capture"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-amber-500" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setCapture(null);
            setShowQuickInput(false);
            setShowPermissions(false);
            setShowAccountPanel((v) => !v);
          }}
          className={`no-drag relative inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium transition ${
            user
              ? paidPlan
                ? "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
          }`}
          title={user ? `${PLAN_LABELS[userPlan]} Plan · ${totalCredits.toLocaleString()} credits` : "Sign in & Tools"}
        >
          {user ? (
            paidPlan ? (
              <>
                <Crown className="h-3 w-3 text-amber-500" />
                <span>{totalCredits.toLocaleString()}</span>
              </>
            ) : (
              <>
                <UserIcon className="h-3 w-3" />
                <span>{totalCredits.toLocaleString()} cr</span>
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
          onClick={() => void handleHidePill()}
          className="no-drag rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
          title="Hide floating pill (reopen via Menu Bar, Workspace, or Cmd/Ctrl+Shift+Space)"
          aria-label="Hide floating pill"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* In-App Update Notification Chip */}
      {updater.availableUpdate &&
        !updater.dismissed &&
        !capture &&
        !showPermissions &&
        !showAccountPanel &&
        !showQuickInput && (
          <div className="no-drag flex items-center gap-2 rounded-full border border-indigo-200 bg-white/95 backdrop-blur-xl px-3 py-1.5 text-[11px] text-slate-800 shadow-lg">
            <ArrowUpCircle className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
            <span className="truncate max-w-[300px]">
              {updater.updating && updater.progress
                ? updater.progress.message
                : `Contexta v${updater.availableUpdate.latestShellVersion} update ready`}
            </span>
            <button
              type="button"
              disabled={updater.updating}
              onClick={() => void updater.installUpdate()}
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[10px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-60 transition"
            >
              {updater.updating && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
              {updater.updating ? "Updating..." : "Update Now"}
            </button>
            {!updater.updating && (
              <button
                type="button"
                onClick={updater.dismissUpdate}
                className="text-slate-400 hover:text-slate-700 transition"
                aria-label="Dismiss update notification"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

      {/* Update Status Message */}
      {updater.updateMessage &&
        !capture &&
        !showPermissions &&
        !showAccountPanel &&
        !showQuickInput && (
          <div className="no-drag flex items-center gap-2 rounded-xl border border-indigo-200 bg-white/95 px-3 py-1.5 text-[11px] text-slate-700 shadow-lg">
            <span className="max-w-[330px]">{updater.updateMessage}</span>
            {updater.availableUpdate && (
              <button
                type="button"
                onClick={() => void updater.openBrowserDownload()}
                className="shrink-0 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-indigo-500 transition"
              >
                Open in Browser
              </button>
            )}
            <button
              type="button"
              onClick={updater.clearMessage}
              className="text-slate-400 hover:text-slate-700 transition"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

      {/* Clipboard Image Bonus Chip */}
      {clipboardImg.available && !capture && !showPermissions && !showAccountPanel && (
        <div className="no-drag flex items-center gap-2 rounded-full border border-indigo-200 bg-white/95 backdrop-blur-xl px-3 py-1 text-xs text-slate-700 shadow-lg">
          <button
            type="button"
            onClick={() => void handleAnalyzeClipboardImage()}
            className="inline-flex items-center gap-1.5 hover:text-slate-900 transition"
          >
            <ImageIcon className="h-3.5 w-3.5 text-indigo-600" />
            <span>
              Analyze Copied Image ({clipboardImg.width}×{clipboardImg.height})
            </span>
          </button>
          <button
            type="button"
            onClick={() => void window.contexta.dismissClipboardImage()}
            className="text-slate-400 hover:text-slate-700 transition"
            aria-label="Dismiss clipboard image chip"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Auto-Detected Content Ask CTA (Zero Quota Used Until Confirmed) */}
      {pendingAutoCapture && !showPermissions && !showAccountPanel && !showQuickInput && (
        <div className="no-drag w-full rounded-2xl border border-slate-200 bg-white/96 backdrop-blur-2xl px-3.5 py-2.5 shadow-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {pendingAutoCapture.previewDataUrl ? (
              <img
                src={pendingAutoCapture.previewDataUrl}
                alt="Detected"
                className="h-10 w-14 rounded-lg border border-slate-200 object-cover shrink-0 bg-slate-100"
              />
            ) : (
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 shrink-0">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
            )}
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-indigo-600">
                <span>
                  {pendingAutoCapture.mode === "url"
                    ? "Detected URL"
                    : pendingAutoCapture.mode === "region"
                      ? `Detected Image (${pendingAutoCapture.width ?? "?"}×${pendingAutoCapture.height ?? "?"})`
                      : "Detected Text"}
                </span>
                <span className="text-slate-400 normal-case tracking-normal">
                  · 0 credits used yet
                </span>
              </div>
              <p className="truncate text-xs text-slate-700 max-w-[270px]">
                {pendingAutoCapture.mode === "url"
                  ? pendingAutoCapture.url
                  : pendingAutoCapture.mode === "text"
                    ? pendingAutoCapture.content
                    : "Click Understand to analyze with AI"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {pendingAutoCapture.mode === "url" && pendingAutoCapture.url && (
              <button
                type="button"
                onClick={() => void window.contexta.openExternal(pendingAutoCapture.url!)}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
                title="Open URL in browser"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => startCaptureAnalysis(pendingAutoCapture)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition shadow-sm"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Understand
            </button>
            <button
              type="button"
              onClick={() => setPendingAutoCapture(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
              title="Dismiss without using quota"
              aria-label="Dismiss detected content"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Auto-Detect Notice Chip */}
      {autoNotice && !capture && !showPermissions && !showAccountPanel && !showQuickInput && (
        <div className="no-drag flex items-center gap-2 rounded-full border border-emerald-200 bg-white/95 backdrop-blur-xl px-3 py-1 text-[11px] text-emerald-700 shadow-lg">
          <span className="truncate max-w-[430px]">{autoNotice}</span>
          {permissions?.platform === "darwin" && !permissions.accessibility && (
            <button
              type="button"
              onClick={() => setShowPermissions(true)}
              className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 hover:bg-amber-200 transition"
            >
              Grant Access
            </button>
          )}
          <button
            type="button"
            onClick={() => setAutoNotice(null)}
            className="text-slate-400 hover:text-slate-700 transition"
            aria-label="Dismiss auto-detect status"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Error Banner */}
      {errorBanner && !capture && !showPermissions && !showAccountPanel && (
        <div className="no-drag rounded-xl border border-rose-200 bg-white/95 px-3 py-1.5 text-[11px] text-rose-700 shadow-lg">
          {errorBanner}
        </div>
      )}

      {/* Account & Plan Panel */}
      {showAccountPanel && !capture && !showPermissions && (
        <div className="no-drag w-full rounded-2xl border border-slate-200 bg-white/96 backdrop-blur-2xl p-4 text-slate-900 shadow-2xl space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-slate-900">
                {user ? profile?.email || user.email || "Signed in" : "Sign in to Contexta"}
              </div>
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                {user ? (
                  <>
                    <Coins className="h-3 w-3 text-amber-500 shrink-0" />
                    <span>
                      {PLAN_LABELS[userPlan]} Plan ·{" "}
                      <strong className="text-slate-900">{totalCredits.toLocaleString()} credits</strong>{" "}
                      ({subCredits.toLocaleString()} plan + {topupCredits.toLocaleString()} add-on)
                    </span>
                  </>
                ) : (
                  "Sign in directly with email/password or Google."
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAccountPanel(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {!user ? (
            <DesktopSignInForm compact onSuccess={() => setShowAccountPanel(false)} />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openWorkspaceBilling}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition shadow-sm"
              >
                <Crown className="h-3.5 w-3.5" />
                {paidPlan ? "Plans & Add Credits" : "Upgrade & Add Credits"}
              </button>
              <button
                type="button"
                onClick={openBillingPlans}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition"
              >
                <CreditCard className="h-3.5 w-3.5" />
                Web Billing
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAccountPanel(false);
                  void window.contexta.openWorkspace("history");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition"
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
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition"
              >
                <Sliders className="h-3.5 w-3.5" />
                Studio
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAccountPanel(false);
                  setShowPermissions(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition"
              >
                <ShieldAlert
                  className={`h-3.5 w-3.5 ${needsAttention ? "text-amber-500" : "text-emerald-600"}`}
                />
                Permissions
              </button>
              <button
                type="button"
                disabled={updater.checking}
                onClick={() => void updater.checkForUpdates(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${updater.checking ? "animate-spin" : ""}`} />
                {updater.shellVersion ? `v${updater.shellVersion} · Check Updates` : "Check Updates"}
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
              <button
                type="button"
                onClick={() => void handleQuitApp()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 transition"
              >
                Quit App
              </button>
            </div>
          )}
        </div>
      )}

      {/* Quick-Paste / URL Input */}
      {showQuickInput && !capture && !showPermissions && !showAccountPanel && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuickInput();
          }}
          className="no-drag w-full rounded-2xl border border-slate-200 bg-white/96 backdrop-blur-2xl p-3 shadow-2xl space-y-2"
        >
          {quickInputHint && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-amber-800">
              <span>{quickInputHint}</span>
              <button
                type="button"
                onClick={() => {
                  setShowQuickInput(false);
                  setShowPermissions(true);
                  void window.contexta.openPermissionSettings("accessibility");
                }}
                className="shrink-0 rounded-lg bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 hover:bg-amber-200 transition"
              >
                Enable Access
              </button>
            </div>
          )}
          <div className="flex items-center gap-2">
            <input
              type="text"
              autoFocus
              value={quickInputText}
              onChange={(e) => setQuickInputText(e.target.value)}
              placeholder="Paste a URL (https://...) or any text snippet..."
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white"
            />
            <button
              type="submit"
              disabled={!quickInputText.trim()}
              className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40 transition"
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
        <div
          className="w-full"
          onMouseDownCapture={() => void window.contexta.setPillFocusable?.(true)}
        >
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
            onSendQuestion={(q, actionLabel) => void handleSendQuestion(q, actionLabel)}
            onSignIn={openDesktopSignIn}
            onUpgrade={openWorkspaceBilling}
            onCaptureRegionFallback={() => {
              setCapture(null);
              void handleRegionCrop();
            }}
            onRetryAnalyze={() => void runAnalysis(capture, persona)}
            onClose={() => setCapture(null)}
          />
        </div>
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
    const initialTab = hash.includes("tab=studio")
      ? "studio"
      : hash.includes("tab=billing")
        ? "billing"
        : "history";
    return <WorkspaceWindow initialTab={initialTab} />;
  }

  return <FloatingAssistant />;
}
