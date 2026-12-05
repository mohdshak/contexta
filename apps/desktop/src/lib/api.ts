import { getFreshIdToken } from "./firebase";
import type { AnalyzeResult, CapturePayload, PersonaId } from "../types";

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
  constructor(message = "Daily free capture limit reached (5/5).") {
    super(message);
    this.name = "QuotaExceededError";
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
    throw new QuotaExceededError();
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

export async function createCheckoutUrl(): Promise<string> {
  const headers = await getBearerHeader();

  const res = await fetch(`${API_BASE_URL}/api/stripe/checkout`, {
    method: "POST",
    headers,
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

