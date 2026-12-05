import { useCallback, useEffect, useState } from "react";
import { type DesktopVersionInfo, fetchDesktopVersionInfo } from "./api";

export interface UpdateProgressState {
  stage: "downloading" | "mounting" | "installing" | "error";
  percent?: number;
  message: string;
}

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

function getRunningScriptAsset(): string | null {
  if (typeof document === "undefined") return null;
  for (const s of Array.from(document.scripts)) {
    const match = s.src.match(/assets\/(index-[^"']+\.js)/);
    if (match?.[1]) return match[1];
  }
  return null;
}

async function hasNewerRemoteOtaBundle(): Promise<boolean> {
  try {
    const res = await fetch(`https://contexta-jet.vercel.app/desktop/index.html?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!res.ok) return false;
    const html = await res.text();
    const remoteMatch = html.match(/assets\/(index-[^"']+\.js)/);
    const remoteAsset = remoteMatch?.[1];
    if (!remoteAsset) return false;
    const runningAsset = getRunningScriptAsset();
    return Boolean(runningAsset && runningAsset !== remoteAsset);
  } catch {
    return false;
  }
}

export function useDesktopUpdater() {
  const [shellVersion, setShellVersion] = useState<string | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<DesktopVersionInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [progress, setProgress] = useState<UpdateProgressState | null>(null);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const checkForUpdates = useCallback(async (manual = false) => {
    setChecking(true);
    if (manual) setUpdateMessage(null);
    try {
      const [info, remote, otaChanged] = await Promise.all([
        window.contexta.getAppInfo(),
        fetchDesktopVersionInfo(),
        manual ? hasNewerRemoteOtaBundle() : Promise.resolve(false),
      ]);
      setShellVersion(info.shellVersion);

      if (manual && (otaChanged || info.uiSource === "local")) {
        if (typeof window.contexta.reloadUi === "function") {
          setUpdateMessage("Refreshing latest pill UI...");
          await window.contexta.reloadUi();
          return;
        }
        if (window.location.protocol.startsWith("http")) {
          const hash = window.location.hash || "";
          window.location.replace(
            `https://contexta-jet.vercel.app/desktop/index.html?v=${Date.now()}${hash}`
          );
          return;
        }
      }

      if (remote && compareSemver(remote.latestShellVersion, info.shellVersion) > 0) {
        setAvailableUpdate(remote);
        setDismissed(false);
      } else {
        setAvailableUpdate(null);
        if (manual) {
          setUpdateMessage(`Contexta v${info.shellVersion} is up to date.`);
        }
      }
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkForUpdates(false);
    const timer = setInterval(() => {
      void checkForUpdates(false);
    }, 30 * 60 * 1000);

    const unsubProgress = window.contexta.onUpdateProgress?.((evt) => {
      setProgress(evt);
      if (evt.stage === "error") {
        setUpdating(false);
        setUpdateMessage(evt.message);
      }
    });

    return () => {
      clearInterval(timer);
      unsubProgress?.();
    };
  }, [checkForUpdates]);

  const openBrowserDownload = useCallback(async () => {
    if (!availableUpdate) return;
    await window.contexta.openExternal(availableUpdate.downloadUrl);
    setUpdateMessage(
      `Opened v${availableUpdate.latestShellVersion} download in your browser.`
    );
  }, [availableUpdate]);

  const installUpdate = useCallback(async () => {
    if (!availableUpdate || updating) return;
    const targetUrl = availableUpdate.apiDownloadUrl || availableUpdate.downloadUrl;
    setUpdateMessage(null);

    if (typeof window.contexta.installAppUpdate !== "function") {
      await window.contexta.openExternal(targetUrl);
      setUpdateMessage(
        `Installer opened in your browser — install v${availableUpdate.latestShellVersion} once to enable 1-click in-app updates.`
      );
      return;
    }

    setUpdating(true);
    setProgress({
      stage: "downloading",
      percent: 0,
      message: "Starting download...",
    });

    try {
      const res = await window.contexta.installAppUpdate(targetUrl);
      if (!res.ok) {
        setUpdating(false);
        const hint = res.error.includes("404")
          ? `${res.error} (Private GitHub release — add GITHUB_RELEASES_TOKEN on Vercel or use Open in Browser.)`
          : res.error;
        setUpdateMessage(hint);
        return;
      }
      if (res.mode === "opened_installer") {
        setUpdating(false);
        setProgress(null);
        setUpdateMessage(
          `Downloaded Contexta v${availableUpdate.latestShellVersion} — drag it to Applications to finish updating.`
        );
      }
    } catch (err) {
      setUpdating(false);
      setUpdateMessage(err instanceof Error ? err.message : "Update failed.");
    }
  }, [availableUpdate, updating]);

  return {
    shellVersion,
    availableUpdate,
    checking,
    updating,
    progress,
    updateMessage,
    dismissed,
    dismissUpdate: () => setDismissed(true),
    clearMessage: () => setUpdateMessage(null),
    checkForUpdates,
    installUpdate,
    openBrowserDownload,
  };
}

