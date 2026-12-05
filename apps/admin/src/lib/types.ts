export type AdminTab = "overview" | "users" | "desktop" | "stripe" | "ai";
export type AdminPlanId = "free" | "plus" | "pro" | "max";

export interface AdminUserRecord {
  uid: string;
  email: string;
  plan: AdminPlanId;
  subscriptionCreditsRemaining: number;
  topupCreditsRemaining: number;
  totalCreditsRemaining: number;
  subscriptionStatus: string | null;
  freeCapturesUsedToday: number;
  lastResetDate: string;
  stripeCustomerId: string | null;
  activePersona: string;
  autoSuggest: boolean;
  desktopConnected: boolean;
  desktopOnline: boolean;
  desktopLastSeenAt: string | null;
  captureCount: number;
  disabled: boolean;
  isAdminClaim: boolean;
  createdAt: string | null;
  lastSignInAt: string | null;
}

export interface AdminCaptureRecord {
  id: string;
  uid: string;
  userEmail: string;
  mode: string;
  persona: string;
  sourcePreview: string;
  pinned: boolean;
  messageCount: number;
  createdAt: string | null;
}

export interface DesktopReleaseConfig {
  minShellVersion: string;
  latestShellVersion: string;
  releaseNotes: string;
  downloadUrl: string;
  apiDownloadUrl: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
  source?: "firestore" | "default";
}

export interface ServiceProbeResult {
  name: string;
  target: string;
  ok: boolean;
  status: number | string;
  latencyMs: number;
  detail: string;
}

export interface AdminOverviewResponse {
  adminEmail: string;
  webBaseUrl: string;
  stats: {
    totalUsers: number;
    proUsers: number;
    freeUsers: number;
    onlineDesktops: number;
    totalDesktopLinked: number;
    capturesToday: number;
    recentCapturesSampled: number;
  };
  envStatus: {
    firebaseAdmin: boolean;
    stripeSecret: boolean;
    stripeProPrice: boolean;
    geminiKey: boolean;
    githubToken: boolean;
  };
  desktopConfig: DesktopReleaseConfig;
  modeBreakdown: Record<string, number>;
  personaBreakdown: Record<string, number>;
  users: AdminUserRecord[];
  recentCaptures: AdminCaptureRecord[];
}

export interface StripeOverviewResponse {
  configured: boolean;
  mode: "live" | "test" | "unconfigured";
  summary: {
    paidSessionsCount: number;
    grossPaidCents: number;
    currency: string;
    activeSubscriptionsCount: number;
    customersCount: number;
  };
  sessions: Array<{
    id: string;
    uid: string | null;
    customerEmail: string | null;
    customerId: string | null;
    amountTotal: number | null;
    currency: string | null;
    paymentStatus: string;
    status: string | null;
    mode: string;
    createdAt: string;
  }>;
  subscriptions: Array<{
    id: string;
    customerId: string | null;
    customerEmail: string | null;
    status: string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  }>;
  webhookEvents: Array<{
    id: string;
    type: string;
    processedAt: string | null;
  }>;
}

