import { NextResponse } from "next/server";
import { corsPreflightResponse } from "@/lib/cors";
import { getAdminDb } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

const DEFAULT_VERSION_INFO = {
  minShellVersion: "0.1.0",
  latestShellVersion: "0.1.4",
  releaseNotes:
    "Auto-Detect Ask CTA (prevents accidental quota burn), context-aware AI Action Pills, and Insert into App.",
  downloadUrl:
    "https://github.com/mohdshak/contexta/releases/latest/download/Contexta-0.1.4-arm64.dmg",
  apiDownloadUrl: "https://contexta-jet.vercel.app/api/desktop/download",
};

export function OPTIONS() {
  return corsPreflightResponse();
}

export async function GET() {
  try {
    const snap = await getAdminDb().collection("config").doc("desktop").get();
    if (snap.exists) {
      const d = snap.data() ?? {};
      return NextResponse.json({
        minShellVersion:
          typeof d.minShellVersion === "string" && d.minShellVersion
            ? d.minShellVersion
            : DEFAULT_VERSION_INFO.minShellVersion,
        latestShellVersion:
          typeof d.latestShellVersion === "string" && d.latestShellVersion
            ? d.latestShellVersion
            : DEFAULT_VERSION_INFO.latestShellVersion,
        releaseNotes:
          typeof d.releaseNotes === "string"
            ? d.releaseNotes
            : DEFAULT_VERSION_INFO.releaseNotes,
        downloadUrl:
          typeof d.downloadUrl === "string" && d.downloadUrl
            ? d.downloadUrl
            : DEFAULT_VERSION_INFO.downloadUrl,
        apiDownloadUrl:
          typeof d.apiDownloadUrl === "string" && d.apiDownloadUrl
            ? d.apiDownloadUrl
            : DEFAULT_VERSION_INFO.apiDownloadUrl,
        source: "firestore",
      });
    }
  } catch {
    // Fall back gracefully to static defaults.
  }

  return NextResponse.json({
    ...DEFAULT_VERSION_INFO,
    source: "default",
  });
}
