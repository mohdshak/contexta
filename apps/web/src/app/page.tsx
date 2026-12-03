import Link from "next/link";

export default function HomePage() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 py-20 bg-gradient-to-b from-[#07090f] via-[#0b1020] to-[#07090f]">
      <div className="max-w-3xl text-center space-y-6">
        <span className="inline-flex items-center rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-1 text-xs font-medium text-indigo-300">
          Contexta — Desktop AI Assistant
        </span>
        <h1 className="text-4xl sm:text-6xl font-semibold tracking-tight text-white">
          Click anywhere on your screen.{" "}
          <span className="text-indigo-400">Understand everything.</span>
        </h1>
        <p className="text-base sm:text-lg text-slate-300 max-w-2xl mx-auto">
          Capture selected text, URLs, cropped UI regions, or full screens from any app.
          Get instant structured explanations, suggested questions, and follow-up Q&amp;A.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-4 pt-4">
          <Link
            href="/dashboard"
            className="rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-400 transition"
          >
            Open Dashboard
          </Link>
          <Link
            href="/auth/desktop"
            className="rounded-xl border border-slate-700 bg-slate-900/70 px-5 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 transition"
          >
            Connect Desktop App
          </Link>
        </div>
      </div>
    </main>
  );
}

