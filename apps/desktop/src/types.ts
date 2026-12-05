export type CaptureMode = "text" | "url" | "region" | "screen";

export type PersonaId = "strategist" | "builder" | "eli5" | "custom";

export type UserPlan = "free" | "plus" | "pro" | "max";
export type PaidPlanId = Exclude<UserPlan, "free">;
export type PackId = "pack_100" | "pack_500" | "pack_1500";
export type WorkspaceTabId = "history" | "studio" | "billing";

export interface PermissionStatus {
  platform: string;
  screen: "granted" | "denied" | "restricted" | "not-determined" | "unknown";
  accessibility: boolean;
}

export interface CapturePayload {
  mode: CaptureMode;
  content?: string;
  url?: string;
  imageBase64?: string;
  previewDataUrl?: string;
  width?: number;
  height?: number;
  bytes?: number;
}

export interface SuggestedActionItem {
  id: string;
  label: string;
  prompt: string;
  insertable?: boolean;
}

export interface AnalyzeResult {
  captureId: string;
  expandedContext: string;
  suggestedQuestions: string[];
  suggestedActions?: SuggestedActionItem[];
  remainingQuota: number | null;
  creditsUsed?: number;
  subscriptionCreditsRemaining?: number;
  topupCreditsRemaining?: number;
  totalCreditsRemaining?: number;
  plan?: UserPlan;
}

export interface ChatMessageItem {
  role: "user" | "assistant";
  content: string;
}

export interface UserProfileState {
  email: string;
  plan: UserPlan;
  subscriptionCreditsRemaining: number;
  topupCreditsRemaining: number;
  totalCreditsRemaining: number;
  creditResetCycle?: string;
  subscriptionStatus?: string | null;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  freeCapturesUsedToday: number;
  lastResetDate: string;
}

export interface UserSettingsState {
  activePersona: PersonaId;
  customSystemPrompt: string;
  autoSuggest: boolean;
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

export interface ContextaDesktopAPI {
  getAppInfo: () => Promise<{ shellVersion: string; uiSource: "remote" | "local" }>;
  getPermissions: () => Promise<PermissionStatus>;
  consumePendingAuthToken: () => Promise<string | null>;
  openPermissionSettings: (target: "screen" | "accessibility") => Promise<void>;
  resizeWindow: (width: number, height: number) => Promise<void>;
  setPillFocusable?: (focusable: boolean) => Promise<void>;
  setAutoDetect?: (
    enabled: boolean
  ) => Promise<{ enabled: boolean; axTrusted: boolean; clipboardFallback: boolean }>;
  getAutoDetect?: () => Promise<boolean>;
  smartCapture: (fromPillClick?: boolean) => Promise<{
    status: "captured" | "region_started" | "accessibility_required" | "error";
    fallbackClipboardText?: string;
    message?: string;
  }>;
  startRegionCapture: () => Promise<void>;
  getCropSnapshot: () => Promise<CropSnapshotPayload | null>;
  submitRegionCrop: (payload: {
    imageBase64: string;
    dataUrl: string;
    width: number;
    height: number;
    bytes: number;
  }) => Promise<void>;
  cancelRegionCrop: () => Promise<void>;
  captureFullScreen: () => Promise<
    ({ ok: true } & CropSnapshotPayload) | { ok: false; error: string }
  >;
  readClipboardText: () => Promise<string>;
  readClipboardImage: () => Promise<{ dataUrl: string; width: number; height: number } | null>;
  dismissClipboardImage: () => Promise<void>;
  copyText: (text: string) => Promise<void>;
  insertText?: (
    text: string
  ) => Promise<{ ok: boolean; fallbackCopied?: boolean; error?: string }>;
  openExternal: (url: string) => Promise<void>;
  openStripeCheckout: (
    checkoutUrl: string
  ) => Promise<{ status: "success" | "cancelled" | "closed" }>;
  openWorkspace: (tab?: WorkspaceTabId) => Promise<void>;
  installAppUpdate?: (
    downloadUrl: string
  ) => Promise<
    { ok: true; mode: "self_updating" | "opened_installer" } | { ok: false; error: string }
  >;
  reloadUi?: () => Promise<void>;
  hidePill: () => Promise<void>;
  showPill: () => Promise<void>;
  quitApp: () => Promise<void>;
  onCaptureResult: (cb: (payload: CapturePayload) => void) => () => void;
  onAutoDetected?: (cb: (payload: CapturePayload) => void) => () => void;
  onCaptureError: (cb: (payload: { code: string; message: string }) => void) => () => void;
  onSmartCaptureFallback: (cb: (payload: SmartCaptureFallbackEvent) => void) => () => void;
  onClipboardImage: (cb: (payload: ClipboardImageEvent) => void) => () => void;
  onCropSnapshot: (cb: (payload: CropSnapshotPayload) => void) => () => void;
  onAuthToken: (cb: (customToken: string) => void) => () => void;
  onWorkspaceTab: (cb: (tab: WorkspaceTabId) => void) => () => void;
  onCheckoutStatus: (cb: (status: "success" | "cancelled") => void) => () => void;
  onAutoDetectStatus?: (cb: (payload: { enabled: boolean; axTrusted: boolean }) => void) => () => void;
  onUpdateProgress?: (
    cb: (payload: {
      stage: "downloading" | "mounting" | "installing" | "error";
      percent?: number;
      message: string;
    }) => void
  ) => () => void;
}

declare global {
  interface Window {
    contexta: ContextaDesktopAPI;
  }
}
