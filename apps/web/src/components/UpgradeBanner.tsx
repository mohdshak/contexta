"use client";

import { useSearchParams } from "next/navigation";
import { CheckCircle2, ExternalLink, XCircle } from "lucide-react";

export function UpgradeBanner() {
  const searchParams = useSearchParams();
  const upgrade = searchParams.get("upgrade");

  if (upgrade !== "success" && upgrade !== "cancelled") {
    return null;
  }

  if (upgrade === "success") {
    return (
      <div className="mx-auto max-w-3xl mb-6 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-sm text-emerald-100">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
          <span>
            Payment complete! Your updated plan &amp; credits unlock automatically inside your Desktop
            app.
          </span>
        </div>
        <a
          href="contexta://billing?checkout=success"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Return to Desktop App
        </a>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl mb-6 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 flex items-center gap-2.5 text-sm text-amber-100">
      <XCircle className="h-5 w-5 text-amber-400 shrink-0" />
      <span>Checkout was cancelled. You can upgrade anytime inside the Contexta Desktop app.</span>
    </div>
  );
}

