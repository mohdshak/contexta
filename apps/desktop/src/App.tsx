import { useCallback, useEffect, useState } from "react";
import {
  Crop,
  GripVertical,
  Image as ImageIcon,
  Link2,
  Maximize2,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { AiCard } from "./components/AiCard";
import { CropOverlay } from "./components/CropOverlay";
import { PermissionCard } from "./components/PermissionCard";
import { compressImageDataUrl } from "./lib/image";
import type {
  CapturePayload,
  ClipboardImageEvent,
  PermissionStatus,
  PersonaId,
} from "./types";

function FloatingAssistant() {
  const [permissions, setPermissions] = useState<PermissionStatus | null>(null);
  const [showPermissions, setShowPermissions] = useState(false);
  const [showQuickInput, setShowQuickInput] = useState(false);
  const [quickInputText, setQuickInputText] = useState("");
  const [quickInputHint, setQuickInputHint] = useState<string | null>(null);
  const [clipboardImg, setClipboardImg] = useState<ClipboardImageEvent>({ available: false });
  const [capture, setCapture] = useState<CapturePayload | null>(null);
  const [persona, setPersona] = useState<PersonaId>("strategist");
  const [pinned, setPinned] = useState(false);
  const [busyMode, setBusyMode] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const refreshPermissions = useCallback(async () => {
    const status = await window.contexta.getPermissions();
    setPermissions(status);
    if (status.platform === "darwin" && status.screen !== "granted") {
      setShowPermissions(true);
    }
  }, []);

  useEffect(() => {
    void refreshPermissions();

    const unsubCapture = window.contexta.onCaptureResult((payload) => {
      setErrorBanner(null);
      setShowQuickInput(false);
      setShowPermissions(false);
      setPinned(false);
      setCapture(payload);
    });

    const unsubError = window.contexta.onCaptureError((err) => {
      setErrorBanner(err.message);
      if (err.code === "SCREEN_PERMISSION_REQUIRED") {
        setShowPermissions(true);
      }
    });

    const unsubFallback = window.contexta.onSmartCaptureFallback((fallback) => {
      setShowPermissions(false);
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
  }, [refreshPermissions]);

  // Keep the frameless Electron window sized tightly to the visible UI.
  useEffect(() => {
    let width = 420;
    let height = 74;

    if (capture || showPermissions) {
      width = 450;
      height = 575;
    } else if (showQuickInput) {
      width = 440;
      height = 175;
    } else if (clipboardImg.available || errorBanner) {
      width = 420;
      height = 114;
    }

    void window.contexta.resizeWindow(width, height);
  }, [capture, showPermissions, showQuickInput, clipboardImg.available, errorBanner]);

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
      const snapshot = await window.contexta.captureFullScreen();
      const compressed = await compressImageDataUrl(snapshot.dataUrl, {
        maxWidth: 1440,
        quality: 0.75,
      });
      setShowPermissions(false);
      setShowQuickInput(false);
      setPinned(false);
      setCapture({
        mode: "screen",
        imageBase64: compressed.imageBase64,
        previewDataUrl: compressed.dataUrl,
        width: compressed.width,
        height: compressed.height,
        bytes: compressed.bytes,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Screen capture failed.";
      if (msg === "SCREEN_PERMISSION_REQUIRED") {
        setShowPermissions(true);
        setErrorBanner("Grant Screen Recording permission to capture the screen.");
      } else {
        setErrorBanner(msg);
      }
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
      setShowPermissions(false);
      setShowQuickInput(false);
      setPinned(false);
      setCapture({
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
    setErrorBanner(null);
    setShowQuickInput(false);
    setPinned(false);
    if (/^https?:\/\/\S+$/i.test(trimmed)) {
      setCapture({ mode: "url", url: trimmed });
    } else {
      setCapture({ mode: "text", content: trimmed });
    }
  }

  const needsAttention =
    permissions?.platform === "darwin" &&
    (permissions.screen !== "granted" || !permissions.accessibility);

  return (
    <div className="w-full h-full p-2 flex flex-col items-center gap-2 bg-transparent">
      {/* Always-On-Top Translucent Floating Pill */}
      <div className="drag-region flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/85 backdrop-blur-2xl px-2.5 py-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.55)]">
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
          onClick={() => {
            setCapture(null);
            setShowQuickInput(false);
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
      </div>

      {/* Clipboard Image Bonus Chip */}
      {clipboardImg.available && !capture && !showPermissions && (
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
      {errorBanner && !capture && !showPermissions && (
        <div className="no-drag rounded-xl border border-rose-500/40 bg-slate-950/90 px-3 py-1.5 text-[11px] text-rose-300 shadow-lg">
          {errorBanner}
        </div>
      )}

      {/* Quick-Paste / URL Input */}
      {showQuickInput && !capture && !showPermissions && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuickInput();
          }}
          className="no-drag w-full rounded-2xl border border-white/15 bg-slate-950/90 backdrop-blur-2xl p-3 shadow-2xl space-y-2"
        >
          {quickInputHint && (
            <p className="text-[11px] text-amber-300">{quickInputHint}</p>
          )}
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
          persona={persona}
          pinned={pinned}
          onChangePersona={setPersona}
          onTogglePin={() => setPinned((p) => !p)}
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

  return <FloatingAssistant />;
}
