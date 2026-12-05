import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { verifySuperAdmin } from "@/lib/admin-auth";
import { DEFAULT_DESKTOP_CONFIG } from "@/lib/desktop-config";
import { getAdminDb } from "@/lib/firebase-admin";
import { adminErrorResponse, timestampToIso } from "@/lib/http";
import type { DesktopReleaseConfig } from "@/lib/types";

export const dynamic = "force-dynamic";

const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

export async function GET(req: NextRequest) {
  try {
    await verifySuperAdmin(req);
    const snap = await getAdminDb().collection("config").doc("desktop").get();
    const d = snap.exists ? snap.data() ?? {} : {};
    const config: DesktopReleaseConfig = {
      minShellVersion:
        typeof d.minShellVersion === "string"
          ? d.minShellVersion
          : DEFAULT_DESKTOP_CONFIG.minShellVersion,
      latestShellVersion:
        typeof d.latestShellVersion === "string"
          ? d.latestShellVersion
          : DEFAULT_DESKTOP_CONFIG.latestShellVersion,
      releaseNotes:
        typeof d.releaseNotes === "string"
          ? d.releaseNotes
          : DEFAULT_DESKTOP_CONFIG.releaseNotes,
      downloadUrl:
        typeof d.downloadUrl === "string"
          ? d.downloadUrl
          : DEFAULT_DESKTOP_CONFIG.downloadUrl,
      apiDownloadUrl:
        typeof d.apiDownloadUrl === "string"
          ? d.apiDownloadUrl
          : DEFAULT_DESKTOP_CONFIG.apiDownloadUrl,
      updatedAt: timestampToIso(d.updatedAt),
      updatedBy: typeof d.updatedBy === "string" ? d.updatedBy : null,
      source: snap.exists ? "firestore" : "default",
    };
    return NextResponse.json(config);
  } catch (err) {
    return adminErrorResponse(err, "GET /api/admin/desktop-config");
  }
}

export async function PUT(req: NextRequest) {
  try {
    const admin = await verifySuperAdmin(req);
    const body = (await req.json()) as Partial<DesktopReleaseConfig>;

    const minShellVersion = (body.minShellVersion || "").trim();
    const latestShellVersion = (body.latestShellVersion || "").trim();
    const releaseNotes = (body.releaseNotes || "").trim();
    const downloadUrl = (body.downloadUrl || "").trim();
    const apiDownloadUrl = (body.apiDownloadUrl || "").trim();

    if (!SEMVER_REGEX.test(minShellVersion) || !SEMVER_REGEX.test(latestShellVersion)) {
      return NextResponse.json(
        {
          error: "INVALID_VERSION",
          message: "Versions must use semantic format (e.g. 0.1.3).",
        },
        { status: 400 }
      );
    }

    if (!downloadUrl.startsWith("https://")) {
      return NextResponse.json(
        { error: "INVALID_URL", message: "downloadUrl must start with https://" },
        { status: 400 }
      );
    }

    await getAdminDb()
      .collection("config")
      .doc("desktop")
      .set(
        {
          minShellVersion,
          latestShellVersion,
          releaseNotes,
          downloadUrl,
          apiDownloadUrl: apiDownloadUrl || DEFAULT_DESKTOP_CONFIG.apiDownloadUrl,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: admin.email,
        },
        { merge: true }
      );

    return NextResponse.json({
      ok: true,
      minShellVersion,
      latestShellVersion,
      releaseNotes,
      downloadUrl,
      apiDownloadUrl: apiDownloadUrl || DEFAULT_DESKTOP_CONFIG.apiDownloadUrl,
      updatedBy: admin.email,
      source: "firestore",
    });
  } catch (err) {
    return adminErrorResponse(err, "PUT /api/admin/desktop-config");
  }
}

