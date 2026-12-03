"use client";

import { useState } from "react";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { Sparkles } from "lucide-react";
import { getFirebaseClientAuth, isFirebaseClientConfigured } from "@/lib/firebase-client";

export function DashboardAuthGate() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  async function handleEmail(mode: "signin" | "signup") {
    setError(null);
    setBusy(true);
    try {
      const auth = getFirebaseClientAuth();
      if (mode === "signup") {
        await createUserWithEmailAndPassword(auth, email, password);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-[75vh] flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/75 backdrop-blur-xl p-6 space-y-5 shadow-2xl">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            Contexta Dashboard
          </div>
          <h1 className="text-xl font-semibold text-white">Sign in to your workspace</h1>
          <p className="text-sm text-slate-400">
            Browse searchable captures, customize AI personas, and manage Contexta Pro.
          </p>
        </div>

        {!configured && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            Firebase Client SDK environment variables are not configured yet. Add{" "}
            <code>NEXT_PUBLIC_FIREBASE_*</code> in <code>apps/web/.env.local</code>.
          </div>
        )}

        <button
          type="button"
          disabled={busy || !configured}
          onClick={() => void handleGoogle()}
          className="w-full rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 hover:bg-slate-200 disabled:opacity-50 transition"
        >
          Continue with Google
        </button>

        <div className="space-y-3 border-t border-slate-800 pt-4">
          <input
            type="email"
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || !configured || !email || !password}
              onClick={() => void handleEmail("signin")}
              className="flex-1 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50 transition"
            >
              Sign In
            </button>
            <button
              type="button"
              disabled={busy || !configured || !email || !password}
              onClick={() => void handleEmail("signup")}
              className="flex-1 rounded-xl border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition"
            >
              Sign Up
            </button>
          </div>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    </div>
  );
}

