import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { verifySuperAdmin } from "@/lib/admin-auth";
import { getUtcDateString } from "@/lib/desktop-config";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { adminErrorResponse } from "@/lib/http";
import type { AdminPlanId } from "@/lib/types";

export const dynamic = "force-dynamic";

const PLAN_ALLOWANCE: Record<AdminPlanId, number> = {
  free: 15,
  plus: 300,
  pro: 1200,
  max: 3500,
};

interface PatchUserBody {
  plan?: AdminPlanId;
  addTopupCredits?: number;
  resetQuota?: boolean;
  clearDesktopPresence?: boolean;
  disabled?: boolean;
  setAdminClaim?: boolean;
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  try {
    const admin = await verifySuperAdmin(req);
    const { uid } = await context.params;
    if (!uid) {
      return NextResponse.json({ error: "MISSING_UID" }, { status: 400 });
    }

    const body = (await req.json()) as PatchUserBody;
    const db = getAdminDb();
    const auth = getAdminAuth();
    const userRef = db.collection("users").doc(uid);

    if (body.plan && body.plan in PLAN_ALLOWANCE) {
      const nextAllowance = PLAN_ALLOWANCE[body.plan];
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        const d = snap.data() ?? {};
        const topup =
          typeof d.topupCreditsRemaining === "number" ? d.topupCreditsRemaining : 0;
        tx.set(
          userRef,
          {
            plan: body.plan,
            subscriptionCreditsRemaining: nextAllowance,
            creditResetCycle: getUtcDateString().slice(0, 7),
          },
          { merge: true }
        );
        tx.set(db.collection("credit_ledger").doc(), {
          userId: uid,
          type: "admin_adjust",
          amount: nextAllowance,
          bucket: "subscription",
          reason: `Admin set plan to ${body.plan}`,
          planAfter: body.plan,
          subscriptionAfter: nextAllowance,
          topupAfter: topup,
          createdAt: FieldValue.serverTimestamp(),
        });
      });
    }

    if (typeof body.addTopupCredits === "number" && body.addTopupCredits !== 0) {
      const delta = Math.round(body.addTopupCredits);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        const d = snap.data() ?? {};
        const currentPlan: AdminPlanId =
          d.plan === "plus" || d.plan === "pro" || d.plan === "max" ? d.plan : "free";
        const sub =
          typeof d.subscriptionCreditsRemaining === "number"
            ? d.subscriptionCreditsRemaining
            : PLAN_ALLOWANCE[currentPlan];
        const prevTopup =
          typeof d.topupCreditsRemaining === "number" ? d.topupCreditsRemaining : 0;
        const nextTopup = Math.max(0, prevTopup + delta);
        tx.set(
          userRef,
          {
            topupCreditsRemaining: nextTopup,
          },
          { merge: true }
        );
        tx.set(db.collection("credit_ledger").doc(), {
          userId: uid,
          type: "admin_adjust",
          amount: delta,
          bucket: "topup",
          reason: delta > 0 ? `Admin bonus (+${delta} cr)` : `Admin adjustment (${delta} cr)`,
          planAfter: currentPlan,
          subscriptionAfter: sub,
          topupAfter: nextTopup,
          createdAt: FieldValue.serverTimestamp(),
        });
      });
    }

    if (body.resetQuota) {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        const d = snap.data() ?? {};
        const currentPlan: AdminPlanId =
          d.plan === "plus" || d.plan === "pro" || d.plan === "max" ? d.plan : "free";
        tx.set(
          userRef,
          {
            subscriptionCreditsRemaining: PLAN_ALLOWANCE[currentPlan],
            creditResetCycle: getUtcDateString().slice(0, 7),
            freeCapturesUsedToday: 0,
            lastResetDate: getUtcDateString(),
          },
          { merge: true }
        );
      });
    }

    if (body.clearDesktopPresence) {
      await db
        .collection("settings")
        .doc(uid)
        .set({ desktopConnected: false }, { merge: true });
    }

    if (typeof body.disabled === "boolean") {
      if (uid === admin.uid && body.disabled) {
        return NextResponse.json(
          { error: "CANNOT_DISABLE_SELF", message: "You cannot disable your own Super Admin account." },
          { status: 400 }
        );
      }
      await auth.updateUser(uid, { disabled: body.disabled });
    }

    if (typeof body.setAdminClaim === "boolean") {
      const targetUser = await auth.getUser(uid);
      const nextClaims = { ...(targetUser.customClaims || {}), admin: body.setAdminClaim };
      await auth.setCustomUserClaims(uid, nextClaims);
    }

    return NextResponse.json({ ok: true, uid });
  } catch (err) {
    return adminErrorResponse(err, "PATCH /api/admin/users/[uid]");
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  try {
    const admin = await verifySuperAdmin(req);
    const { uid } = await context.params;
    if (!uid) {
      return NextResponse.json({ error: "MISSING_UID" }, { status: 400 });
    }
    if (uid === admin.uid) {
      return NextResponse.json(
        { error: "CANNOT_DELETE_SELF", message: "You cannot delete your own Super Admin account." },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const auth = getAdminAuth();

    await Promise.all([
      db.collection("users").doc(uid).delete().catch(() => {}),
      db.collection("settings").doc(uid).delete().catch(() => {}),
      auth.deleteUser(uid).catch(() => {}),
    ]);

    return NextResponse.json({ ok: true, uid });
  } catch (err) {
    return adminErrorResponse(err, "DELETE /api/admin/users/[uid]");
  }
}

