export const DESKTOP_VERSION = "0.1.0";

export const MAC_DMG_FILENAME = `Contexta-${DESKTOP_VERSION}-arm64.dmg`;

export const MAC_DMG_URL = `https://github.com/mohdshak/contexta/releases/latest/download/${MAC_DMG_FILENAME}`;

export const RELEASES_URL = "https://github.com/mohdshak/contexta/releases/latest";

export type ClientPlatform = "mac" | "windows" | "other";

export interface InstallerTarget {
  platform: ClientPlatform;
  label: string;
  filename: string | null;
  url: string;
  isDirectFile: boolean;
}

export function detectClientPlatform(): ClientPlatform {
  if (typeof navigator === "undefined") return "mac";
  const ua = `${navigator.userAgent} ${navigator.platform}`.toLowerCase();
  if (ua.includes("mac")) return "mac";
  if (ua.includes("win")) return "windows";
  return "other";
}

export function getRecommendedInstaller(): InstallerTarget {
  const platform = detectClientPlatform();
  if (platform === "mac") {
    return {
      platform,
      label: `macOS Apple Silicon (${MAC_DMG_FILENAME})`,
      filename: MAC_DMG_FILENAME,
      url: MAC_DMG_URL,
      isDirectFile: true,
    };
  }

  return {
    platform,
    label:
      platform === "windows"
        ? `Windows & GitHub Releases (v${DESKTOP_VERSION})`
        : `Desktop Installers (v${DESKTOP_VERSION})`,
    filename: null,
    url: RELEASES_URL,
    isDirectFile: false,
  };
}

export function triggerInstallerDownload(target: InstallerTarget): void {
  if (typeof document === "undefined") return;
  const link = document.createElement("a");
  link.href = target.url;
  if (target.isDirectFile && target.filename) {
    link.download = target.filename;
  } else {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

