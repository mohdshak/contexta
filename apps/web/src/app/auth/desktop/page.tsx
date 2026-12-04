"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { Timestamp, doc, onSnapshot } from "firebase/firestore";
import { ArrowLeft, CheckCircle2, ExternalLink, LogOut } from "lucide-react";
import {
  getFirebaseClientAuth,
  getFirebaseClientDb,
  isFirebaseClientConfigured,
} from "@/lib/firebase-client";

function extractMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (
    ts &&
    typeof ts === "object" &&
    "toMillis" in ts &&
    typeof (ts as { toMillis: unknown }).toMillis === "function"
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export default function DesktopAuthPage() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(() => !isFirebaseClientConfigured());
  const [desktopFlag, setDesktopFlag] = useState(false);
  const [desktopLastSeenMs, setDesktopLastSeenMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const configured = isFirebaseClientConfigured();

  useEffect(() => {
    if (!configured) return;
    const auth = getFirebaseClientAuth();
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
  }, [configured]);

  useEffect(() => {
    if (!configured || !user?.uid) return;
    const db = getFirebaseClientDb();
    return onSnapshot(doc(db, "settings", user.uid), (snap) => {
      const data = snap.data();
      if (!data) return;
      setDesktopFlag(Boolean(data.desktopConnected));
      setDesktopLastSeenMs(extractMillis(data.desktopLastSeenAt));
      setNowMs(Date.now());
    });
  }, [configured, user?.uid]);

  const isDesktopConnected =
    desktopFlag && desktopLastSeenMs > 0 && nowMs - desktopLastSeenMs < 5 * 60 * 1000;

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

  async function handleLinkCurrentUser() {
    if (!user) return;
    setError(null);
    setBusy(true);
    try {
      const idToken = await user.getIdToken(true);
      await handoffToDesktop(idToken);
    } catch (err) {
      setStatus(null);
      setError(err instanceof Error ? err.message : "Failed to connect desktop app.");
    } finally {
      setBusy(false);
    }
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
      setStatus(null);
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
      setStatus(null);
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/75 p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </Link>
          {isDesktopConnected && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Desktop Connected
            </span>
          )}
        </div>

        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-white">Connect Contexta Desktop</h1>
          <p className="text-sm text-slate-400">
            Link your account with the floating Electron assistant via{" "}
            <code>contexta://</code>.
          </p>
        </div>

        {!configured && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            Firebase Client SDK environment variables are not set yet. Populate{" "}
            <code>apps/web/.env.local</code> to enable sign-in.
          </div>
        )}

        {!authReady ? (
          <div className="py-4 text-sm text-slate-400">Checking session...</div>
        ) : user ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                Signed in on web
              </div>
              <div className="text-sm text-white font-medium">{user.email}</div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleLinkCurrentUser()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50 transition"
            >
              <ExternalLink className="h-4 w-4" />
              {isDesktopConnected ? "Reconnect Contexta Desktop" : "Link Contexta Desktop"}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void signOut(getFirebaseClientAuth())}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out / Switch account
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              disabled={busy || !configured}
              onClick={() => void handleGoogleSignIn()}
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
                  onClick={() => void handleEmailAuth("signin")}
                  className="flex-1 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50 transition"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  disabled={busy || !configured || !email || !password}
                  onClick={() => void handleEmailAuth("signup")}
                  className="flex-1 rounded-xl border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition"
                >
                  Sign Up
                </button>
              </div>
            </div>
          </>
        )}

        {status && <p className="text-xs text-indigo-300">{status}</p>}
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    </main>
  );
}
