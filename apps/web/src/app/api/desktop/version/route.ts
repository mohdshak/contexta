import { NextResponse } from "next/server";
import { corsPreflightResponse } from "@/lib/cors";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflightResponse();
}

export function GET() {
  return NextResponse.json({
    minShellVersion: "0.1.0",
    latestShellVersion: "0.1.2",
    releaseNotes: "Auto-detect clicked text & URLs + startup Accessibility prompt.",
    downloadUrl:
      "https://github.com/mohdshak/contexta/releases/latest/download/Contexta-0.1.2-arm64.dmg",
    apiDownloadUrl: "https://contexta-jet.vercel.app/api/desktop/download",
  });
}
