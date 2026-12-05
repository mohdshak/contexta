import { Suspense } from "react";
import Link from "next/link";
import {
  Check,
  Crop,
  Crown,
  Download,
  Globe,
  Layers,
  LogIn,
  Maximize2,
  MessageSquare,
  Sparkles,
  Type as TypeIcon,
  UserPlus,
} from "lucide-react";
import { UpgradeBanner } from "@/components/UpgradeBanner";
import { MAC_DMG_FILENAME, MAC_DMG_URL, RELEASES_URL } from "@/lib/downloads";

const CAPTURE_MODES = [
  {
    icon: TypeIcon,
    title: "Selected Text",
    shortcut: "Cmd/Ctrl+Shift+Space",
    description:
      "Highlight text in any app and trigger Contexta. It copies non-destructively, restores your clipboard, and expands the underlying meaning.",
    accent: "text-sky-400 bg-sky-500/10 border-sky-500/20",
  },
  {
    icon: Globe,
    title: "URL / Web Link",
    shortcut: "Auto-detected or Pasted",
    description:
      "Analyzes public web pages and PDFs directly with Gemini URL Context—and falls back to one-click region capture for login-walled pages.",
    accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
  },
  {
    icon: Crop,
    title: "Region Crop",
    shortcut: "Interactive Crosshair",
    description:
      "Drag a box over charts, pricing tables, UI flows, or code snippets. Client-side JPEG compression keeps payloads fast and crisp.",
    accent: "text-indigo-400 bg-indigo-500/10 border-indigo-500/20",
  },
  {
    icon: Maximize2,
    title: "Full Screen",
    shortcut: "One-Click Display Capture",
    description:
      "Capture your entire active display or window in one click to synthesize context across multiple panels at once.",
    accent: "text-purple-400 bg-purple-500/10 border-purple-500/20",
  },
];

const PERSONAS = [
  {
    name: "Strategist",
    detail: "Distills trade-offs, market implications, hidden assumptions, and concrete next moves.",
  },
  {
    name: "Builder / Dev",
    detail: "Breaks down architecture, APIs, implementation mechanics, and technical edge cases.",
  },
  {
    name: "ELI5",
    detail: "Translates dense jargon into crystal-clear plain English with everyday analogies.",
  },
  {
    name: "Custom Prompt",
    detail: "Author your own persistent system instructions inside the Desktop Studio (Pro).",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#07090f] text-slate-100 selection:bg-indigo-500/30">
      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#07090f]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5 text-lg font-semibold text-white">
            <span className="h-3 w-3 rounded-full bg-gradient-to-tr from-indigo-500 to-cyan-400 shadow-[0_0_12px_rgba(99,102,241,0.85)]" />
            Contexta
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm text-slate-300">
            <a href="#modes" className="hover:text-white transition">
              Capture Modes
            </a>
            <a href="#personas" className="hover:text-white transition">
              Personas
            </a>
            <a href="#pricing" className="hover:text-white transition">
              Pricing
            </a>
            <Link href="/billing" className="hover:text-white transition">
              Billing &amp; Credits
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/auth?mode=signin"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign In
            </Link>
            <Link
              href="/auth?mode=signup"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-400 transition"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Get Started
            </Link>
            <a
              href={MAC_DMG_URL}
              download={MAC_DMG_FILENAME}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-3.5 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-500/20 transition"
            >
              <Download className="h-3.5 w-3.5" />
              Download .dmg
            </a>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section id="download" className="relative overflow-hidden px-6 pt-16 pb-24">
        <div className="pointer-events-none absolute inset-x-0 -top-40 mx-auto h-96 max-w-3xl rounded-full bg-indigo-600/20 blur-[120px]" />

        <div className="relative mx-auto max-w-5xl text-center space-y-7">
          <Suspense fallback={null}>
            <UpgradeBanner />
          </Suspense>

          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-4 py-1.5 text-xs font-medium text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            All-in-One Desktop Assistant · Powered by Gemini Flash &amp; Stripe
          </div>

          <h1 className="text-4xl sm:text-6xl font-semibold tracking-tight text-white leading-[1.08]">
            Click anywhere on your screen.{" "}
            <span className="bg-gradient-to-r from-indigo-400 via-sky-300 to-cyan-300 bg-clip-text text-transparent">
              Understand everything.
            </span>
          </h1>

          <p className="mx-auto max-w-2xl text-base sm:text-lg text-slate-300 leading-relaxed">
            An always-on-top floating capture pill plus a full native Desktop Workspace for
            searchable history, custom AI personas, and multi-turn Q&amp;A—all inside one app.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href="/auth?mode=signup"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-slate-200 transition shadow-lg"
            >
              <UserPlus className="h-4 w-4" />
              Create Account &amp; Download
            </Link>
            <Link
              href="/auth?mode=signin"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/80 px-5 py-3 text-sm font-medium text-slate-100 hover:bg-slate-800 transition"
            >
              <LogIn className="h-4 w-4" />
              Sign In
            </Link>
            <a
              href={MAC_DMG_URL}
              download={MAC_DMG_FILENAME}
              className="inline-flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-5 py-3 text-sm font-medium text-indigo-200 hover:bg-indigo-500/20 transition"
            >
              <Download className="h-4 w-4" />
              macOS (.dmg)
            </a>
            <a
              href={RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3 text-sm font-medium text-slate-300 hover:bg-slate-800 transition"
            >
              Windows (.exe)
            </a>
          </div>

          {/* Floating Pill Preview */}
          <div className="mx-auto mt-14 max-w-2xl rounded-3xl border border-white/10 bg-slate-900/60 backdrop-blur-2xl p-6 text-left shadow-2xl space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-slate-950 px-3.5 py-1.5 text-xs text-slate-200">
                <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-tr from-indigo-500 to-cyan-400" />
                <span className="font-medium text-white">Understand</span>
                <span className="text-slate-600">|</span>
                <span className="text-slate-400">Cmd+Shift+Space</span>
              </div>
              <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
                Strategist Persona
              </span>
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-4 space-y-2">
              <div className="text-xs font-medium text-indigo-300 flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5" />
                Expanded Context
              </div>
              <p className="text-sm text-slate-300 leading-relaxed">
                Captured pricing table shows usage-based overage fees kicking in after 10k seats.
                Switching to annual billing lowers effective CAC payback by ~18%.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                "Compare annual vs. monthly total cost",
                "Spot hidden overage clauses",
                "Draft negotiation talking points",
              ].map((q) => (
                <span
                  key={q}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200"
                >
                  <MessageSquare className="h-3 w-3 text-indigo-400" />
                  {q}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 4 Capture Modes */}
      <section id="modes" className="mx-auto max-w-6xl px-6 py-20 border-t border-white/10">
        <div className="max-w-2xl space-y-2 mb-12">
          <h2 className="text-2xl sm:text-3xl font-semibold text-white">
            Four capture modes. One floating hotkey.
          </h2>
          <p className="text-slate-400">
            Contexta automatically routes selected text, links, cropped regions, or full screens
            into structured Gemini analysis—saved straight to your Desktop Workspace.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          {CAPTURE_MODES.map((mode) => {
            const Icon = mode.icon;
            return (
              <div
                key={mode.title}
                className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${mode.accent}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="rounded-full border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-400">
                    {mode.shortcut}
                  </span>
                </div>
                <h3 className="text-lg font-semibold text-white">{mode.title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{mode.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Personas */}
      <section id="personas" className="mx-auto max-w-6xl px-6 py-20 border-t border-white/10">
        <div className="max-w-2xl space-y-2 mb-12">
          <h2 className="text-2xl sm:text-3xl font-semibold text-white">
            Switch lenses without re-capturing.
          </h2>
          <p className="text-slate-400">
            Re-run any active capture under a different persona directly from the floating pill or
            Desktop Studio.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PERSONAS.map((persona) => (
            <div
              key={persona.name}
              className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 space-y-2"
            >
              <h3 className="text-base font-semibold text-white">{persona.name}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{persona.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="mx-auto max-w-6xl px-6 py-20 border-t border-white/10">
        <div className="text-center max-w-2xl mx-auto space-y-2 mb-12">
          <h2 className="text-2xl sm:text-3xl font-semibold text-white">
            Flexible Subscriptions + Non-Expiring Credit Top-Ups
          </h2>
          <p className="text-slate-400 text-sm">
            Start with 15 free monthly credits, scale across Plus, Pro, and Max tiers with faster
            Gemini Flash models, and stack top-up credit packs anytime.
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          {[
            {
              name: "Free",
              price: "$0",
              cadence: "/ forever",
              credits: "15 credits / mo",
              model: "Gemini 3.5 Flash Lite",
              features: [
                "All 4 capture modes",
                "Strategist, Builder & ELI5",
                "Buy top-up packs anytime",
              ],
              cta: "Create Free Account",
              href: "/auth?mode=signup",
              highlight: false,
            },
            {
              name: "Plus",
              price: "$9",
              cadence: "/ month",
              credits: "300 credits / mo",
              model: "Gemini 3.5 Flash Lite",
              features: [
                "Custom Studio prompts",
                "Context-Aware AI Actions",
                "Insert straight into active app",
              ],
              cta: "Choose Plus",
              href: "/billing",
              highlight: false,
            },
            {
              name: "Pro",
              price: "$19",
              cadence: "/ month",
              credits: "1,200 credits / mo",
              model: "Gemini 3.5 Flash",
              features: [
                "Upgraded Gemini 3.5 Flash",
                "Custom prompts & full archive",
                "Priority fallback routing",
              ],
              cta: "Upgrade to Pro",
              href: "/billing",
              highlight: true,
            },
            {
              name: "Max",
              price: "$39",
              cadence: "/ month",
              credits: "3,500 credits / mo",
              model: "Gemini 3.8 Flash",
              features: [
                "Flagship Gemini 3.8 Flash",
                "Built for heavy screen workflows",
                "Top credit allowance",
              ],
              cta: "Go Max",
              href: "/billing",
              highlight: false,
            },
          ].map((tier) => (
            <div
              key={tier.name}
              className={`rounded-2xl border p-6 flex flex-col justify-between space-y-5 ${
                tier.highlight
                  ? "border-indigo-500/60 bg-gradient-to-b from-indigo-950/50 to-slate-900/80 shadow-2xl"
                  : "border-slate-800 bg-slate-900/50"
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-white flex items-center gap-1.5">
                    {tier.name}
                    {tier.highlight && <Crown className="h-4 w-4 text-amber-400" />}
                  </h3>
                  <span className="text-[11px] text-indigo-300 font-medium">{tier.model}</span>
                </div>
                <div className="text-3xl font-semibold text-white">
                  {tier.price} <span className="text-xs font-normal text-slate-400">{tier.cadence}</span>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-slate-200">
                  {tier.credits}
                </div>
                <ul className="space-y-2 text-xs text-slate-300">
                  {tier.features.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check className="h-3.5 w-3.5 text-indigo-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                href={tier.href}
                className={`block text-center rounded-xl px-4 py-2 text-xs font-semibold transition ${
                  tier.highlight
                    ? "bg-indigo-500 text-white hover:bg-indigo-400"
                    : "border border-slate-700 text-white hover:bg-slate-800"
                }`}
              >
                {tier.cta}
              </Link>
            </div>
          ))}
        </div>

        <div className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-white">
              Need extra headroom? Add-on credit packs never expire.
            </div>
            <div className="text-xs text-slate-400">
              100 credits ($5) · 500 credits ($19) · 1,500 credits ($49) · Text/Chat = 1 cr · URL/Crop = 2 cr · Full Screen = 3 cr
            </div>
          </div>
          <Link
            href="/billing"
            className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
          >
            Open Billing &amp; Credit Top-Ups
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 px-6 py-10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Contexta — Click anywhere on your screen. Understand everything.</span>
          <div className="flex items-center gap-5">
            <a
              href="https://github.com/mohdshak/contexta"
              target="_blank"
              rel="noreferrer"
              className="hover:text-slate-300 transition"
            >
              GitHub
            </a>
            <a href="#download" className="hover:text-slate-300 transition">
              Download
            </a>
            <Link href="/billing" className="hover:text-slate-300 transition">
              Billing
            </Link>
            <Link href="/auth?mode=signup" className="hover:text-slate-300 transition">
              Sign Up
            </Link>
            <Link href="/auth?mode=signin" className="hover:text-slate-300 transition">
              Sign In
            </Link>
            <Link href="/auth/desktop" className="hover:text-slate-300 transition">
              Desktop Link
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
