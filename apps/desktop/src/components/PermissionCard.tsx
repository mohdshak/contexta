import { CheckCircle2, RefreshCw, ShieldAlert, X } from "lucide-react";
import type { PermissionStatus } from "../types";

interface PermissionCardProps {
  permissions: PermissionStatus;
  onRecheck: () => void;
  onClose: () => void;
}

export function PermissionCard({ permissions, onRecheck, onClose }: PermissionCardProps) {
  const screenGranted = permissions.screen === "granted";
  const accessibilityGranted = permissions.accessibility;

  return (
    <div className="no-drag w-full rounded-2xl border border-slate-200 bg-white/95 backdrop-blur-2xl p-4 text-slate-900 shadow-2xl space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-500 shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">macOS Permissions Setup</h2>
            <p className="text-[11px] text-slate-500">
              Enable Screen Recording &amp; Accessibility for full one-click capture.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
          aria-label="Close permissions card"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-900">
              {screenGranted ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <span className="h-2 w-2 rounded-full bg-amber-500" />
              )}
              Screen Recording
            </div>
            <p className="text-[11px] text-slate-500">
              Status: <span className="text-slate-700 font-medium">{permissions.screen}</span>
              {!screenGranted && " (during dev, grant to Terminal / IDE)"}
            </p>
          </div>
          {!screenGranted && (
            <button
              type="button"
              onClick={() => void window.contexta.openPermissionSettings("screen")}
              className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-indigo-500 transition"
            >
              Open Settings
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-900">
              {accessibilityGranted ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <span className="h-2 w-2 rounded-full bg-amber-500" />
              )}
              Accessibility (Auto-Detect)
            </div>
            <p className="text-[11px] text-slate-500">
              {accessibilityGranted
                ? "Enabled — detects clicked text, URLs, highlights, and clicked images automatically."
                : "Required for auto-detecting clicks & text selections. After updating Contexta, remove (-) and re-add Contexta if already listed."}
            </p>
          </div>
          {!accessibilityGranted && (
            <button
              type="button"
              onClick={() => void window.contexta.openPermissionSettings("accessibility")}
              className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition"
            >
              Open Settings
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onRecheck}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Re-check
        </button>
      </div>
    </div>
  );
}

