import type { DesktopReleaseConfig } from "./types";

export const DEFAULT_DESKTOP_CONFIG: DesktopReleaseConfig = {
  minShellVersion: "0.1.0",
  latestShellVersion: "0.1.3",
  releaseNotes:
    "In-process native macOS Accessibility & CGEvent copy (zero System Events popup).",
  downloadUrl:
    "https://github.com/mohdshak/contexta/releases/latest/download/Contexta-0.1.3-arm64.dmg",
  apiDownloadUrl: "https://contexta-jet.vercel.app/api/desktop/download",
  source: "default",
};

export const CONTEXTA_WEB_BASE_URL = (
  process.env.CONTEXTA_WEB_URL || "https://contexta-jet.vercel.app"
).replace(/\/+$/, "");

export function getUtcDateString(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

