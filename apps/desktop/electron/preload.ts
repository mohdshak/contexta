import { contextBridge, ipcRenderer } from "electron";

export interface PermissionStatus {
  platform: string;
  screen: "granted" | "denied" | "restricted" | "not-determined" | "unknown";
  accessibility: boolean;
}

export interface CaptureResultEvent {
  mode: "text" | "url" | "region" | "screen";
  content?: string;
  url?: string;
  imageBase64?: string;
  previewDataUrl?: string;
  width?: number;
  height?: number;
  bytes?: number;
}

export interface SmartCaptureFallbackEvent {
  reason: "ACCESSIBILITY_REQUIRED" | "COPY_FAILED";
  fallbackClipboardText?: string;
  message?: string;
}

export interface ClipboardImageEvent {
  available: boolean;
  width?: number;
  height?: number;
}

export interface CropSnapshotPayload {
  dataUrl: string;
  displayWidth: number;
  displayHeight: number;
}

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

contextBridge.exposeInMainWorld("contexta", {
  getAppInfo: (): Promise<{ shellVersion: string; uiSource: "remote" | "local" }> =>
    ipcRenderer.invoke("contexta:get-app-info"),

  getPermissions: (): Promise<PermissionStatus> =>
    ipcRenderer.invoke("contexta:get-permissions"),

  consumePendingAuthToken: (): Promise<string | null> =>
    ipcRenderer.invoke("contexta:consume-pending-auth-token"),

  openPermissionSettings: (target: "screen" | "accessibility"): Promise<void> =>
    ipcRenderer.invoke("contexta:open-permission-settings", target),

  resizeWindow: (width: number, height: number): Promise<void> =>
    ipcRenderer.invoke("contexta:resize-window", width, height),

  setPillFocusable: (focusable: boolean): Promise<void> =>
    ipcRenderer.invoke("contexta:set-pill-focusable", focusable),

  setAutoDetect: (
    enabled: boolean
  ): Promise<{ enabled: boolean; axTrusted: boolean; clipboardFallback: boolean }> =>
    ipcRenderer.invoke("contexta:set-auto-detect", enabled),

  getAutoDetect: (): Promise<boolean> =>
    ipcRenderer.invoke("contexta:get-auto-detect"),

  smartCapture: (fromPillClick = true) =>
    ipcRenderer.invoke("contexta:smart-capture", fromPillClick),

  startRegionCapture: (): Promise<void> =>
    ipcRenderer.invoke("contexta:start-region-capture"),

  getCropSnapshot: (): Promise<CropSnapshotPayload | null> =>
    ipcRenderer.invoke("contexta:get-crop-snapshot"),

  submitRegionCrop: (payload: {
    imageBase64: string;
    dataUrl: string;
    width: number;
    height: number;
    bytes: number;
  }): Promise<void> => ipcRenderer.invoke("contexta:submit-region-crop", payload),

  cancelRegionCrop: (): Promise<void> =>
    ipcRenderer.invoke("contexta:cancel-region-crop"),

  captureFullScreen: (): Promise<
    ({ ok: true } & CropSnapshotPayload) | { ok: false; error: string }
  > => ipcRenderer.invoke("contexta:capture-full-screen"),

  readClipboardText: (): Promise<string> =>
    ipcRenderer.invoke("contexta:read-clipboard-text"),

  readClipboardImage: (): Promise<{ dataUrl: string; width: number; height: number } | null> =>
    ipcRenderer.invoke("contexta:read-clipboard-image"),

  dismissClipboardImage: (): Promise<void> =>
    ipcRenderer.invoke("contexta:dismiss-clipboard-image"),

  copyText: (text: string): Promise<void> =>
    ipcRenderer.invoke("contexta:copy-text", text),

  insertText: (
    text: string
  ): Promise<{ ok: boolean; fallbackCopied?: boolean; error?: string }> =>
    ipcRenderer.invoke("contexta:insert-text", text),

  openExternal: (url: string): Promise<void> =>
    ipcRenderer.invoke("contexta:open-external", url),

  openStripeCheckout: (
    checkoutUrl: string
  ): Promise<{ status: "success" | "cancelled" | "closed" }> =>
    ipcRenderer.invoke("contexta:open-stripe-checkout", checkoutUrl),

  openWorkspace: (tab?: "history" | "studio" | "billing"): Promise<void> =>
    ipcRenderer.invoke("contexta:open-workspace", tab),

  installAppUpdate: (
    downloadUrl: string
  ): Promise<
    { ok: true; mode: "self_updating" | "opened_installer" } | { ok: false; error: string }
  > => ipcRenderer.invoke("contexta:install-app-update", downloadUrl),

  reloadUi: (): Promise<void> =>
    ipcRenderer.invoke("contexta:reload-ui"),

  hidePill: (): Promise<void> =>
    ipcRenderer.invoke("contexta:hide-pill"),

  showPill: (): Promise<void> =>
    ipcRenderer.invoke("contexta:show-pill"),

  quitApp: (): Promise<void> =>
    ipcRenderer.invoke("contexta:quit-app"),

  onCaptureResult: (cb: (payload: CaptureResultEvent) => void) =>
    subscribe("contexta:capture-result", cb),

  onAutoDetected: (cb: (payload: CaptureResultEvent) => void) =>
    subscribe("contexta:auto-detected", cb),

  onCaptureError: (cb: (payload: { code: string; message: string }) => void) =>
    subscribe("contexta:capture-error", cb),

  onSmartCaptureFallback: (cb: (payload: SmartCaptureFallbackEvent) => void) =>
    subscribe("contexta:smart-capture-fallback", cb),

  onClipboardImage: (cb: (payload: ClipboardImageEvent) => void) =>
    subscribe("contexta:clipboard-image", cb),

  onCropSnapshot: (cb: (payload: CropSnapshotPayload) => void) =>
    subscribe("contexta:crop-snapshot", cb),

  onAuthToken: (cb: (customToken: string) => void) =>
    subscribe("contexta:auth-token", cb),

  onWorkspaceTab: (cb: (tab: "history" | "studio" | "billing") => void) =>
    subscribe("contexta:workspace-tab", cb),

  onCheckoutStatus: (cb: (status: "success" | "cancelled") => void) =>
    subscribe("contexta:checkout-status", cb),

  onAutoDetectStatus: (cb: (payload: { enabled: boolean; axTrusted: boolean }) => void) =>
    subscribe("contexta:auto-detect-status", cb),

  onUpdateProgress: (
    cb: (payload: {
      stage: "downloading" | "mounting" | "installing" | "error";
      percent?: number;
      message: string;
    }) => void
  ) => subscribe("contexta:update-progress", cb),
});

