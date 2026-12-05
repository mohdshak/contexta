"use client";

import { useState } from "react";
import type { User } from "firebase/auth";
import { CheckCircle2, ExternalLink, Laptop, Save } from "lucide-react";
import { saveDesktopConfig } from "@/lib/client-api";
import type { DesktopReleaseConfig } from "@/lib/types";

interface DesktopRolloutPanelProps {
  authUser: User;
  webBaseUrl: string;
  initialConfig: DesktopReleaseConfig;
  onSaved: () => Promise<void>;
}

export function DesktopRolloutPanel({
  authUser,
  webBaseUrl,
  initialConfig,
  onSaved,
}: DesktopRolloutPanelProps) {
  const [minShellVersion, setMinShellVersion] = useState(initialConfig.minShellVersion);
  const [latestShellVersion, setLatestShellVersion] = useState(
    initialConfig.latestShellVersion
  );
  const [releaseNotes, setReleaseNotes] = useState(initialConfig.releaseNotes);
  const [downloadUrl, setDownloadUrl] = useState(initialConfig.downloadUrl);
  const [apiDownloadUrl, setApiDownloadUrl] = useState(initialConfig.apiDownloadUrl);

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      await saveDesktopConfig(authUser, {
        minShellVersion,
        latestShellVersion,
        releaseNotes,
        downloadUrl,
        apiDownloadUrl,
      });
      await onSaved();
      setSavedMsg("Desktop rollout configuration saved to Firestore (config/desktop).");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save config.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form
        onSubmit={(e) => void handleSave(e)}
        className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Laptop className="h-5 w-5 text-indigo-400" />
            <div>
              <h2 className="text-base font-semibold text-white">
                Desktop Release &amp; Auto-Update Feed
              </h2>
              <p className="text-xs text-slate-400">
                Updates served live by {webBaseUrl}/api/desktop/version to every Electron client.
              </p>
            </div>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              initialConfig.source === "firestore"
                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                : "bg-slate-800 text-slate-300 border border-slate-700"
            }`}
          >
            Source: {initialConfig.source || "default"}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-xs">
            <span className="text-slate-300 font-medium">Minimum Shell Version</span>
            <input
              type="text"
              required
              value={minShellVersion}
              onChange={(e) => setMinShellVersion(e.target.value)}
              placeholder="0.1.0"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1.5 text-xs">
            <span className="text-slate-300 font-medium">Latest Shell Version</span>
            <input
              type="text"
              required
              value={latestShellVersion}
              onChange={(e) => setLatestShellVersion(e.target.value)}
              placeholder="0.1.3"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </label>
        </div>

        <label className="block space-y-1.5 text-xs">
          <span className="text-slate-300 font-medium">Release Notes (shown in Desktop prompt)</span>
          <input
            type="text"
            value={releaseNotes}
            onChange={(e) => setReleaseNotes(e.target.value)}
            placeholder="What's new in this release..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
          />
        </label>

        <label className="block space-y-1.5 text-xs">
          <span className="text-slate-300 font-medium">Direct Release .dmg URL</span>
          <input
            type="url"
            required
            value={downloadUrl}
            onChange={(e) => setDownloadUrl(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white focus:border-indigo-500 focus:outline-none"
          />
        </label>

        <label className="block space-y-1.5 text-xs">
          <span className="text-slate-300 font-medium">API Download Proxy URL</span>
          <input
            type="url"
            required
            value={apiDownloadUrl}
            onChange={(e) => setApiDownloadUrl(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white focus:border-indigo-500 focus:outline-none"
          />
        </label>

        {savedMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{savedMsg}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between pt-2">
          <span className="text-[11px] text-slate-500">
            {initialConfig.updatedAt
              ? `Last saved by ${initialConfig.updatedBy || "admin"} at ${new Date(initialConfig.updatedAt).toLocaleString()}`
              : "Using static defaults until saved once"}
          </span>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-400 disabled:opacity-50 transition"
          >
            <Save className="h-4 w-4" />
            {saving ? "Publishing..." : "Publish Release Config"}
          </button>
        </div>
      </form>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4 text-xs">
        <h3 className="text-sm font-semibold text-white">Connected Desktop Endpoints</h3>
        <div className="space-y-2.5">
          {[
            ["Live Version Feed", `${webBaseUrl}/api/desktop/version`],
            ["Signed .dmg Proxy", `${webBaseUrl}/api/desktop/download`],
            ["OTA Renderer Entry", `${webBaseUrl}/desktop/index.html`],
            ["Web Signup & Auto-Download", `${webBaseUrl}/auth`],
          ].map(([label, href]) => (
            <a
              key={href}
              href={href}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-slate-300 hover:border-indigo-500/40 hover:text-white transition"
            >
              <span className="truncate">{label}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            </a>
          ))}
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          UI changes deploy silently to every Electron client via OTA (`desktop/index.html`).
          Bump <strong>Latest Shell Version</strong> here whenever you publish a new `.dmg` to
          trigger the in-app <strong>Update Now</strong> prompt across installed apps.
        </p>
      </div>
    </div>
  );
}

