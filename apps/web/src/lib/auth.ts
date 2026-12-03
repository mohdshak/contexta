import type { NextRequest } from "next/server";
import type { DecodedIdToken } from "firebase-admin/auth";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "./firebase-admin";
import type { UserPlan } from "./types";

export const FREE_DAILY_QUOTA = 5;

export function getUtcDateString(date = new Date()): string {
  return date.toISOString().slice(0, 10);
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
  freeCapturesUsedToday: number;
  lastResetDate: string;
}

/**
 * Ensures `users/{uid}` exists and returns the current normalized quota state.
 */
export async function ensureUserRecord(uid: string, email: string): Promise<UserQuotaState> {
  const db = getAdminDb();
  const userRef = db.collection("users").doc(uid);
  const todayUtc = getUtcDateString();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    if (!snap.exists) {
      tx.set(userRef, {
        email,
        plan: "free",
        stripeCustomerId: null,
        freeCapturesUsedToday: 0,
        lastResetDate: todayUtc,
        createdAt: FieldValue.serverTimestamp(),
      });
      return {
        plan: "free" as UserPlan,
        freeCapturesUsedToday: 0,
        lastResetDate: todayUtc,
      };
    }

    const data = snap.data() ?? {};
    const plan: UserPlan = data.plan === "pro" ? "pro" : "free";
    const lastResetDate = typeof data.lastResetDate === "string" ? data.lastResetDate : todayUtc;
    const usedToday =
      lastResetDate === todayUtc && typeof data.freeCapturesUsedToday === "number"
        ? data.freeCapturesUsedToday
        : 0;

    if (lastResetDate !== todayUtc) {
      tx.update(userRef, {
        freeCapturesUsedToday: 0,
        lastResetDate: todayUtc,
      });
    }

    return {
      plan,
      freeCapturesUsedToday: usedToday,
      lastResetDate: todayUtc,
    };
  });
}

