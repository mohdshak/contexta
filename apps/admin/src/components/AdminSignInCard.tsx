"use client";

import { useState } from "react";
import {
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { LogIn, LogOut, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  getFirebaseClientAuth,
  isFirebaseClientConfigured,
} from "@/lib/firebase-client";

interface AdminSignInCardProps {
  currentUser: User | null;
  accessDeniedMessage: string | null;
}

export function AdminSignInCard({
  currentUser,
  accessDeniedMessage,
}: AdminSignInCardProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const configured = isFirebaseClientConfigured();

  async function handleGoogle() {
    setError(null);
    setBusy(true);
    try {
      const auth = getFirebaseClientAuth();
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const auth = getFirebaseClientAuth();
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    await signOut(getFirebaseClientAuth());
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-[#07090f]">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900/75 p-7 shadow-2xl space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 border border-indigo-400/30">
            <ShieldCheck className="h-6 w-6 text-indigo-400" />
          </div>
          <h1 className="text-xl font-semibold text-white">Contexta Super Admin</h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            Restricted control plane for Contexta Web, Desktop clients, Firebase, Stripe, and
            Gemini AI.
          </p>
        </div>

        {!configured && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            Firebase Client env variables are missing (`NEXT_PUBLIC_FIREBASE_*`).
          </div>
        )}

        {currentUser && accessDeniedMessage ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-2 text-xs text-rose-200">
              <div className="flex items-center gap-2 font-semibold text-rose-300">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                Access Denied
              </div>
              <p>{accessDeniedMessage}</p>
              <p className="text-[11px] text-slate-400">
                Signed in as: <span className="text-white">{currentUser.email || currentUser.uid}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 transition"
            >
              <LogOut className="h-4 w-4" />
              Sign Out &amp; Switch Account
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <button
              type="button"
              disabled={busy || !configured}
              onClick={() => void handleGoogle()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-slate-200 disabled:opacity-50 transition"
            >
              Continue with Google
            </button>

            <div className="flex items-center gap-3 text-xs text-slate-500">
              <div className="h-px flex-1 bg-slate-800" />
              <span>or admin email</span>
              <div className="h-px flex-1 bg-slate-800" />
            </div>

            <form onSubmit={(e) => void handleEmailSignIn(e)} className="space-y-3">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Admin email address"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !configured}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-400 disabled:opacity-50 transition"
              >
                <LogIn className="h-4 w-4" />
                {busy ? "Verifying..." : "Sign In to Console"}
              </button>
            </form>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

