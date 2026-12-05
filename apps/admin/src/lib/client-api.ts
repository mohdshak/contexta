import type { User } from "firebase/auth";
import type {
  AdminOverviewResponse,
  AdminPlanId,
  DesktopReleaseConfig,
  ServiceProbeResult,
  StripeOverviewResponse,
} from "./types";

async function adminFetch<T>(
  path: string,
  user: User,
  init?: RequestInit
): Promise<T> {
  const token = await user.getIdToken();
  const res = await fetch(path, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    const err = new Error(errData.message || errData.error || `HTTP ${res.status}`);
    (err as Error & { status?: number; code?: string }).status = res.status;
    (err as Error & { status?: number; code?: string }).code = errData.error;
    throw err;
  }

  return (await res.json()) as T;
}

export function fetchAdminOverview(user: User) {
  return adminFetch<AdminOverviewResponse>("/api/admin/overview", user);
}

export function updateAdminUser(
  user: User,
  uid: string,
  patch: {
    plan?: AdminPlanId;
    addTopupCredits?: number;
    resetQuota?: boolean;
    clearDesktopPresence?: boolean;
    disabled?: boolean;
    setAdminClaim?: boolean;
  }
) {
  return adminFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(uid)}`, user, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function deleteAdminUser(user: User, uid: string) {
  return adminFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(uid)}`, user, {
    method: "DELETE",
  });
}

export function fetchStripeOverview(user: User) {
  return adminFetch<StripeOverviewResponse>("/api/admin/stripe", user);
}

export function reconcileStripeSession(user: User, sessionId: string) {
  return adminFetch<{ ok: boolean; uid: string }>("/api/admin/stripe", user, {
    method: "POST",
    body: JSON.stringify({ sessionId }),
  });
}

export function saveDesktopConfig(user: User, config: DesktopReleaseConfig) {
  return adminFetch<DesktopReleaseConfig & { ok: boolean }>(
    "/api/admin/desktop-config",
    user,
    {
      method: "PUT",
      body: JSON.stringify(config),
    }
  );
}

export function runServiceProbes(user: User) {
  return adminFetch<{ checkedAt: string; probes: ServiceProbeResult[] }>(
    "/api/admin/health/probe",
    user,
    { method: "POST" }
  );
}

