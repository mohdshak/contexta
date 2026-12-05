import { NextResponse, type NextRequest } from "next/server";
import { verifySuperAdmin } from "@/lib/admin-auth";
import { getUtcDateString } from "@/lib/desktop-config";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { adminErrorResponse } from "@/lib/http";

export const dynamic = "force-dynamic";

interface PatchUserBody {
  plan?: "free" | "pro";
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

    if (body.plan === "free" || body.plan === "pro") {
      await db.collection("users").doc(uid).set({ plan: body.plan }, { merge: true });
    }

    if (body.resetQuota) {
      await db
        .collection("users")
        .doc(uid)
        .set(
          {
            freeCapturesUsedToday: 0,
            lastResetDate: getUtcDateString(),
          },
          { merge: true }
        );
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

