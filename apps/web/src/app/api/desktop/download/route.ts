import { NextResponse } from "next/server";
import { corsPreflightResponse } from "@/lib/cors";
import { getAdminDb } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

const DEFAULT_DMG_URL =
  "https://github.com/mohdshak/contexta/releases/latest/download/Contexta-0.1.5-arm64.dmg";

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

async function resolveFallbackUrl(): Promise<string> {
  try {
    const snap = await getAdminDb().collection("config").doc("desktop").get();
    const url = snap.data()?.downloadUrl;
    if (typeof url === "string" && url.startsWith("https://")) {
      return url;
    }
  } catch {
    // Fall back to static release URL.
  }
  return DEFAULT_DMG_URL;
}

export async function GET() {
  const token = process.env.GITHUB_RELEASES_TOKEN || process.env.GITHUB_TOKEN;
  if (token) {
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

      if (releaseRes.ok) {
        const release = (await releaseRes.json()) as GitHubRelease;
        const dmgAsset = release.assets?.find(
          (a) => a.name.endsWith("-arm64.dmg") || a.name.endsWith(".dmg")
        );
        if (dmgAsset) {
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
        }
      }
    } catch {
      // Fall back below.
    }
  }

  return NextResponse.redirect(await resolveFallbackUrl(), 302);
}
