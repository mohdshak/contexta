import Link from "next/link";

export default function DashboardPage() {
  return (
    <main className="min-h-screen px-6 py-12 max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Contexta Dashboard</h1>
          <p className="text-sm text-slate-400">
            Searchable capture history, custom personas, and Contexta Pro billing (Phase 4).
          </p>
        </div>
        <Link
          href="/"
          className="rounded-lg border border-slate-700 px-3.5 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
        >
          Back Home
        </Link>
      </div>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 text-sm text-slate-300">
        Backend API routes (<code>/api/analyze</code>, <code>/api/chat</code>,{" "}
        <code>/api/stripe/checkout</code>, <code>/api/stripe/webhook</code>) are ready.
      </div>
    </main>
  );
}

