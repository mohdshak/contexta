import { useState } from "react";
import { ExternalLink, LogIn, UserPlus } from "lucide-react";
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
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const configured = isFirebaseConfigured();

  async function handleSubmit() {
    if (!email.trim() || !password) return;
    if (mode === "signup") {
      if (password.length < 6) {
        setError("Password must be at least 6 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    }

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
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-800">
          Firebase environment keys are not configured.
        </div>
      )}

      <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => {
            setMode("signin");
            setError(null);
          }}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition ${
            mode === "signin"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <LogIn className="h-3 w-3" />
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("signup");
            setError(null);
          }}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition ${
            mode === "signup"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <UserPlus className="h-3 w-3" />
          Register
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
        className="space-y-2"
      >
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
        />
        <input
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={mode === "signup" ? "Password (min 6 chars)" : "Password"}
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
        />
        {mode === "signup" && (
          <input
            type="password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm password"
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
          />
        )}
        <button
          type="submit"
          disabled={
            busy ||
            !configured ||
            !email.trim() ||
            !password ||
            (mode === "signup" && !confirmPassword)
          }
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-45 transition shadow-sm"
        >
          {mode === "signup" ? (
            <>
              <UserPlus className="h-3.5 w-3.5" />
              {busy ? "Creating account..." : "Create Account"}
            </>
          ) : (
            <>
              <LogIn className="h-3.5 w-3.5" />
              {busy ? "Signing in..." : "Sign In"}
            </>
          )}
        </button>
      </form>

      <div className="flex items-center gap-2 text-[10px] text-slate-400">
        <div className="h-px flex-1 bg-slate-200" />
        <span>or</span>
        <div className="h-px flex-1 bg-slate-200" />
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => void window.contexta.openExternal(`${API_BASE_URL}/auth/desktop`)}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        Continue with Google (Browser)
      </button>

      {error && <p className="text-[11px] text-rose-600 leading-snug">{error}</p>}
    </div>
  );
}

