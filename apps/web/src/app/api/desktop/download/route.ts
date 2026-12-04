import { NextResponse } from "next/server";
import { corsPreflightResponse } from "@/lib/cors";

export const dynamic = "force-dynamic";

const FALLBACK_DMG_URL =
  "https://github.com/mohdshak/contexta/releases/latest/download/Contexta-0.1.3-arm64.dmg";

export function OPTIONS() {
  return corsPreflightResponse();
}

interface GitHubReleaseAsset {
  id: number;
  name: string;
  url: string;
}

interface GitHubRelease {
  assets?: GitHubReleaseAsset[];
}

export async function GET() {
  const token = process.env.GITHUB_RELEASES_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) {
    return NextResponse.redirect(FALLBACK_DMG_URL, 302);
  }

  try {
    const releaseRes = await fetch(
      "https://api.github.com/repos/mohdshak/contexta/releases/latest",
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "contexta-web",
        },
        cache: "no-store",
      }
    );

    if (!releaseRes.ok) {
      return NextResponse.redirect(FALLBACK_DMG_URL, 302);
    }

    const release = (await releaseRes.json()) as GitHubRelease;
    const dmgAsset = release.assets?.find(
      (a) => a.name.endsWith("-arm64.dmg") || a.name.endsWith(".dmg")
    );
    if (!dmgAsset) {
      return NextResponse.redirect(FALLBACK_DMG_URL, 302);
    }

    const assetRes = await fetch(dmgAsset.url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/octet-stream",
        "User-Agent": "contexta-web",
      },
      redirect: "manual",
      cache: "no-store",
    });

    const signedLocation = assetRes.headers.get("location");
    if (signedLocation) {
      return NextResponse.redirect(signedLocation, 302);
    }
  } catch {
    // Fall back to direct GitHub release download URL.
  }

  return NextResponse.redirect(FALLBACK_DMG_URL, 302);
}

