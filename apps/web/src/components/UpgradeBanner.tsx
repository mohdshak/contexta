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
      <div className="mx-auto max-w-3xl mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-sm text-emerald-900 shadow-sm">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
          <span>
            Payment complete! Your updated plan &amp; credits unlock automatically inside your Desktop
            app.
          </span>
        </div>
        <a
          href="contexta://billing?checkout=success"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Return to Desktop App
        </a>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 flex items-center gap-2.5 text-sm text-amber-900 shadow-sm">
      <XCircle className="h-5 w-5 text-amber-600 shrink-0" />
      <span>Checkout was cancelled. You can upgrade anytime inside the Contexta Desktop app.</span>
    </div>
  );
}

