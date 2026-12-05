import {
  Menu,
  Tray,
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  net,
  screen,
  shell,
  systemPreferences,
} from "electron";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { createContextaTrayIcon } from "./trayIcon";

const execFileAsync = promisify(execFile);
const nodeRequire = createRequire(__filename);

const NATIVE_SHELL_VERSION = "0.1.6";
const PROTOCOL_SCHEME = "contexta";
const GLOBAL_HOTKEY = "CommandOrControl+Shift+Space";
const CLIPBOARD_PROBE_SENTINEL = "__CONTEXTA_CLIPBOARD_PROBE__";
const REMOTE_UI_URL =
  process.env.CONTEXTA_UI_URL || "https://contexta-jet.vercel.app/desktop/index.html";

type PermissionStatus = {
  platform: NodeJS.Platform;
  screen: "granted" | "denied" | "restricted" | "not-determined" | "unknown";
  accessibility: boolean;
};

type CropSnapshotPayload = {
  dataUrl: string;
  displayWidth: number;
  displayHeight: number;
};

type RegionSubmitPayload = {
  imageBase64: string;
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
};

let mainWindow: BrowserWindow | null = null;
let workspaceWindow: BrowserWindow | null = null;
let cropWindow: BrowserWindow | null = null;
let checkoutWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let uiSource: "remote" | "local" = "local";

let pendingCropSnapshot: CropSnapshotPayload | null = null;
let pendingAuthToken: string | null = null;
let lastClipboardImageSig = "";
let dismissedClipboardSig = "";
let lastClipboardText = "";
let suppressClipboardUntil = 0;
let autoDetectEnabled = true;
let watcherActive = false;
let clipboardPollTimer: NodeJS.Timeout | null = null;
let updateInProgress = false;
let lastOtaEtag: string | null = null;
let lastOtaCheckAt = 0;

interface ContextaNativeAddon {
  isAxTrusted: () => boolean;
  probeSelection: () => string | null;
  simulateCopy: () => boolean;
  simulatePaste: () => boolean;
  activateLastApp: () => boolean;
  startWatch: (ignorePid: number, onEvent: (jsonStr: string) => void) => boolean;
  stopWatch: () => void;
}

let cachedNativeAddon: ContextaNativeAddon | null | undefined;

function getNativeAddon(): ContextaNativeAddon | null {
  if (process.platform !== "darwin") return null;
  if (cachedNativeAddon !== undefined) return cachedNativeAddon;

  const candidates = [
    path.join(__dirname, "../resources/contexta_native.node"),
    path.join(process.resourcesPath, "resources", "contexta_native.node"),
  ];

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      cachedNativeAddon = nodeRequire(candidate) as ContextaNativeAddon;
      return cachedNativeAddon;
    } catch {
      // Try next candidate path.
    }
  }

  cachedNativeAddon = null;
  return null;
}

function isMacAccessibilityTrusted(): boolean {
  if (process.platform !== "darwin") return true;
  const addon = getNativeAddon();
  if (addon) {
    try {
      return addon.isAxTrusted();
    } catch {
      // Fallback to Electron API below.
    }
  }
  return systemPreferences.isTrustedAccessibilityClient(false);
}

function getPrefsPath(): string {
  return path.join(app.getPath("userData"), "contexta-prefs.json");
}

function loadAutoDetectPref(): boolean {
  try {
    const raw = fs.readFileSync(getPrefsPath(), "utf8");
    const parsed = JSON.parse(raw) as { autoDetectEnabled?: unknown };
    if (typeof parsed.autoDetectEnabled === "boolean") {
      return parsed.autoDetectEnabled;
    }
  } catch {
    // Default to true on first launch.
  }
  return true;
}

function saveAutoDetectPref(enabled: boolean) {
  try {
    fs.writeFileSync(
      getPrefsPath(),
      JSON.stringify({ autoDetectEnabled: enabled }, null, 2),
      "utf8"
    );
  } catch {
    // Ignore non-fatal preference write failure.
  }
}

type AppUpdateProgressEvent = {
  stage: "downloading" | "mounting" | "installing" | "error";
  percent?: number;
  message: string;
};

function broadcastUpdateProgress(payload: AppUpdateProgressEvent) {
  mainWindow?.webContents.send("contexta:update-progress", payload);
  workspaceWindow?.webContents.send("contexta:update-progress", payload);
}

async function downloadAndInstallAppUpdate(
  rawUrl: string
): Promise<
  | { ok: true; mode: "self_updating" | "opened_installer" }
  | { ok: false; error: string }
> {
  if (updateInProgress) {
    return { ok: false, error: "An update is already in progress." };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: "Invalid update download URL." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Unsupported update download URL protocol." };
  }

  updateInProgress = true;
  try {
    broadcastUpdateProgress({
      stage: "downloading",
      percent: 0,
      message: "Downloading Contexta update...",
    });

    const response = await net.fetch(parsed.toString());
    if (!response.ok || !response.body) {
      throw new Error(`Update download failed (HTTP ${response.status}).`);
    }

    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("text/html")) {
      throw new Error(
        "Update asset returned an HTML page (repository may be private without a release token)."
      );
    }

    const totalBytes = Number(response.headers.get("content-length") || "0");
    const tmpDmgPath = path.join(os.tmpdir(), `Contexta-update-${Date.now()}.dmg`);
    const fileStream = fs.createWriteStream(tmpDmgPath);
    const reader = response.body.getReader();

    let downloaded = 0;
    let lastEmitAt = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          downloaded += value.byteLength;
          await new Promise<void>((resolve, reject) => {
            fileStream.write(Buffer.from(value), (err) => (err ? reject(err) : resolve()));
          });
          const now = Date.now();
          if (now - lastEmitAt > 180) {
            lastEmitAt = now;
            const percent =
              totalBytes > 0 ? Math.min(99, Math.round((downloaded / totalBytes) * 100)) : undefined;
            broadcastUpdateProgress({
              stage: "downloading",
              percent,
              message:
                typeof percent === "number"
                  ? `Downloading update (${percent}%)...`
                  : `Downloading update (${Math.round(downloaded / (1024 * 1024))} MB)...`,
            });
          }
        }
      }
    } finally {
      await new Promise<void>((resolve) => fileStream.end(() => resolve()));
    }

    const installedAppPath = path.resolve(app.getPath("exe"), "../../..");
    const canSelfReplaceMac =
      process.platform === "darwin" &&
      app.isPackaged &&
      installedAppPath.endsWith(".app") &&
      !installedAppPath.startsWith("/Volumes/");

    if (!canSelfReplaceMac) {
      const downloadsDir = app.getPath("downloads");
      const fallbackDest = path.join(downloadsDir, "Contexta-latest.dmg");
      fs.copyFileSync(tmpDmgPath, fallbackDest);
      fs.rmSync(tmpDmgPath, { force: true });
      void shell.openPath(fallbackDest);
      return { ok: true, mode: "opened_installer" };
    }

    try {
      fs.accessSync(path.dirname(installedAppPath), fs.constants.W_OK);
    } catch {
      const fallbackDest = path.join(app.getPath("downloads"), "Contexta-latest.dmg");
      fs.copyFileSync(tmpDmgPath, fallbackDest);
      fs.rmSync(tmpDmgPath, { force: true });
      void shell.openPath(fallbackDest);
      return { ok: true, mode: "opened_installer" };
    }

    broadcastUpdateProgress({
      stage: "mounting",
      percent: 100,
      message: "Verifying installer package...",
    });

    const mountDir = fs.mkdtempSync(path.join(os.tmpdir(), "contexta-mnt-"));
    await execFileAsync("hdiutil", [
      "attach",
      tmpDmgPath,
      "-nobrowse",
      "-readonly",
      "-mountpoint",
      mountDir,
    ]);

    const mountedAppPath = path.join(mountDir, "Contexta.app");
    if (!fs.existsSync(mountedAppPath)) {
      await execFileAsync("hdiutil", ["detach", mountDir, "-force"]).catch(() => {});
      throw new Error("Contexta.app was not found inside the downloaded disk image.");
    }

    broadcastUpdateProgress({
      stage: "installing",
      percent: 100,
      message: "Installing update and restarting Contexta...",
    });

    const scriptPath = path.join(os.tmpdir(), `contexta-update-${Date.now()}.sh`);
    const scriptBody = [
      "#!/bin/sh",
      'PID="$1"',
      'SRC_APP="$2"',
      'DST_APP="$3"',
      'MNT_DIR="$4"',
      'DMG_FILE="$5"',
      'SELF_SCRIPT="$6"',
      'BAK_APP="${DST_APP}.backup"',
      'while kill -0 "$PID" 2>/dev/null; do sleep 0.2; done',
      'rm -rf "$BAK_APP"',
      'if [ -d "$DST_APP" ]; then mv "$DST_APP" "$BAK_APP"; fi',
      'if ditto "$SRC_APP" "$DST_APP"; then',
      '  rm -rf "$BAK_APP"',
      '  xattr -cr "$DST_APP" 2>/dev/null || true',
      '  hdiutil detach "$MNT_DIR" -force 2>/dev/null || true',
      '  rmdir "$MNT_DIR" 2>/dev/null || true',
      '  rm -f "$DMG_FILE" "$SELF_SCRIPT"',
      '  open -n "$DST_APP"',
      "else",
      '  if [ -d "$BAK_APP" ]; then mv "$BAK_APP" "$DST_APP"; fi',
      '  hdiutil detach "$MNT_DIR" -force 2>/dev/null || true',
      '  open "$DMG_FILE" 2>/dev/null || true',
      '  rm -f "$SELF_SCRIPT"',
      "fi",
      "",
    ].join("\n");

    fs.writeFileSync(scriptPath, scriptBody, { mode: 0o700 });

    const updater = spawn(
      "/bin/sh",
      [scriptPath, String(process.pid), mountedAppPath, installedAppPath, mountDir, tmpDmgPath, scriptPath],
      {
        detached: true,
        stdio: "ignore",
      }
    );
    updater.unref();

    setTimeout(() => {
      app.quit();
    }, 250);

    return { ok: true, mode: "self_updating" };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to install update.";
    broadcastUpdateProgress({
      stage: "error",
      message,
    });
    return { ok: false, error: message };
  } finally {
    updateInProgress = false;
  }
}

function getRendererEntryUrl(hashPath?: string): string | null {
  const startUrl = process.env.ELECTRON_START_URL;
  if (!startUrl) return null;
  return hashPath ? `${startUrl}#${hashPath}` : startUrl;
}

function loadLocalRenderer(win: BrowserWindow, hashPath?: string) {
  uiSource = "local";
  const indexPath = path.join(__dirname, "../dist/index.html");
  void win.loadFile(indexPath, hashPath ? { hash: hashPath } : undefined);
}

function buildRemoteOtaUrl(hashPath?: string): string {
  const sep = REMOTE_UI_URL.includes("?") ? "&" : "?";
  const cacheBusted = `${REMOTE_UI_URL}${sep}v=${Date.now()}`;
  return hashPath ? `${cacheBusted}#${hashPath}` : cacheBusted;
}

async function fetchRemoteOtaSignature(): Promise<string | null> {
  try {
    const sep = REMOTE_UI_URL.includes("?") ? "&" : "?";
    const res = await net.fetch(`${REMOTE_UI_URL}${sep}t=${Date.now()}`, {
      method: "HEAD",
      cache: "no-store",
    });
    if (!res.ok) return null;
    const etag = res.headers.get("etag") || res.headers.get("last-modified");
    return etag || null;
  } catch {
    return null;
  }
}

function loadRenderer(win: BrowserWindow, hashPath?: string, preferLocal = false) {
  const devUrl = getRendererEntryUrl(hashPath);
  if (devUrl) {
    uiSource = "local";
    void win.loadURL(devUrl);
    return;
  }

  if (preferLocal) {
    loadLocalRenderer(win, hashPath);
    return;
  }

  // Option B: Load latest Desktop UI from Vercel with cache bust + automatic fallback to local dist/.
  let fellBack = false;
  const onFailLoad = (_event: Electron.Event, errorCode: number) => {
    if (fellBack || errorCode === -3 || win.isDestroyed()) return;
    fellBack = true;
    win.webContents.removeListener("did-finish-load", onFinishLoad);
    loadLocalRenderer(win, hashPath);
  };
  const onFinishLoad = () => {
    win.webContents.removeListener("did-fail-load", onFailLoad);
  };
  win.webContents.once("did-fail-load", onFailLoad);
  win.webContents.once("did-finish-load", onFinishLoad);

  uiSource = "remote";
  const remoteTarget = buildRemoteOtaUrl(hashPath);
  void win.webContents.session
    .clearCache()
    .catch(() => {})
    .finally(() => {
      if (win.isDestroyed()) return;
      void win.loadURL(remoteTarget, {
        extraHeaders: "pragma: no-cache\nCache-Control: no-cache",
      });
    });

  void fetchRemoteOtaSignature().then((sig) => {
    if (sig) lastOtaEtag = sig;
  });
}

async function reloadUiFromRemote(onlyMainIfHidden = false) {
  const devUrl = getRendererEntryUrl();
  if (devUrl) {
    mainWindow?.webContents.reloadIgnoringCache();
    workspaceWindow?.webContents.reloadIgnoringCache();
    return;
  }

  const latestSig = await fetchRemoteOtaSignature();
  if (latestSig) {
    lastOtaEtag = latestSig;
  }

  if (mainWindow && !mainWindow.isDestroyed() && (!onlyMainIfHidden || !mainWindow.isVisible())) {
    loadRenderer(mainWindow);
  }
  if (!onlyMainIfHidden && workspaceWindow && !workspaceWindow.isDestroyed()) {
    loadRenderer(workspaceWindow, "/workspace");
  }
}

async function checkAndRefreshStaleOtaOnHide() {
  const now = Date.now();
  if (now - lastOtaCheckAt < 60_000) return;
  lastOtaCheckAt = now;

  const latestSig = await fetchRemoteOtaSignature();
  if (!latestSig) return;
  if (!lastOtaEtag) {
    lastOtaEtag = latestSig;
    return;
  }
  if (latestSig !== lastOtaEtag) {
    lastOtaEtag = latestSig;
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      loadRenderer(mainWindow);
    }
  }
}

function getPermissionStatus(): PermissionStatus {
  let screenStatus: PermissionStatus["screen"] = "granted";
  let accessibility = true;

  if (process.platform === "darwin") {
    const rawScreen = systemPreferences.getMediaAccessStatus("screen");
    if (
      rawScreen === "granted" ||
      rawScreen === "denied" ||
      rawScreen === "restricted" ||
      rawScreen === "not-determined"
    ) {
      screenStatus = rawScreen;
    } else {
      screenStatus = "unknown";
    }
    accessibility = isMacAccessibilityTrusted();
  }

  return {
    platform: process.platform,
    screen: screenStatus,
    accessibility,
  };
}

function createMainWindow(): BrowserWindow {
  const primaryWorkArea = screen.getPrimaryDisplay().workArea;
  const initialWidth = 540;
  const initialHeight = 76;
  const x = Math.round(primaryWorkArea.x + (primaryWorkArea.width - initialWidth) / 2);
  const y = Math.round(primaryWorkArea.y + 28);

  const win = new BrowserWindow({
    width: initialWidth,
    height: initialHeight,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    focusable: process.platform !== "darwin",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.platform === "darwin") {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setAlwaysOnTop(true, "screen-saver");
  }

  loadRenderer(win);

  win.on("hide", () => {
    void checkAndRefreshStaleOtaOnHide();
  });

  win.on("closed", () => {
    mainWindow = null;
  });

  return win;
}

function openWorkspaceWindow(tab: "history" | "studio" | "billing" = "history"): BrowserWindow {
  const hashRoute =
    tab === "studio"
      ? "/workspace?tab=studio"
      : tab === "billing"
        ? "/workspace?tab=billing"
        : "/workspace";

  if (workspaceWindow && !workspaceWindow.isDestroyed()) {
    if (workspaceWindow.isMinimized()) workspaceWindow.restore();
    workspaceWindow.show();
    workspaceWindow.focus();
    workspaceWindow.webContents.send("contexta:workspace-tab", tab);
    return workspaceWindow;
  }

  const win = new BrowserWindow({
    width: 1080,
    height: 740,
    minWidth: 840,
    minHeight: 560,
    backgroundColor: "#f8fafc",
    title: "Contexta Workspace",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    ...(process.platform === "darwin" ? { trafficLightPosition: { x: 16, y: 18 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  loadRenderer(win, hashRoute);

  win.on("closed", () => {
    workspaceWindow = null;
  });

  workspaceWindow = win;
  return win;
}

function showFloatingPill(focus = false) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (focus) {
    mainWindow.setFocusable(true);
    mainWindow.show();
    mainWindow.focus();
  } else {
    mainWindow.showInactive();
  }
}

function toggleFloatingPill() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
    return;
  }
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
}

function setupTray() {
  if (tray) return;
  tray = new Tray(createContextaTrayIcon());
  tray.setToolTip("Contexta — Desktop AI Assistant");

  const contextMenu = Menu.buildFromTemplate([
    {
      label: "Show / Hide Floating Pill",
      click: () => toggleFloatingPill(),
    },
    {
      label: "Open Workspace (History & Studio)",
      click: () => openWorkspaceWindow("history"),
    },
    {
      label: "Reload Latest UI",
      click: () => void reloadUiFromRemote(false),
    },
    { type: "separator" },
    {
      label: "Quit Contexta",
      accelerator: "CommandOrControl+Q",
      click: () => app.quit(),
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on("double-click", () => showFloatingPill());
}

function openStripeCheckoutModal(
  checkoutUrl: string
): Promise<{ status: "success" | "cancelled" | "closed" }> {
  return new Promise((resolve) => {
    let parsed: URL;
    try {
      parsed = new URL(checkoutUrl);
    } catch {
      resolve({ status: "closed" });
      return;
    }

    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      resolve({ status: "closed" });
      return;
    }

    if (checkoutWindow && !checkoutWindow.isDestroyed()) {
      checkoutWindow.close();
    }

    const parentWin =
      workspaceWindow && !workspaceWindow.isDestroyed() ? workspaceWindow : undefined;

    const win = new BrowserWindow({
      width: 520,
      height: 760,
      parent: parentWin,
      modal: Boolean(parentWin),
      backgroundColor: "#07090f",
      title: "Upgrade to Contexta Pro",
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    checkoutWindow = win;
    let settled = false;

    const finish = (status: "success" | "cancelled" | "closed") => {
      if (settled) return;
      settled = true;
      if (status === "success" || status === "cancelled") {
        mainWindow?.webContents.send("contexta:checkout-status", status);
        workspaceWindow?.webContents.send("contexta:checkout-status", status);
      }
      if (!win.isDestroyed()) {
        win.close();
      }
      resolve({ status });
    };

    const inspectNav = (urlStr: string) => {
      try {
        const u = new URL(urlStr);
        const statusParam = u.searchParams.get("upgrade") || u.searchParams.get("checkout");
        if (statusParam === "success") {
          finish("success");
          return true;
        }
        if (statusParam === "cancelled") {
          finish("cancelled");
          return true;
        }
      } catch {
        // Ignore malformed redirect URLs.
      }
      return false;
    };

    win.webContents.on("will-redirect", (event, urlStr) => {
      if (inspectNav(urlStr)) {
        event.preventDefault();
      }
    });

    win.webContents.on("did-navigate", (_event, urlStr) => {
      inspectNav(urlStr);
    });

    win.on("closed", () => {
      checkoutWindow = null;
      if (!settled) {
        settled = true;
        resolve({ status: "closed" });
      }
    });

    void win.loadURL(parsed.toString());
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function captureActiveDisplayDataUrl(): Promise<CropSnapshotPayload> {
  const refBounds = mainWindow?.getBounds();
  const targetDisplay = refBounds
    ? screen.getDisplayMatching(refBounds)
    : screen.getPrimaryDisplay();

  const scaleFactor = targetDisplay.scaleFactor || 1;
  const thumbWidth = Math.round(targetDisplay.size.width * scaleFactor);
  const thumbHeight = Math.round(targetDisplay.size.height * scaleFactor);

  const wasVisible = mainWindow?.isVisible() ?? false;
  if (wasVisible && mainWindow) {
    mainWindow.hide();
    await sleep(90);
  }

  try {
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width: thumbWidth, height: thumbHeight },
    });

    const matched =
      sources.find((s) => s.display_id === String(targetDisplay.id)) ?? sources[0];

    if (!matched) {
      throw new Error("No screen source available. Check Screen Recording permissions.");
    }

    return {
      dataUrl: matched.thumbnail.toDataURL(),
      displayWidth: targetDisplay.size.width,
      displayHeight: targetDisplay.size.height,
    };
  } finally {
    if (wasVisible && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.showInactive();
    }
  }
}

async function openRegionCropper(): Promise<void> {
  const perms = getPermissionStatus();
  if (process.platform === "darwin" && perms.screen !== "granted") {
    showFloatingPill();
    mainWindow?.webContents.send("contexta:capture-error", {
      code: "SCREEN_PERMISSION_REQUIRED",
      message: "Screen Recording permission is required to capture a region.",
    });
    return;
  }

  const snapshot = await captureActiveDisplayDataUrl();
  pendingCropSnapshot = snapshot;

  const refBounds = mainWindow?.getBounds();
  const display = refBounds
    ? screen.getDisplayMatching(refBounds)
    : screen.getPrimaryDisplay();

  if (cropWindow && !cropWindow.isDestroyed()) {
    cropWindow.close();
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
  }

  cropWindow = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    frame: false,
    transparent: false,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    hasShadow: false,
    skipTaskbar: true,
    enableLargerThanScreen: true,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.platform === "darwin") {
    cropWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    cropWindow.setAlwaysOnTop(true, "screen-saver");
  }

  // Keep fullscreen cropper local for instant 0ms launch.
  loadRenderer(cropWindow, "/crop", true);

  cropWindow.webContents.once("did-finish-load", () => {
    if (cropWindow && !cropWindow.isDestroyed() && pendingCropSnapshot) {
      cropWindow.webContents.send("contexta:crop-snapshot", pendingCropSnapshot);
    }
  });

  cropWindow.on("closed", () => {
    cropWindow = null;
    pendingCropSnapshot = null;
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  });
}

async function simulateCopyKeystroke(): Promise<void> {
  if (process.platform === "darwin") {
    const addon = getNativeAddon();
    if (addon?.simulateCopy()) {
      return;
    }
    await execFileAsync("osascript", [
      "-e",
      'tell application "System Events" to keystroke "c" using command down',
    ]);
    return;
  }

  if (process.platform === "win32") {
    await execFileAsync("powershell", [
      "-NoProfile",
      "-Command",
      "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^c')",
    ]);
    return;
  }

  throw new Error("Simulated copy is not supported on this platform.");
}

function getClipboardImageSignature(img: Electron.NativeImage): string {
  if (img.isEmpty()) return "";
  const size = img.getSize();
  const png = img.toPNG();
  return `${size.width}x${size.height}:${png.length}:${png.subarray(0, 24).toString("hex")}`;
}

function syncClipboardBaselines() {
  lastClipboardText = clipboard.readText();
  const img = clipboard.readImage();
  const sig = getClipboardImageSignature(img);
  lastClipboardImageSig = sig;
  dismissedClipboardSig = sig;
}

function emitNativeImageCapture(
  img: Electron.NativeImage,
  channel: "contexta:capture-result" | "contexta:auto-detected" = "contexta:capture-result"
) {
  if (img.isEmpty()) return;
  let working = img;
  const originalSize = working.getSize();
  if (originalSize.width > 1440) {
    working = working.resize({ width: 1440 });
  }
  const finalSize = working.getSize();
  const jpeg = working.toJPEG(84);
  const imageBase64 = jpeg.toString("base64");
  const previewDataUrl = `data:image/jpeg;base64,${imageBase64}`;

  showFloatingPill(false);
  mainWindow?.webContents.send(channel, {
    mode: "region",
    imageBase64,
    previewDataUrl,
    width: finalSize.width,
    height: finalSize.height,
    bytes: jpeg.length,
  });
}

async function captureRegionRect(
  x: number,
  y: number,
  width: number,
  height: number,
  channel: "contexta:capture-result" | "contexta:auto-detected" = "contexta:capture-result"
): Promise<void> {
  const perms = getPermissionStatus();
  if (process.platform === "darwin" && perms.screen !== "granted") {
    showFloatingPill(true);
    mainWindow?.webContents.send("contexta:capture-error", {
      code: "SCREEN_PERMISSION_REQUIRED",
      message: "Screen Recording permission is required to auto-capture clicked images.",
    });
    return;
  }

  const targetDisplay = screen.getDisplayNearestPoint({
    x: Math.round(x),
    y: Math.round(y),
  });
  const scaleFactor = targetDisplay.scaleFactor || 1;
  const thumbWidth = Math.round(targetDisplay.size.width * scaleFactor);
  const thumbHeight = Math.round(targetDisplay.size.height * scaleFactor);

  const bounds = mainWindow?.getBounds();
  const overlapsPill =
    Boolean(bounds) &&
    Boolean(mainWindow?.isVisible()) &&
    bounds!.x < x + width &&
    bounds!.x + bounds!.width > x &&
    bounds!.y < y + height &&
    bounds!.y + bounds!.height > y;

  if (overlapsPill && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
    await sleep(90);
  }

  try {
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width: thumbWidth, height: thumbHeight },
    });
    const matched =
      sources.find((s) => s.display_id === String(targetDisplay.id)) ?? sources[0];
    if (!matched) return;

    const thumbSize = matched.thumbnail.getSize();
    const localX = Math.max(0, Math.round((x - targetDisplay.bounds.x) * scaleFactor));
    const localY = Math.max(0, Math.round((y - targetDisplay.bounds.y) * scaleFactor));
    const cropW = Math.min(thumbSize.width - localX, Math.round(width * scaleFactor));
    const cropH = Math.min(thumbSize.height - localY, Math.round(height * scaleFactor));

    if (cropW < 16 || cropH < 16) return;
    const cropped = matched.thumbnail.crop({
      x: localX,
      y: localY,
      width: cropW,
      height: cropH,
    });
    emitNativeImageCapture(cropped, channel);
  } finally {
    if (overlapsPill && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.showInactive();
    }
  }
}

async function probeSelectionViaHelper(): Promise<
  { kind: "url"; url: string } | { kind: "text"; content: string } | null
> {
  const addon = getNativeAddon();
  if (!addon || !isMacAccessibilityTrusted()) return null;

  try {
    const raw = addon.probeSelection();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      type?: "url" | "text";
      url?: string;
      content?: string;
    };
    if (parsed.type === "url" && parsed.url) {
      return { kind: "url", url: parsed.url };
    }
    if (parsed.type === "text" && parsed.content) {
      return { kind: "text", content: parsed.content };
    }
  } catch {
    // Fall back to Cmd+C probe below.
  }
  return null;
}

function stopAutoWatcher() {
  if (!watcherActive) return;
  watcherActive = false;
  try {
    getNativeAddon()?.stopWatch();
  } catch {
    // Ignore cleanup errors.
  }
}

function startAutoWatcher() {
  stopAutoWatcher();
  const addon = getNativeAddon();
  if (!addon || !isMacAccessibilityTrusted()) return;

  const started = addon.startWatch(process.pid, (rawJson: string) => {
    if (!autoDetectEnabled) return;
    try {
      const msg = JSON.parse(rawJson) as {
        type?: string;
        content?: string;
        url?: string;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
      };

      if (msg.type === "url" && msg.url) {
        showFloatingPill(false);
        mainWindow?.webContents.send("contexta:auto-detected", {
          mode: "url",
          url: msg.url,
        });
      } else if (msg.type === "text" && msg.content) {
        showFloatingPill(false);
        mainWindow?.webContents.send("contexta:auto-detected", {
          mode: "text",
          content: msg.content,
        });
      } else if (
        msg.type === "image" &&
        typeof msg.x === "number" &&
        typeof msg.y === "number" &&
        typeof msg.width === "number" &&
        typeof msg.height === "number"
      ) {
        void captureRegionRect(msg.x, msg.y, msg.width, msg.height, "contexta:auto-detected");
      }
    } catch {
      // Ignore malformed native event JSON.
    }
  });

  watcherActive = Boolean(started);
}

function setAutoDetectMode(enabled: boolean) {
  autoDetectEnabled = enabled;
  saveAutoDetectPref(enabled);
  if (enabled) {
    syncClipboardBaselines();
    startAutoWatcher();
  } else {
    stopAutoWatcher();
  }
  const axTrusted = isMacAccessibilityTrusted();
  mainWindow?.webContents.send("contexta:auto-detect-status", {
    enabled: autoDetectEnabled,
    axTrusted,
  });
  return {
    enabled: autoDetectEnabled,
    axTrusted,
    clipboardFallback: !axTrusted || process.platform !== "darwin",
  };
}

async function performSmartCapture(fromPillClick = false): Promise<{
  status: "captured" | "region_started" | "accessibility_required" | "error";
  fallbackClipboardText?: string;
  message?: string;
}> {
  const probed = await probeSelectionViaHelper();
  if (probed) {
    showFloatingPill(false);
    if (probed.kind === "url") {
      mainWindow?.webContents.send("contexta:capture-result", {
        mode: "url",
        url: probed.url,
      });
    } else {
      mainWindow?.webContents.send("contexta:capture-result", {
        mode: "text",
        content: probed.content,
      });
    }
    return { status: "captured" };
  }

  if (fromPillClick && mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) {
    if (process.platform === "darwin") {
      mainWindow.setFocusable(false);
      app.hide();
    } else {
      mainWindow.blur();
    }
    await sleep(160);
  }

  const previousText = clipboard.readText();
  const previousImgSig = getClipboardImageSignature(clipboard.readImage());

  if (process.platform === "darwin" && !isMacAccessibilityTrusted()) {
    showFloatingPill(true);
    mainWindow?.webContents.send("contexta:smart-capture-fallback", {
      reason: "ACCESSIBILITY_REQUIRED",
      fallbackClipboardText: previousText,
    });
    return {
      status: "accessibility_required",
      fallbackClipboardText: previousText,
    };
  }

  suppressClipboardUntil = Date.now() + 2000;
  clipboard.writeText(CLIPBOARD_PROBE_SENTINEL);

  try {
    await simulateCopyKeystroke();
    await sleep(150);
    const copied = clipboard.readText();
    const copiedImg = clipboard.readImage();
    const copiedImgSig = getClipboardImageSignature(copiedImg);
    clipboard.writeText(previousText);
    lastClipboardText = previousText;

    if (copied && copied !== CLIPBOARD_PROBE_SENTINEL && copied.trim().length > 0) {
      const trimmed = copied.trim();
      showFloatingPill(false);
      if (/^https?:\/\/\S+$/i.test(trimmed)) {
        mainWindow?.webContents.send("contexta:capture-result", {
          mode: "url",
          url: trimmed,
        });
      } else {
        mainWindow?.webContents.send("contexta:capture-result", {
          mode: "text",
          content: trimmed,
        });
      }
      return { status: "captured" };
    }

    if (copiedImgSig && copiedImgSig !== previousImgSig && !copiedImg.isEmpty()) {
      lastClipboardImageSig = copiedImgSig;
      dismissedClipboardSig = copiedImgSig;
      emitNativeImageCapture(copiedImg);
      return { status: "captured" };
    }

    await openRegionCropper();
    return { status: "region_started" };
  } catch (err) {
    clipboard.writeText(previousText);
    lastClipboardText = previousText;
    showFloatingPill(true);
    const message = err instanceof Error ? err.message : "Auto-copy failed.";
    mainWindow?.webContents.send("contexta:smart-capture-fallback", {
      reason: "COPY_FAILED",
      fallbackClipboardText: previousText,
      message,
    });
    return {
      status: "accessibility_required",
      fallbackClipboardText: previousText,
      message,
    };
  }
}

function checkClipboardUpdates() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (Date.now() < suppressClipboardUntil) return;

  const img = clipboard.readImage();
  if (img.isEmpty()) {
    if (lastClipboardImageSig !== "") {
      lastClipboardImageSig = "";
      dismissedClipboardSig = "";
      mainWindow.webContents.send("contexta:clipboard-image", { available: false });
    }
  } else {
    const size = img.getSize();
    const sig = getClipboardImageSignature(img);
    if (sig !== lastClipboardImageSig) {
      lastClipboardImageSig = sig;
      if (sig !== dismissedClipboardSig) {
        if (autoDetectEnabled) {
          dismissedClipboardSig = sig;
          emitNativeImageCapture(img, "contexta:auto-detected");
          return;
        }
        mainWindow.webContents.send("contexta:clipboard-image", {
          available: true,
          width: size.width,
          height: size.height,
        });
      }
    }
  }

  if (!autoDetectEnabled) return;

  const rawText = clipboard.readText();
  if (
    !rawText ||
    rawText === CLIPBOARD_PROBE_SENTINEL ||
    rawText === lastClipboardText
  ) {
    return;
  }

  lastClipboardText = rawText;
  const trimmed = rawText.trim();
  if (trimmed.length < 2 || trimmed.length > 12000) return;

  showFloatingPill(false);
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    mainWindow.webContents.send("contexta:auto-detected", {
      mode: "url",
      url: trimmed,
    });
  } else {
    mainWindow.webContents.send("contexta:auto-detected", {
      mode: "text",
      content: trimmed,
    });
  }
}

async function insertTextIntoActiveApp(
  text: string
): Promise<{ ok: boolean; fallbackCopied?: boolean; error?: string }> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, error: "Nothing to insert." };
  }

  suppressClipboardUntil = Date.now() + 2600;
  lastClipboardText = trimmed;
  clipboard.writeText(trimmed);

  if (process.platform === "darwin") {
    const addon = getNativeAddon();
    if (!addon || !isMacAccessibilityTrusted()) {
      return {
        ok: false,
        fallbackCopied: true,
        error: "Copied to clipboard — enable Accessibility permission to auto-paste into apps.",
      };
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setFocusable(false);
      if (mainWindow.isFocused()) {
        mainWindow.blur();
      }
    }

    addon.activateLastApp();
    await sleep(160);
    const pasted = addon.simulatePaste();
    if (!pasted) {
      return {
        ok: false,
        fallbackCopied: true,
        error: "Copied to clipboard — auto-paste event could not be sent.",
      };
    }
    return { ok: true };
  }

  if (process.platform === "win32") {
    mainWindow?.blur();
    await sleep(150);
    try {
      await execFileAsync("powershell", [
        "-NoProfile",
        "-Command",
        "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^v')",
      ]);
      return { ok: true };
    } catch {
      return { ok: false, fallbackCopied: true, error: "Copied to clipboard." };
    }
  }

  return { ok: false, fallbackCopied: true, error: "Copied to clipboard." };
}

function handleProtocolUrl(rawUrl: string) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== `${PROTOCOL_SCHEME}:`) return;

    if (parsed.hostname === "open" || parsed.hostname === "billing") {
      const checkoutStatus =
        parsed.searchParams.get("checkout") || parsed.searchParams.get("upgrade");
      if (parsed.hostname === "billing" || parsed.searchParams.get("tab") === "billing") {
        const win = openWorkspaceWindow("billing");
        if (checkoutStatus === "success" || checkoutStatus === "cancelled") {
          const sendStatus = () => {
            if (!win.isDestroyed()) {
              win.webContents.send("contexta:checkout-status", checkoutStatus);
            }
            mainWindow?.webContents.send("contexta:checkout-status", checkoutStatus);
          };
          if (win.webContents.isLoading()) {
            win.webContents.once("did-finish-load", sendStatus);
          } else {
            sendStatus();
          }
        }
      } else if (workspaceWindow && !workspaceWindow.isDestroyed()) {
        workspaceWindow.show();
        workspaceWindow.focus();
      } else {
        showFloatingPill();
      }
      return;
    }

    const customToken = parsed.searchParams.get("customToken");
    if (!customToken) return;

    pendingAuthToken = customToken;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("contexta:auth-token", customToken);
    }
    if (workspaceWindow && !workspaceWindow.isDestroyed()) {
      workspaceWindow.webContents.send("contexta:auth-token", customToken);
      workspaceWindow.show();
      workspaceWindow.focus();
    } else {
      showFloatingPill();
    }
  } catch {
    // Ignore malformed protocol URLs.
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const deepLink = argv.find((arg) => arg.startsWith(`${PROTOCOL_SCHEME}://`));
    if (deepLink) handleProtocolUrl(deepLink);
    if (workspaceWindow && !workspaceWindow.isDestroyed()) {
      workspaceWindow.show();
      workspaceWindow.focus();
    } else {
      showFloatingPill();
    }
  });
}

app.on("open-url", (event, url) => {
  event.preventDefault();
  handleProtocolUrl(url);
});

app.whenReady().then(() => {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL_SCHEME, process.execPath, [
      path.resolve(process.argv[1]!),
    ]);
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL_SCHEME);
  }

  autoDetectEnabled = loadAutoDetectPref();
  syncClipboardBaselines();

  mainWindow = createMainWindow();
  setupTray();

  if (autoDetectEnabled) {
    startAutoWatcher();
  }

  mainWindow.webContents.on("did-finish-load", () => {
    const axTrusted = isMacAccessibilityTrusted();
    mainWindow?.webContents.send("contexta:auto-detect-status", {
      enabled: autoDetectEnabled,
      axTrusted,
    });
  });

  globalShortcut.register(GLOBAL_HOTKEY, () => {
    void performSmartCapture(false);
  });

  clipboardPollTimer = setInterval(() => {
    if (
      autoDetectEnabled &&
      !watcherActive &&
      process.platform === "darwin" &&
      isMacAccessibilityTrusted()
    ) {
      startAutoWatcher();
      mainWindow?.webContents.send("contexta:auto-detect-status", {
        enabled: true,
        axTrusted: true,
      });
    }
    checkClipboardUpdates();
  }, 750);

  ipcMain.handle("contexta:get-app-info", () => ({
    shellVersion: NATIVE_SHELL_VERSION,
    uiSource,
  }));

  ipcMain.handle("contexta:get-permissions", () => {
    const perms = getPermissionStatus();
    if (autoDetectEnabled && perms.accessibility && !watcherActive) {
      startAutoWatcher();
    }
    mainWindow?.webContents.send("contexta:auto-detect-status", {
      enabled: autoDetectEnabled,
      axTrusted: perms.accessibility,
    });
    return perms;
  });

  ipcMain.handle("contexta:consume-pending-auth-token", () => {
    const token = pendingAuthToken;
    pendingAuthToken = null;
    return token;
  });

  ipcMain.handle("contexta:open-permission-settings", (_event, target: "screen" | "accessibility") => {
    if (process.platform === "darwin") {
      if (target === "accessibility") {
        // Trigger macOS TCC registration prompt so Contexta appears in the Accessibility list.
        systemPreferences.isTrustedAccessibilityClient(true);
      }
      const url =
        target === "accessibility"
          ? "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
          : "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";
      void shell.openExternal(url);
    }
  });

  ipcMain.handle("contexta:set-pill-focusable", (_event, focusable: boolean) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (process.platform === "darwin") {
      mainWindow.setFocusable(Boolean(focusable));
      if (focusable) {
        mainWindow.show();
        mainWindow.focus();
      }
    }
  });

  ipcMain.handle("contexta:set-auto-detect", (_event, enabled: boolean) => {
    return setAutoDetectMode(Boolean(enabled));
  });

  ipcMain.handle("contexta:get-auto-detect", () => autoDetectEnabled);

  ipcMain.handle("contexta:resize-window", (_event, width: number, height: number) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const bounds = mainWindow.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const workArea = display.workArea;

    const clampedW = Math.min(Math.max(Math.round(width), 280), workArea.width - 24);
    const clampedH = Math.min(Math.max(Math.round(height), 56), workArea.height - 24);

    let nextX = bounds.x;
    let nextY = bounds.y;
    if (nextX + clampedW > workArea.x + workArea.width) {
      nextX = workArea.x + workArea.width - clampedW - 12;
    }
    if (nextY + clampedH > workArea.y + workArea.height) {
      nextY = workArea.y + workArea.height - clampedH - 12;
    }
    nextX = Math.max(workArea.x + 12, nextX);
    nextY = Math.max(workArea.y + 12, nextY);

    if (process.platform === "darwin") {
      mainWindow.setResizable(true);
    }
    mainWindow.setBounds({ x: nextX, y: nextY, width: clampedW, height: clampedH });
    if (process.platform === "darwin") {
      mainWindow.setResizable(false);
    }
  });

  ipcMain.handle("contexta:smart-capture", async (_event, fromPillClick = true) => {
    return performSmartCapture(Boolean(fromPillClick));
  });

  ipcMain.handle("contexta:start-region-capture", async () => {
    await openRegionCropper();
  });

  ipcMain.handle("contexta:get-crop-snapshot", () => pendingCropSnapshot);

  ipcMain.handle("contexta:submit-region-crop", (_event, payload: RegionSubmitPayload) => {
    if (cropWindow && !cropWindow.isDestroyed()) {
      cropWindow.close();
    }
    showFloatingPill();
    mainWindow?.webContents.send("contexta:capture-result", {
      mode: "region",
      imageBase64: payload.imageBase64,
      previewDataUrl: payload.dataUrl,
      width: payload.width,
      height: payload.height,
      bytes: payload.bytes,
    });
  });

  ipcMain.handle("contexta:cancel-region-crop", () => {
    if (cropWindow && !cropWindow.isDestroyed()) {
      cropWindow.close();
    }
    showFloatingPill();
  });

  ipcMain.handle("contexta:capture-full-screen", async () => {
    const perms = getPermissionStatus();
    if (process.platform === "darwin" && perms.screen !== "granted") {
      return { ok: false as const, error: "SCREEN_PERMISSION_REQUIRED" as const };
    }
    try {
      const snapshot = await captureActiveDisplayDataUrl();
      return { ok: true as const, ...snapshot };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Screen capture failed.",
      };
    }
  });

  ipcMain.handle("contexta:read-clipboard-text", () => clipboard.readText());

  ipcMain.handle("contexta:read-clipboard-image", () => {
    const img = clipboard.readImage();
    if (img.isEmpty()) return null;
    const size = img.getSize();
    return {
      dataUrl: img.toDataURL(),
      width: size.width,
      height: size.height,
    };
  });

  ipcMain.handle("contexta:dismiss-clipboard-image", () => {
    dismissedClipboardSig = lastClipboardImageSig;
    mainWindow?.webContents.send("contexta:clipboard-image", { available: false });
  });

  ipcMain.handle("contexta:copy-text", (_event, text: string) => {
    suppressClipboardUntil = Date.now() + 1800;
    lastClipboardText = text;
    clipboard.writeText(text);
  });

  ipcMain.handle("contexta:insert-text", (_event, text: string) => {
    return insertTextIntoActiveApp(text);
  });

  ipcMain.handle("contexta:open-external", (_event, rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // Ignore invalid external URLs.
    }
  });

  ipcMain.handle("contexta:open-stripe-checkout", (_event, checkoutUrl: string) => {
    return openStripeCheckoutModal(checkoutUrl);
  });

  ipcMain.handle("contexta:open-workspace", (_event, tab?: "history" | "studio" | "billing") => {
    const nextTab = tab === "studio" ? "studio" : tab === "billing" ? "billing" : "history";
    openWorkspaceWindow(nextTab);
  });

  ipcMain.handle("contexta:install-app-update", (_event, downloadUrl: string) => {
    return downloadAndInstallAppUpdate(downloadUrl);
  });

  ipcMain.handle("contexta:reload-ui", async () => {
    await reloadUiFromRemote(false);
  });

  ipcMain.handle("contexta:hide-pill", () => {
    mainWindow?.hide();
  });

  ipcMain.handle("contexta:show-pill", () => {
    showFloatingPill();
  });

  ipcMain.handle("contexta:quit-app", () => {
    app.quit();
  });
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  stopAutoWatcher();
  if (clipboardPollTimer) {
    clearInterval(clipboardPollTimer);
    clipboardPollTimer = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (!mainWindow && !workspaceWindow) {
    mainWindow = createMainWindow();
  } else if (workspaceWindow && !workspaceWindow.isDestroyed()) {
    workspaceWindow.show();
  } else {
    showFloatingPill();
  }
});
