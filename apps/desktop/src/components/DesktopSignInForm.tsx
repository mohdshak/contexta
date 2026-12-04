import { useState } from "react";
import { ExternalLink, LogIn } from "lucide-react";
import { API_BASE_URL } from "../lib/api";
import {
  isFirebaseConfigured,
  signInDesktopWithEmail,
  signUpDesktopWithEmail,
} from "../lib/firebase";

interface DesktopSignInFormProps {
  compact?: boolean;
  onSuccess?: () => void;
}

export function DesktopSignInForm({ compact = false, onSuccess }: DesktopSignInFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const configured = isFirebaseConfigured();

  async function handleSubmit(mode: "signin" | "signup") {
    if (!email.trim() || !password) return;
    setError(null);
    setBusy(true);
    try {
      if (mode === "signup") {
        await signUpDesktopWithEmail(email, password);
      } else {
        await signInDesktopWithEmail(email, password);
      }
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={compact ? "space-y-2.5" : "space-y-3.5 text-left"}>
      {!configured && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
          Firebase environment keys are not configured.
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit("signin");
        }}
        className="space-y-2"
      >
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400"
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400"
        />
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={busy || !configured || !email.trim() || !password}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-45 transition"
          >
            <LogIn className="h-3.5 w-3.5" />
            {busy ? "Signing in..." : "Sign In"}
          </button>
          <button
            type="button"
            disabled={busy || !configured || !email.trim() || !password}
            onClick={() => void handleSubmit("signup")}
            className="flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-45 transition"
          >
            Sign Up
          </button>
        </div>
      </form>

      <div className="flex items-center gap-2 text-[10px] text-slate-500">
        <div className="h-px flex-1 bg-white/10" />
        <span>or</span>
        <div className="h-px flex-1 bg-white/10" />
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => void window.contexta.openExternal(`${API_BASE_URL}/auth/desktop`)}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 transition"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        Continue with Google (Browser)
      </button>

      {error && <p className="text-[11px] text-rose-400 leading-snug">{error}</p>}
    </div>
  );
}

