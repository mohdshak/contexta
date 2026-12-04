import { NextResponse } from "next/server";
import { corsPreflightResponse } from "@/lib/cors";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflightResponse();
}

export function GET() {
  return NextResponse.json({
    minShellVersion: "0.1.0",
    latestShellVersion: "0.1.1",
    releaseNotes: "Auto-detect text/URL selection & clicked images + 1-click in-app updates.",
    downloadUrl:
      "https://github.com/mohdshak/contexta/releases/latest/download/Contexta-0.1.1-arm64.dmg",
    apiDownloadUrl: "https://contexta-jet.vercel.app/api/desktop/download",
  });
}
