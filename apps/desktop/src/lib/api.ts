import { getFreshIdToken } from "./firebase";
import type {
  AnalyzeResult,
  CapturePayload,
  PackId,
  PaidPlanId,
  PersonaId,
  UserPlan,
} from "../types";

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:3000"
).replace(/\/$/, "");

export class AuthRequiredError extends Error {
  constructor(message = "Please sign in to analyze captures.") {
    super(message);
    this.name = "AuthRequiredError";
  }
}

export class QuotaExceededError extends Error {
  requiredCredits?: number;
  remainingCredits?: number;
  constructor(
    message = "You have run out of credits. Upgrade your plan or add a credit pack.",
    requiredCredits?: number,
    remainingCredits?: number
  ) {
    super(message);
    this.name = "QuotaExceededError";
    this.requiredCredits = requiredCredits;
    this.remainingCredits = remainingCredits;
  }
}

export class UrlRequiresCaptureError extends Error {
  constructor(
    message = "This URL cannot be read publicly (login wall, localhost, or video). Capture a screenshot instead."
  ) {
    super(message);
    this.name = "UrlRequiresCaptureError";
  }
}

export class PayloadTooLargeError extends Error {
  constructor(
    message = "Screenshot payload exceeds the server limit. Try cropping a smaller region."
  ) {
    super(message);
    this.name = "PayloadTooLargeError";
  }
}

async function getBearerHeader(): Promise<Record<string, string>> {
  try {
    const token = await getFreshIdToken();
    return {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
  } catch (err) {
    if (err instanceof Error && err.message === "AUTH_REQUIRED") {
      throw new AuthRequiredError();
    }
    throw err;
  }
}

export async function analyzeCaptureRequest(
  payload: CapturePayload,
  persona: PersonaId
): Promise<AnalyzeResult> {
  const headers = await getBearerHeader();

  const res = await fetch(`${API_BASE_URL}/api/analyze`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      mode: payload.mode,
      content: payload.content,
      url: payload.url,
      imageBase64: payload.imageBase64,
      persona,
    }),
  });

  if (res.status === 401) {
    throw new AuthRequiredError("Session expired. Please sign in again.");
  }
  if (res.status === 402) {
    const errBody = (await res.json().catch(() => ({}))) as {
      requiredCredits?: number;
      remainingCredits?: number;
    };
    const reqCr = errBody.requiredCredits;
    const remCr = errBody.remainingCredits;
    const msg =
      typeof reqCr === "number" && typeof remCr === "number"
        ? `Insufficient credits: needs ${reqCr} cr, you have ${remCr} cr remaining.`
        : undefined;
    throw new QuotaExceededError(msg, reqCr, remCr);
  }
  if (res.status === 413) {
    throw new PayloadTooLargeError();
  }
  if (res.status === 422) {
    throw new UrlRequiresCaptureError();
  }

  const data = (await res.json().catch(() => ({}))) as Partial<AnalyzeResult> & {
    error?: string;
    message?: string;
  };

  if (!res.ok) {
    throw new Error(data.message || data.error || `Analyze request failed (${res.status})`);
  }

  return {
    captureId: data.captureId ?? "",
    expandedContext: data.expandedContext ?? "",
    suggestedQuestions: Array.isArray(data.suggestedQuestions) ? data.suggestedQuestions : [],
    suggestedActions: Array.isArray(data.suggestedActions) ? data.suggestedActions : [],
    remainingQuota: typeof data.remainingQuota === "number" ? data.remainingQuota : null,
    creditsUsed: typeof data.creditsUsed === "number" ? data.creditsUsed : undefined,
    subscriptionCreditsRemaining:
      typeof data.subscriptionCreditsRemaining === "number"
        ? data.subscriptionCreditsRemaining
        : undefined,
    topupCreditsRemaining:
      typeof data.topupCreditsRemaining === "number" ? data.topupCreditsRemaining : undefined,
    totalCreditsRemaining:
      typeof data.totalCreditsRemaining === "number" ? data.totalCreditsRemaining : undefined,
    plan: data.plan,
  };
}

export async function sendFollowUpRequest(
  captureId: string,
  question: string,
  actionLabel?: string
): Promise<string> {
  const headers = await getBearerHeader();

  const res = await fetch(`${API_BASE_URL}/api/chat`, {
    method: "POST",
    headers,
    body: JSON.stringify({ captureId, question, ...(actionLabel ? { actionLabel } : {}) }),
  });

  if (res.status === 401) {
    throw new AuthRequiredError("Session expired. Please sign in again.");
  }
  if (res.status === 402) {
    const errBody = (await res.json().catch(() => ({}))) as {
      requiredCredits?: number;
      remainingCredits?: number;
    };
    const msg =
      typeof errBody.remainingCredits === "number"
        ? `Insufficient credits (${errBody.remainingCredits} cr left). Add credits or upgrade in Billing.`
        : "Insufficient credits for this AI action. Add credits or upgrade in Billing.";
    throw new QuotaExceededError(msg, errBody.requiredCredits, errBody.remainingCredits);
  }

  const data = (await res.json().catch(() => ({}))) as {
    answer?: string;
    error?: string;
    message?: string;
  };

  if (!res.ok || !data.answer) {
    throw new Error(data.message || data.error || `Chat request failed (${res.status})`);
  }

  return data.answer;
}

export interface CheckoutPayload {
  kind?: "subscription" | "topup";
  planId?: PaidPlanId;
  packId?: PackId;
  returnPath?: string;
}

export async function createCheckoutUrl(payload?: CheckoutPayload): Promise<string> {
  const headers = await getBearerHeader();

  const res = await fetch(`${API_BASE_URL}/api/stripe/checkout`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload ?? { kind: "subscription", planId: "pro" }),
  });

  if (res.status === 401) {
    throw new AuthRequiredError("Please sign in before upgrading.");
  }

  const data = (await res.json().catch(() => ({}))) as {
    checkoutUrl?: string;
    error?: string;
    message?: string;
  };

  if (!res.ok || !data.checkoutUrl) {
    throw new Error(data.message || data.error || "Failed to start Stripe Checkout.");
  }

  return data.checkoutUrl;
}

export async function createBillingPortalUrl(): Promise<string> {
  const headers = await getBearerHeader();
  const res = await fetch(`${API_BASE_URL}/api/stripe/portal`, {
    method: "POST",
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as {
    portalUrl?: string;
    error?: string;
    message?: string;
  };

  if (!res.ok || !data.portalUrl) {
    throw new Error(data.message || data.error || "Failed to open Stripe Customer Portal.");
  }

  return data.portalUrl;
}

export interface DesktopBillingSummary {
  user: {
    uid: string;
    email: string;
    plan: UserPlan;
    subscriptionCreditsRemaining: number;
    topupCreditsRemaining: number;
    totalCreditsRemaining: number;
    creditResetCycle: string;
    subscriptionStatus: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    hasPortalAccess: boolean;
  };
  catalog: {
    plans: Array<{
      id: UserPlan;
      name: string;
      tagline: string;
      priceMonthlyUsd: number;
      monthlyCredits: number;
      modelLabel: string;
      customPrompts: boolean;
      popular?: boolean;
      configured: boolean;
      features: string[];
    }>;
    packs: Array<{
      id: PackId;
      name: string;
      credits: number;
      priceUsd: number;
      badge?: string;
      description: string;
      configured: boolean;
    }>;
    creditCosts: {
      analyze_text: number;
      chat_followup: number;
      analyze_url: number;
      analyze_region: number;
      analyze_screen: number;
    };
  };
  ledger: Array<{
    id: string;
    type: string;
    amount: number;
    bucket: string;
    reason: string;
    planAfter: string;
    subscriptionAfter: number;
    topupAfter: number;
    createdAt: string | null;
  }>;
}

export async function fetchBillingSummary(): Promise<DesktopBillingSummary> {
  const headers = await getBearerHeader();
  const res = await fetch(`${API_BASE_URL}/api/billing/summary`, {
    headers,
    cache: "no-store",
  });

  if (res.status === 401) {
    throw new AuthRequiredError("Please sign in to view billing.");
  }

  const data = (await res.json().catch(() => ({}))) as DesktopBillingSummary & {
    error?: string;
    message?: string;
  };
  if (!res.ok) {
    throw new Error(data.message || data.error || "Failed to load billing summary.");
  }
  return data;
}

export interface DesktopVersionInfo {
  minShellVersion: string;
  latestShellVersion: string;
  releaseNotes?: string;
  downloadUrl: string;
  apiDownloadUrl?: string;
}

export async function fetchDesktopVersionInfo(): Promise<DesktopVersionInfo | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/desktop/version`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as DesktopVersionInfo;
  } catch {
    return null;
  }
}

