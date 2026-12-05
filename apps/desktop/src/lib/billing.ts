import type { CaptureMode, UserPlan } from "../types";

export const PLAN_LABELS: Record<UserPlan, string> = {
  free: "Free",
  plus: "Plus",
  pro: "Pro",
  max: "Max",
};

export const PLAN_MONTHLY_ALLOWANCE: Record<UserPlan, number> = {
  free: 15,
  plus: 300,
  pro: 1200,
  max: 3500,
};

export const CREDIT_COST_BY_MODE: Record<CaptureMode, number> = {
  text: 1,
  url: 2,
  region: 2,
  screen: 3,
};

export const CHAT_FOLLOWUP_CREDIT_COST = 1;

export function isPaidPlan(plan: UserPlan): boolean {
  return plan === "plus" || plan === "pro" || plan === "max";
}

export function normalizeDesktopPlan(raw: unknown): UserPlan {
  if (raw === "plus" || raw === "pro" || raw === "max") {
    return raw;
  }
  return "free";
}

