import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { AuthError, ensureUserRecord, verifyBearerToken } from "@/lib/auth";
import { corsPreflightResponse } from "@/lib/cors";
import { getAdminDb } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflightResponse();
}

/**
 * Ensures `users/{uid}` exists after in-app Email/Password login or signup in Desktop.
 */
export async function POST(req: NextRequest) {
  try {
    const decoded = await verifyBearerToken(req);
    const userState = await ensureUserRecord(decoded.uid, decoded.email ?? "");
    await getAdminDb()
      .collection("settings")
      .doc(decoded.uid)
      .set(
        {
          desktopConnected: true,
          desktopLastSeenAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    return NextResponse.json({
      ok: true,
      plan: userState.plan,
      subscriptionCreditsRemaining: userState.subscriptionCreditsRemaining,
      topupCreditsRemaining: userState.topupCreditsRemaining,
      totalCreditsRemaining: userState.totalCreditsRemaining,
      freeCapturesUsedToday: userState.freeCapturesUsedToday,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/auth/ensure-user] Error:", err);
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}

