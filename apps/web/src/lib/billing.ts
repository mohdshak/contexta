import type { CaptureMode, UserPlan } from "./types";

export type PaidPlanId = Exclude<UserPlan, "free">;
export type PackId = "pack_100" | "pack_500" | "pack_1500";
export type CreditAction =
  | "analyze_text"
  | "analyze_url"
  | "analyze_region"
  | "analyze_screen"
  | "chat_followup";

export interface PlanDefinition {
  id: UserPlan;
  name: string;
  tagline: string;
  priceMonthlyUsd: number;
  monthlyCredits: number;
  modelLabel: string;
  preferredGeminiModel: string;
  customPrompts: boolean;
  popular?: boolean;
  features: string[];
}

export interface TopupPackDefinition {
  id: PackId;
  name: string;
  credits: number;
  priceUsd: number;
  badge?: string;
  description: string;
}

export const CREDIT_COSTS: Record<CreditAction, number> = {
  analyze_text: 1,
  chat_followup: 1,
  analyze_url: 2,
  analyze_region: 2,
  analyze_screen: 3,
};

export const PLANS: Record<UserPlan, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "Try desktop AI captures & quick Q&A every month.",
    priceMonthlyUsd: 0,
    monthlyCredits: 15,
    modelLabel: "Gemini 3.5 Flash Lite",
    preferredGeminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    customPrompts: false,
    features: [
      "15 monthly starter credits",
      "All 4 capture modes (Text, URL, Region, Screen)",
      "Strategist, Builder/Dev & ELI5 personas",
      "Buy non-expiring top-up credit packs anytime",
    ],
  },
  plus: {
    id: "plus",
    name: "Plus",
    tagline: "For everyday knowledge work, writing & reading.",
    priceMonthlyUsd: 9,
    monthlyCredits: 300,
    modelLabel: "Gemini 3.5 Flash Lite",
    preferredGeminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    customPrompts: true,
    features: [
      "300 credits refreshed every billing cycle",
      "Custom System Prompts in Desktop Studio",
      "Full Context-Aware AI Action pills & Insert into App",
      "Top-up packs roll over alongside monthly allowance",
    ],
  },
  pro: {
    id: "pro",
    name: "Pro",
    tagline: "Faster, sharper reasoning with Gemini 3.5 Flash.",
    priceMonthlyUsd: 19,
    monthlyCredits: 1200,
    modelLabel: "Gemini 3.5 Flash",
    preferredGeminiModel: "gemini-3.5-flash",
    customPrompts: true,
    popular: true,
    features: [
      "1,200 credits refreshed every billing cycle",
      "Upgraded Gemini 3.5 Flash reasoning & vision quality",
      "Custom System Prompts & full capture archive",
      "Priority fallback routing across Flash tiers",
    ],
  },
  max: {
    id: "max",
    name: "Max",
    tagline: "High-volume power users & flagship Gemini 3.8 Flash.",
    priceMonthlyUsd: 39,
    monthlyCredits: 3500,
    modelLabel: "Gemini 3.8 Flash",
    preferredGeminiModel: "gemini-3.8-flash",
    customPrompts: true,
    features: [
      "3,500 credits refreshed every billing cycle",
      "Flagship Gemini 3.8 Flash model priority",
      "Custom System Prompts & Studio workflows",
      "Built for heavy multimodal screen & doc workloads",
    ],
  },
};

export const TOPUP_PACKS: Record<PackId, TopupPackDefinition> = {
  pack_100: {
    id: "pack_100",
    name: "100 Credits",
    credits: 100,
    priceUsd: 5,
    description: "Quick boost for extra captures and follow-up actions. Never expires.",
  },
  pack_500: {
    id: "pack_500",
    name: "500 Credits",
    credits: 500,
    priceUsd: 19,
    badge: "Best Value",
    description: "24% savings per credit. Stacks on top of any plan and never expires.",
  },
  pack_1500: {
    id: "pack_1500",
    name: "1,500 Credits",
    credits: 1500,
    priceUsd: 49,
    badge: "Studio Pack",
    description: "Deep reserve for heavy research, PDFs, and screen workflows. Never expires.",
  },
};

export const PLAN_ORDER: UserPlan[] = ["free", "plus", "pro", "max"];
export const PACK_ORDER: PackId[] = ["pack_100", "pack_500", "pack_1500"];

export function normalizePlanId(raw: unknown): UserPlan {
  if (raw === "plus" || raw === "pro" || raw === "max") {
    return raw;
  }
  return "free";
}

export function isPaidPlan(plan: UserPlan): plan is PaidPlanId {
  return plan === "plus" || plan === "pro" || plan === "max";
}

export function getCreditCostForMode(mode: CaptureMode): number {
  switch (mode) {
    case "url":
      return CREDIT_COSTS.analyze_url;
    case "region":
      return CREDIT_COSTS.analyze_region;
    case "screen":
      return CREDIT_COSTS.analyze_screen;
    case "text":
    default:
      return CREDIT_COSTS.analyze_text;
  }
}

export function getGeminiModelOrderForPlan(plan: UserPlan): string[] {
  const defaultLite = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (plan === "max") {
    return ["gemini-3.8-flash", "gemini-3.5-flash", defaultLite];
  }
  if (plan === "pro") {
    return ["gemini-3.5-flash", "gemini-3.8-flash", defaultLite];
  }
  return [defaultLite, "gemini-3.5-flash", "gemini-3.8-flash"];
}

export function resolveStripePriceForPlan(planId: PaidPlanId): string | null {
  switch (planId) {
    case "plus":
      return process.env.STRIPE_PLUS_PRICE_ID?.trim() || null;
    case "pro":
      return process.env.STRIPE_PRO_PRICE_ID?.trim() || null;
    case "max":
      return process.env.STRIPE_MAX_PRICE_ID?.trim() || null;
  }
}

export function resolveStripePriceForPack(packId: PackId): string | null {
  switch (packId) {
    case "pack_100":
      return process.env.STRIPE_PACK_100_PRICE_ID?.trim() || null;
    case "pack_500":
      return process.env.STRIPE_PACK_500_PRICE_ID?.trim() || null;
    case "pack_1500":
      return process.env.STRIPE_PACK_1500_PRICE_ID?.trim() || null;
  }
}

export function resolvePlanByStripePriceId(priceId: string | null | undefined): PaidPlanId | null {
  if (!priceId) return null;
  for (const planId of ["plus", "pro", "max"] as const) {
    if (resolveStripePriceForPlan(planId) === priceId) {
      return planId;
    }
  }
  return null;
}

export function resolvePackByStripePriceId(priceId: string | null | undefined): PackId | null {
  if (!priceId) return null;
  for (const packId of PACK_ORDER) {
    if (resolveStripePriceForPack(packId) === priceId) {
      return packId;
    }
  }
  return null;
}

export function getPublicBillingCatalog() {
  return {
    plans: PLAN_ORDER.map((id) => ({
      ...PLANS[id],
      configured: id === "free" ? true : Boolean(resolveStripePriceForPlan(id)),
    })),
    packs: PACK_ORDER.map((id) => ({
      ...TOPUP_PACKS[id],
      configured: Boolean(resolveStripePriceForPack(id)),
    })),
    creditCosts: CREDIT_COSTS,
  };
}

