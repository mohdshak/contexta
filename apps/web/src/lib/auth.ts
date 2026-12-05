import type { NextRequest } from "next/server";
import type { DecodedIdToken } from "firebase-admin/auth";
import { FieldValue, type Firestore, type Transaction } from "firebase-admin/firestore";
import { PLANS, normalizePlanId } from "./billing";
import { getAdminAuth, getAdminDb } from "./firebase-admin";
import type { UserPlan } from "./types";

export const FREE_DAILY_QUOTA = 5;

export function getUtcDateString(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getUtcMonthString(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

export async function verifyBearerToken(req: NextRequest): Promise<DecodedIdToken> {
  const authHeader = req.headers.get("authorization") ?? req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AuthError("Missing or invalid Authorization header", 401);
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    throw new AuthError("Empty Bearer token", 401);
  }

  try {
    return await getAdminAuth().verifyIdToken(token);
  } catch {
    throw new AuthError("Invalid or expired Firebase ID token", 401);
  }
}

export interface UserQuotaState {
  plan: UserPlan;
  subscriptionCreditsRemaining: number;
  topupCreditsRemaining: number;
  totalCreditsRemaining: number;
  creditResetCycle: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  subscriptionStatus: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  freeCapturesUsedToday: number;
  lastResetDate: string;
}

export function normalizeUserCreditsFromData(
  data: Record<string, unknown>,
  now = new Date()
): {
  plan: UserPlan;
  subscriptionCreditsRemaining: number;
  topupCreditsRemaining: number;
  creditResetCycle: string;
  freeCapturesUsedToday: number;
  lastResetDate: string;
  needsUpdate: boolean;
} {
  const todayUtc = getUtcDateString(now);
  const currentMonthUtc = getUtcMonthString(now);
  const plan = normalizePlanId(data.plan);
  const lastResetDate = typeof data.lastResetDate === "string" ? data.lastResetDate : todayUtc;
  const usedToday =
    lastResetDate === todayUtc && typeof data.freeCapturesUsedToday === "number"
      ? data.freeCapturesUsedToday
      : 0;

  let subscriptionCreditsRemaining: number;
  let creditResetCycle =
    typeof data.creditResetCycle === "string" ? data.creditResetCycle : currentMonthUtc;
  let needsUpdate = lastResetDate !== todayUtc;

  const hasSubCreditsField =
    typeof data.subscriptionCreditsRemaining === "number" &&
    Number.isFinite(data.subscriptionCreditsRemaining);

  if (!hasSubCreditsField) {
    // Seamless one-time migration from legacy binary free/pro quota docs.
    if (plan === "free") {
      const legacyUsedThisMonth =
        lastResetDate.startsWith(currentMonthUtc) && typeof data.freeCapturesUsedToday === "number"
          ? data.freeCapturesUsedToday
          : 0;
      subscriptionCreditsRemaining = Math.max(0, PLANS.free.monthlyCredits - legacyUsedThisMonth);
    } else {
      subscriptionCreditsRemaining = PLANS[plan].monthlyCredits;
    }
    creditResetCycle = currentMonthUtc;
    needsUpdate = true;
  } else {
    subscriptionCreditsRemaining = Math.max(
      0,
      Math.floor(data.subscriptionCreditsRemaining as number)
    );
  }

  const topupCreditsRemaining =
    typeof data.topupCreditsRemaining === "number" && Number.isFinite(data.topupCreditsRemaining)
      ? Math.max(0, Math.floor(data.topupCreditsRemaining))
      : 0;

  if (typeof data.topupCreditsRemaining !== "number") {
    needsUpdate = true;
  }

  // Refill Free monthly allowance on UTC month rollover; paid subscriptions refill via Stripe invoice.paid
  // (or automatically on rollover when manually granted without an external Stripe subscription).
  const hasStripeSub =
    typeof data.stripeSubscriptionId === "string" && data.stripeSubscriptionId.length > 0;
  if (creditResetCycle !== currentMonthUtc && (plan === "free" || !hasStripeSub)) {
    subscriptionCreditsRemaining = PLANS[plan].monthlyCredits;
    creditResetCycle = currentMonthUtc;
    needsUpdate = true;
  }

  return {
    plan,
    subscriptionCreditsRemaining,
    topupCreditsRemaining,
    creditResetCycle,
    freeCapturesUsedToday: usedToday,
    lastResetDate: todayUtc,
    needsUpdate,
  };
}

/**
 * Ensures `users/{uid}` exists and returns the normalized plan & credit state.
 */
export async function ensureUserRecord(uid: string, email: string): Promise<UserQuotaState> {
  const db = getAdminDb();
  const userRef = db.collection("users").doc(uid);
  const todayUtc = getUtcDateString();
  const currentMonthUtc = getUtcMonthString();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    if (!snap.exists) {
      const starterCredits = PLANS.free.monthlyCredits;
      tx.set(userRef, {
        email,
        plan: "free",
        subscriptionCreditsRemaining: starterCredits,
        topupCreditsRemaining: 0,
        creditResetCycle: currentMonthUtc,
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        subscriptionStatus: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        freeCapturesUsedToday: 0,
        lastResetDate: todayUtc,
        createdAt: FieldValue.serverTimestamp(),
      });
      const ledgerRef = db.collection("credit_ledger").doc();
      tx.set(ledgerRef, {
        userId: uid,
        type: "grant",
        amount: starterCredits,
        bucket: "subscription",
        reason: "Free starter monthly credits",
        planAfter: "free",
        subscriptionAfter: starterCredits,
        topupAfter: 0,
        createdAt: FieldValue.serverTimestamp(),
      });
      return {
        plan: "free" as UserPlan,
        subscriptionCreditsRemaining: starterCredits,
        topupCreditsRemaining: 0,
        totalCreditsRemaining: starterCredits,
        creditResetCycle: currentMonthUtc,
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        subscriptionStatus: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        freeCapturesUsedToday: 0,
        lastResetDate: todayUtc,
      };
    }

    const data = snap.data() ?? {};
    const normalized = normalizeUserCreditsFromData(data);

    if (normalized.needsUpdate) {
      tx.update(userRef, {
        subscriptionCreditsRemaining: normalized.subscriptionCreditsRemaining,
        topupCreditsRemaining: normalized.topupCreditsRemaining,
        creditResetCycle: normalized.creditResetCycle,
        freeCapturesUsedToday: normalized.freeCapturesUsedToday,
        lastResetDate: normalized.lastResetDate,
      });
    }

    return {
      plan: normalized.plan,
      subscriptionCreditsRemaining: normalized.subscriptionCreditsRemaining,
      topupCreditsRemaining: normalized.topupCreditsRemaining,
      totalCreditsRemaining:
        normalized.subscriptionCreditsRemaining + normalized.topupCreditsRemaining,
      creditResetCycle: normalized.creditResetCycle,
      stripeCustomerId:
        typeof data.stripeCustomerId === "string" ? data.stripeCustomerId : null,
      stripeSubscriptionId:
        typeof data.stripeSubscriptionId === "string" ? data.stripeSubscriptionId : null,
      subscriptionStatus:
        typeof data.subscriptionStatus === "string" ? data.subscriptionStatus : null,
      currentPeriodEnd:
        typeof data.currentPeriodEnd === "string" ? data.currentPeriodEnd : null,
      cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
      freeCapturesUsedToday: normalized.freeCapturesUsedToday,
      lastResetDate: normalized.lastResetDate,
    };
  });
}

export class InsufficientCreditsError extends Error {
  requiredCredits: number;
  remainingCredits: number;
  constructor(requiredCredits: number, remainingCredits: number) {
    super(
      `This action requires ${requiredCredits} credit${requiredCredits === 1 ? "" : "s"}, but you have ${remainingCredits} remaining.`
    );
    this.name = "InsufficientCreditsError";
    this.requiredCredits = requiredCredits;
    this.remainingCredits = remainingCredits;
  }
}

export function applyCreditSpendInTx(params: {
  tx: Transaction;
  db: Firestore;
  uid: string;
  userData: Record<string, unknown>;
  cost: number;
  reason: string;
  incrementDailyCounter?: boolean;
}) {
  const { tx, db, uid, userData, cost, reason, incrementDailyCounter } = params;
  const userRef = db.collection("users").doc(uid);
  const normalized = normalizeUserCreditsFromData(userData);
  const totalAvailable =
    normalized.subscriptionCreditsRemaining + normalized.topupCreditsRemaining;

  if (totalAvailable < cost) {
    throw new InsufficientCreditsError(cost, totalAvailable);
  }

  const fromSub = Math.min(normalized.subscriptionCreditsRemaining, cost);
  const fromTopup = cost - fromSub;
  const nextSub = normalized.subscriptionCreditsRemaining - fromSub;
  const nextTopup = normalized.topupCreditsRemaining - fromTopup;
  const nextUsedToday = incrementDailyCounter
    ? normalized.freeCapturesUsedToday + 1
    : normalized.freeCapturesUsedToday;

  tx.set(
    userRef,
    {
      subscriptionCreditsRemaining: nextSub,
      topupCreditsRemaining: nextTopup,
      creditResetCycle: normalized.creditResetCycle,
      freeCapturesUsedToday: nextUsedToday,
      lastResetDate: normalized.lastResetDate,
    },
    { merge: true }
  );

  const bucket =
    fromSub > 0 && fromTopup > 0 ? "mixed" : fromTopup > 0 ? "topup" : "subscription";

  const ledgerRef = db.collection("credit_ledger").doc();
  tx.set(ledgerRef, {
    userId: uid,
    type: "spend",
    amount: -cost,
    bucket,
    reason,
    planAfter: normalized.plan,
    subscriptionAfter: nextSub,
    topupAfter: nextTopup,
    createdAt: FieldValue.serverTimestamp(),
  });

  return {
    plan: normalized.plan,
    subscriptionCreditsRemaining: nextSub,
    topupCreditsRemaining: nextTopup,
    totalCreditsRemaining: nextSub + nextTopup,
  };
}

