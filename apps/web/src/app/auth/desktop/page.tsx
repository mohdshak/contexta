"use client";

import { useState } from "react";
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
} from "firebase/auth";
import { getFirebaseClientAuth, isFirebaseClientConfigured } from "@/lib/firebase-client";

export default function DesktopAuthPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handoffToDesktop(idToken: string) {
    setStatus("Generating desktop handoff token...");
    const res = await fetch("/api/auth/desktop-token", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      throw new Error(
        errData.message ||
          errData.error ||
          `Failed to mint desktop authentication token (HTTP ${res.status}).`
      );
    }
    const data = (await res.json()) as { customToken: string };
    setStatus("Opening Contexta Desktop app...");
    window.location.href = `contexta://auth?customToken=${encodeURIComponent(data.customToken)}`;
  }

  async function handleGoogleSignIn() {
    setError(null);
    setBusy(true);
    try {
      const auth = getFirebaseClientAuth();
      const cred = await signInWithPopup(auth, new GoogleAuthProvider());
      const idToken = await cred.user.getIdToken();
      await handoffToDesktop(idToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailAuth(mode: "signin" | "signup") {
    setError(null);
    setBusy(true);
    try {
      const auth = getFirebaseClientAuth();
      const cred =
        mode === "signup"
          ? await createUserWithEmailAndPassword(auth, email, password)
          : await signInWithEmailAndPassword(auth, email, password);
      const idToken = await cred.user.getIdToken();
      await handoffToDesktop(idToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  const configured = isFirebaseClientConfigured();

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-5">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-white">Connect Contexta Desktop</h1>
          <p className="text-sm text-slate-400">
            Sign in to link your account with the floating Electron assistant via{" "}
            <code>contexta://</code>.
          </p>
        </div>

        {!configured && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            Firebase Client SDK environment variables are not set yet. Populate{" "}
            <code>apps/web/.env.local</code> to enable sign-in.
          </div>
        )}

        <button
          type="button"
          disabled={busy || !configured}
          onClick={handleGoogleSignIn}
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
              onClick={() => handleEmailAuth("signin")}
              className="flex-1 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50 transition"
            >
              Sign In
            </button>
            <button
              type="button"
              disabled={busy || !configured || !email || !password}
              onClick={() => handleEmailAuth("signup")}
              className="flex-1 rounded-xl border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition"
            >
              Sign Up
            </button>
          </div>
        </div>

        {status && <p className="text-xs text-indigo-300">{status}</p>}
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    </main>
  );
}

