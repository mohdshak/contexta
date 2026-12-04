import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  screen,
  shell,
  systemPreferences,
} from "electron";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const PROTOCOL_SCHEME = "contexta";
const GLOBAL_HOTKEY = "CommandOrControl+Shift+Space";
const CLIPBOARD_PROBE_SENTINEL = "__CONTEXTA_CLIPBOARD_PROBE__";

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
let pendingCropSnapshot: CropSnapshotPayload | null = null;
let pendingAuthToken: string | null = null;
let lastClipboardImageSig = "";
let dismissedClipboardSig = "";
let clipboardPollTimer: NodeJS.Timeout | null = null;

function getRendererEntryUrl(hashPath?: string): string | null {
  const startUrl = process.env.ELECTRON_START_URL;
  if (!startUrl) return null;
  return hashPath ? `${startUrl}#${hashPath}` : startUrl;
}

function loadRenderer(win: BrowserWindow, hashPath?: string) {
  const devUrl = getRendererEntryUrl(hashPath);
  if (devUrl) {
    void win.loadURL(devUrl);
    return;
  }
  const indexPath = path.join(__dirname, "../dist/index.html");
  void win.loadFile(indexPath, hashPath ? { hash: hashPath } : undefined);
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
    accessibility = systemPreferences.isTrustedAccessibilityClient(false);
  }

  return {
    platform: process.platform,
    screen: screenStatus,
    accessibility,
  };
}

function createMainWindow(): BrowserWindow {
  const primaryWorkArea = screen.getPrimaryDisplay().workArea;
  const initialWidth = 530;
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

  win.on("closed", () => {
    mainWindow = null;
  });

  return win;
}

function openWorkspaceWindow(tab: "history" | "studio" = "history"): BrowserWindow {
  const hashRoute = tab === "studio" ? "/workspace?tab=studio" : "/workspace";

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
    backgroundColor: "#07090f",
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

  loadRenderer(cropWindow, "/crop");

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

async function performSmartCapture(fromPillClick = false): Promise<{
  status: "captured" | "region_started" | "accessibility_required" | "error";
  fallbackClipboardText?: string;
  message?: string;
}> {
  if (fromPillClick && mainWindow && !mainWindow.isDestroyed()) {
    // Yield OS focus back to the previously frontmost app before simulating Cmd/Ctrl+C.
    if (process.platform === "darwin") {
      app.hide();
    } else {
      mainWindow.blur();
    }
    await sleep(160);
  }

  const previousText = clipboard.readText();

  if (process.platform === "darwin" && !systemPreferences.isTrustedAccessibilityClient(false)) {
    mainWindow?.webContents.send("contexta:smart-capture-fallback", {
      reason: "ACCESSIBILITY_REQUIRED",
      fallbackClipboardText: previousText,
    });
    return {
      status: "accessibility_required",
      fallbackClipboardText: previousText,
    };
  }

  clipboard.writeText(CLIPBOARD_PROBE_SENTINEL);

  try {
    await simulateCopyKeystroke();
    await sleep(140);
    const copied = clipboard.readText();
    clipboard.writeText(previousText);

    if (copied && copied !== CLIPBOARD_PROBE_SENTINEL && copied.trim().length > 0) {
      const trimmed = copied.trim();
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
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
      return { status: "captured" };
    }

    // No text was selected -> fall back to interactive region crop.
    await openRegionCropper();
    return { status: "region_started" };
  } catch (err) {
    clipboard.writeText(previousText);
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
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

function checkClipboardImage() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const img = clipboard.readImage();
  if (img.isEmpty()) {
    if (lastClipboardImageSig !== "") {
      lastClipboardImageSig = "";
      dismissedClipboardSig = "";
      mainWindow.webContents.send("contexta:clipboard-image", { available: false });
    }
    return;
  }

  const size = img.getSize();
  const png = img.toPNG();
  const sig = `${size.width}x${size.height}:${png.length}:${png.subarray(0, 24).toString("hex")}`;

  if (sig !== lastClipboardImageSig) {
    lastClipboardImageSig = sig;
    if (sig !== dismissedClipboardSig) {
      mainWindow.webContents.send("contexta:clipboard-image", {
        available: true,
        width: size.width,
        height: size.height,
      });
    }
  }
}

function handleProtocolUrl(rawUrl: string) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== `${PROTOCOL_SCHEME}:`) return;

    if (parsed.hostname === "open") {
      if (workspaceWindow && !workspaceWindow.isDestroyed()) {
        workspaceWindow.show();
        workspaceWindow.focus();
      } else if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
      return;
    }

    const customToken = parsed.searchParams.get("customToken");
    if (!customToken) return;

    pendingAuthToken = customToken;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("contexta:auth-token", customToken);
      mainWindow.show();
      mainWindow.focus();
    }
    if (workspaceWindow && !workspaceWindow.isDestroyed()) {
      workspaceWindow.webContents.send("contexta:auth-token", customToken);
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
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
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

  mainWindow = createMainWindow();

  globalShortcut.register(GLOBAL_HOTKEY, () => {
    void performSmartCapture(false);
  });

  clipboardPollTimer = setInterval(checkClipboardImage, 1500);

  ipcMain.handle("contexta:get-permissions", () => getPermissionStatus());

  ipcMain.handle("contexta:consume-pending-auth-token", () => {
    const token = pendingAuthToken;
    pendingAuthToken = null;
    return token;
  });

  ipcMain.handle("contexta:open-permission-settings", (_event, target: "screen" | "accessibility") => {
    if (process.platform === "darwin") {
      const url =
        target === "accessibility"
          ? "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
          : "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";
      void shell.openExternal(url);
    }
  });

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

    mainWindow.setBounds({ x: nextX, y: nextY, width: clampedW, height: clampedH });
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
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send("contexta:capture-result", {
        mode: "region",
        imageBase64: payload.imageBase64,
        previewDataUrl: payload.dataUrl,
        width: payload.width,
        height: payload.height,
        bytes: payload.bytes,
      });
    }
  });

  ipcMain.handle("contexta:cancel-region-crop", () => {
    if (cropWindow && !cropWindow.isDestroyed()) {
      cropWindow.close();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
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
    clipboard.writeText(text);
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

  ipcMain.handle("contexta:open-workspace", (_event, tab?: "history" | "studio") => {
    openWorkspaceWindow(tab === "studio" ? "studio" : "history");
  });

  ipcMain.handle("contexta:quit-app", () => {
    app.quit();
  });
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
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
  if (!mainWindow) {
    mainWindow = createMainWindow();
  }
});

