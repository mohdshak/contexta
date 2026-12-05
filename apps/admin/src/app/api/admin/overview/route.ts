import { NextResponse, type NextRequest } from "next/server";
import { verifySuperAdmin } from "@/lib/admin-auth";
import {
  CONTEXTA_WEB_BASE_URL,
  DEFAULT_DESKTOP_CONFIG,
  getUtcDateString,
} from "@/lib/desktop-config";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { adminErrorResponse, timestampToIso } from "@/lib/http";
import type {
  AdminCaptureRecord,
  AdminOverviewResponse,
  AdminPlanId,
  AdminUserRecord,
  DesktopReleaseConfig,
} from "@/lib/types";

const PLAN_MONTHLY_CREDITS: Record<AdminPlanId, number> = {
  free: 15,
  plus: 300,
  pro: 1200,
  max: 3500,
};

function normalizePlan(raw: unknown): AdminPlanId {
  if (raw === "plus" || raw === "pro" || raw === "max") return raw;
  return "free";
}

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const admin = await verifySuperAdmin(req);
    const db = getAdminDb();
    const auth = getAdminAuth();
    const todayUtc = getUtcDateString();
    const nowMs = Date.now();

    const [authList, usersSnap, settingsSnap, capturesSnap, desktopConfigSnap] =
      await Promise.all([
        auth.listUsers(500),
        db.collection("users").get(),
        db.collection("settings").get(),
        db.collection("captures").orderBy("createdAt", "desc").limit(120).get(),
        db.collection("config").doc("desktop").get(),
      ]);

    const userDocMap = new Map<string, Record<string, unknown>>();
    for (const doc of usersSnap.docs) {
      userDocMap.set(doc.id, doc.data());
    }

    const settingsDocMap = new Map<string, Record<string, unknown>>();
    for (const doc of settingsSnap.docs) {
      settingsDocMap.set(doc.id, doc.data());
    }

    const captureCountByUid = new Map<string, number>();
    const modeBreakdown: Record<string, number> = {};
    const personaBreakdown: Record<string, number> = {};
    const emailByUid = new Map<string, string>();

    for (const authUser of authList.users) {
      if (authUser.email) {
        emailByUid.set(authUser.uid, authUser.email);
      }
    }
    for (const [uid, data] of userDocMap.entries()) {
      if (typeof data.email === "string" && data.email) {
        emailByUid.set(uid, data.email);
      }
    }

    const recentCaptures: AdminCaptureRecord[] = capturesSnap.docs.map((doc) => {
      const data = doc.data();
      const uid = typeof data.uid === "string" ? data.uid : "";
      const mode = typeof data.mode === "string" ? data.mode : "unknown";
      const persona = typeof data.persona === "string" ? data.persona : "strategist";
      if (uid) {
        captureCountByUid.set(uid, (captureCountByUid.get(uid) ?? 0) + 1);
      }
      modeBreakdown[mode] = (modeBreakdown[mode] ?? 0) + 1;
      personaBreakdown[persona] = (personaBreakdown[persona] ?? 0) + 1;

      return {
        id: doc.id,
        uid,
        userEmail: emailByUid.get(uid) || uid || "Unknown",
        mode,
        persona,
        sourcePreview:
          typeof data.sourcePreview === "string" ? data.sourcePreview : "(no preview)",
        pinned: Boolean(data.pinned),
        messageCount: Array.isArray(data.messages) ? data.messages.length : 0,
        createdAt: timestampToIso(data.createdAt),
      };
    });

    const authUserMap = new Map(authList.users.map((u) => [u.uid, u]));
    const allUids = new Set<string>([
      ...authUserMap.keys(),
      ...userDocMap.keys(),
      ...settingsDocMap.keys(),
    ]);

    let proUsers = 0;
    let freeUsers = 0;
    let onlineDesktops = 0;
    let totalDesktopLinked = 0;
    let capturesToday = 0;

    const users: AdminUserRecord[] = [];

    for (const uid of allUids) {
      const authUser = authUserMap.get(uid);
      const uData = userDocMap.get(uid) ?? {};
      const sData = settingsDocMap.get(uid) ?? {};

      const plan = normalizePlan(uData.plan);
      const subCredits =
        typeof uData.subscriptionCreditsRemaining === "number"
          ? Math.max(0, Math.floor(uData.subscriptionCreditsRemaining))
          : PLAN_MONTHLY_CREDITS[plan];
      const topupCredits =
        typeof uData.topupCreditsRemaining === "number"
          ? Math.max(0, Math.floor(uData.topupCreditsRemaining))
          : 0;
      const lastResetDate =
        typeof uData.lastResetDate === "string" ? uData.lastResetDate : "";
      const rawUsedToday =
        typeof uData.freeCapturesUsedToday === "number" ? uData.freeCapturesUsedToday : 0;
      const usedToday = lastResetDate === todayUtc ? rawUsedToday : 0;

      const desktopConnected = Boolean(sData.desktopConnected);
      const desktopLastSeenIso = timestampToIso(sData.desktopLastSeenAt);
      const desktopLastSeenMs = desktopLastSeenIso ? Date.parse(desktopLastSeenIso) : 0;
      const desktopOnline =
        desktopConnected && desktopLastSeenMs > 0 && nowMs - desktopLastSeenMs < 5 * 60 * 1000;

      if (plan !== "free") proUsers += 1;
      else freeUsers += 1;
      if (desktopOnline) onlineDesktops += 1;
      if (desktopConnected) totalDesktopLinked += 1;
      capturesToday += usedToday;

      users.push({
        uid,
        email:
          (typeof uData.email === "string" && uData.email) ||
          authUser?.email ||
          uid,
        plan,
        subscriptionCreditsRemaining: subCredits,
        topupCreditsRemaining: topupCredits,
        totalCreditsRemaining: subCredits + topupCredits,
        subscriptionStatus:
          typeof uData.subscriptionStatus === "string" ? uData.subscriptionStatus : null,
        freeCapturesUsedToday: usedToday,
        lastResetDate,
        stripeCustomerId:
          typeof uData.stripeCustomerId === "string" ? uData.stripeCustomerId : null,
        activePersona:
          typeof sData.activePersona === "string" ? sData.activePersona : "strategist",
        autoSuggest: sData.autoSuggest !== false,
        desktopConnected,
        desktopOnline,
        desktopLastSeenAt: desktopLastSeenIso,
        captureCount: captureCountByUid.get(uid) ?? 0,
        disabled: Boolean(authUser?.disabled),
        isAdminClaim: authUser?.customClaims?.admin === true,
        createdAt: authUser?.metadata.creationTime ?? timestampToIso(uData.createdAt),
        lastSignInAt: authUser?.metadata.lastSignInTime ?? null,
      });
    }

    users.sort((a, b) => {
      if (a.desktopOnline !== b.desktopOnline) return a.desktopOnline ? -1 : 1;
      if ((a.plan !== "free") !== (b.plan !== "free")) return a.plan !== "free" ? -1 : 1;
      const tA = a.lastSignInAt ? Date.parse(a.lastSignInAt) : 0;
      const tB = b.lastSignInAt ? Date.parse(b.lastSignInAt) : 0;
      return tB - tA;
    });

    const dData = desktopConfigSnap.exists ? desktopConfigSnap.data() ?? {} : {};
    const desktopConfig: DesktopReleaseConfig = {
      minShellVersion:
        typeof dData.minShellVersion === "string"
          ? dData.minShellVersion
          : DEFAULT_DESKTOP_CONFIG.minShellVersion,
      latestShellVersion:
        typeof dData.latestShellVersion === "string"
          ? dData.latestShellVersion
          : DEFAULT_DESKTOP_CONFIG.latestShellVersion,
      releaseNotes:
        typeof dData.releaseNotes === "string"
          ? dData.releaseNotes
          : DEFAULT_DESKTOP_CONFIG.releaseNotes,
      downloadUrl:
        typeof dData.downloadUrl === "string"
          ? dData.downloadUrl
          : DEFAULT_DESKTOP_CONFIG.downloadUrl,
      apiDownloadUrl:
        typeof dData.apiDownloadUrl === "string"
          ? dData.apiDownloadUrl
          : DEFAULT_DESKTOP_CONFIG.apiDownloadUrl,
      updatedAt: timestampToIso(dData.updatedAt),
      updatedBy: typeof dData.updatedBy === "string" ? dData.updatedBy : null,
      source: desktopConfigSnap.exists ? "firestore" : "default",
    };

    const payload: AdminOverviewResponse = {
      adminEmail: admin.email,
      webBaseUrl: CONTEXTA_WEB_BASE_URL,
      stats: {
        totalUsers: users.length,
        proUsers,
        freeUsers,
        onlineDesktops,
        totalDesktopLinked,
        capturesToday,
        recentCapturesSampled: recentCaptures.length,
      },
      envStatus: {
        firebaseAdmin: true,
        stripeSecret: Boolean(process.env.STRIPE_SECRET_KEY),
        stripeProPrice: Boolean(process.env.STRIPE_PRO_PRICE_ID),
        geminiKey: Boolean(process.env.GEMINI_API_KEY),
        githubToken: Boolean(process.env.GITHUB_RELEASES_TOKEN || process.env.GITHUB_TOKEN),
      },
      desktopConfig,
      modeBreakdown,
      personaBreakdown,
      users,
      recentCaptures: recentCaptures.slice(0, 60),
    };

    return NextResponse.json(payload);
  } catch (err) {
    return adminErrorResponse(err, "GET /api/admin/overview");
  }
}

