import { NextResponse, type NextRequest } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { AuthError, ensureUserRecord, verifyBearerToken } from "@/lib/auth";
import { getPublicBillingCatalog } from "@/lib/billing";
import { corsPreflightResponse } from "@/lib/cors";
import { getAdminDb } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflightResponse();
}

function toIso(ts: unknown): string | null {
  if (ts instanceof Timestamp) return ts.toDate().toISOString();
  if (
    ts &&
    typeof ts === "object" &&
    "toDate" in ts &&
    typeof (ts as { toDate: unknown }).toDate === "function"
  ) {
    return (ts as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const decoded = await verifyBearerToken(req);
    const userState = await ensureUserRecord(decoded.uid, decoded.email ?? "");
    const db = getAdminDb();

    const ledgerSnap = await db
      .collection("credit_ledger")
      .where("userId", "==", decoded.uid)
      .get();

    const ledger = ledgerSnap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          type: typeof d.type === "string" ? d.type : "spend",
          amount: typeof d.amount === "number" ? d.amount : 0,
          bucket: typeof d.bucket === "string" ? d.bucket : "subscription",
          reason: typeof d.reason === "string" ? d.reason : "",
          planAfter: typeof d.planAfter === "string" ? d.planAfter : userState.plan,
          subscriptionAfter:
            typeof d.subscriptionAfter === "number" ? d.subscriptionAfter : 0,
          topupAfter: typeof d.topupAfter === "number" ? d.topupAfter : 0,
          createdAt: toIso(d.createdAt),
        };
      })
      .sort((a, b) => {
        const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
        const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
        return tb - ta;
      })
      .slice(0, 25);

    return NextResponse.json({
      user: {
        uid: decoded.uid,
        email: decoded.email ?? "",
        ...userState,
        hasPortalAccess: Boolean(userState.stripeCustomerId),
      },
      catalog: getPublicBillingCatalog(),
      ledger,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[GET /api/billing/summary] Error:", err);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Failed to load billing summary." },
      { status: 500 }
    );
  }
}

