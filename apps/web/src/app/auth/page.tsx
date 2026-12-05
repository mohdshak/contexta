"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  LogIn,
  LogOut,
  Terminal,
  UserPlus,
} from "lucide-react";
import {
  MAC_DMG_FILENAME,
  MAC_DMG_URL,
  RELEASES_URL,
  getRecommendedInstaller,
  triggerInstallerDownload,
  type InstallerTarget,
} from "@/lib/downloads";
import {
  getFirebaseClientAuth,
  isFirebaseClientConfigured,
} from "@/lib/firebase-client";

type AuthMode = "signup" | "signin";

function AuthPageInner() {
  const searchParams = useSearchParams();
  const initialMode: AuthMode =
    searchParams.get("mode") === "signin" ? "signin" : "signup";

  return <AuthFlowCard key={initialMode} initialMode={initialMode} />;
}

function AuthFlowCard({ initialMode }: { initialMode: AuthMode }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(() => !isFirebaseClientConfigured());

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [autoDownloadedTarget, setAutoDownloadedTarget] =
    useState<InstallerTarget | null>(null);
  const [justSignedUp, setJustSignedUp] = useState(false);

  const configured = isFirebaseClientConfigured();

  useEffect(() => {
    if (!configured) return;
    const auth = getFirebaseClientAuth();
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
  }, [configured]);

  async function ensureUserInitialized(idToken: string) {
    const res = await fetch("/api/auth/ensure-user", {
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
          `Failed to initialize account (HTTP ${res.status}).`
      );
    }
  }

  function startPostSignupDownload() {
    const target = getRecommendedInstaller();
    setJustSignedUp(true);
    setAutoDownloadedTarget(target);
    triggerInstallerDownload(target);
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!configured) {
      setError("Firebase Client SDK is not configured on this deployment.");
      return;
    }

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

    setBusy(true);
    setError(null);
    setStatus(mode === "signup" ? "Creating your Contexta account..." : "Signing in...");

    try {
      const auth = getFirebaseClientAuth();
      const cred =
        mode === "signup"
          ? await createUserWithEmailAndPassword(auth, email.trim(), password)
          : await signInWithEmailAndPassword(auth, email.trim(), password);

      const idToken = await cred.user.getIdToken();
      await ensureUserInitialized(idToken);

      if (mode === "signup") {
        startPostSignupDownload();
        setStatus("Account created! Your Contexta installer download has started.");
      } else {
        setJustSignedUp(false);
        setStatus("Signed in! Download the desktop app or sign in directly inside Contexta.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleAuth() {
    if (!configured) {
      setError("Firebase Client SDK is not configured on this deployment.");
      return;
    }

    setBusy(true);
    setError(null);
    setStatus("Connecting with Google...");

    try {
      const auth = getFirebaseClientAuth();
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(auth, provider);
      const isNewUser =
        Boolean(getAdditionalUserInfo(cred)?.isNewUser) || mode === "signup";

      const idToken = await cred.user.getIdToken();
      await ensureUserInitialized(idToken);

      if (isNewUser) {
        startPostSignupDownload();
        setStatus("Account ready! Your Contexta installer download has started.");
      } else {
        setJustSignedUp(false);
        setStatus("Signed in with Google! You can launch or download Contexta Desktop below.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenDesktopApp() {
    if (!user) return;
    setBusy(true);
    setError(null);
    setStatus("Preparing desktop sign-in handoff...");
    try {
      const idToken = await user.getIdToken();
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
          errData.message || errData.error || `Failed to mint desktop token (HTTP ${res.status}).`
        );
      }
      const data = (await res.json()) as { customToken: string };
      window.location.href = `contexta://auth?customToken=${encodeURIComponent(data.customToken)}`;
      setStatus("Opening Contexta Desktop... approve any browser prompt to finish signing in.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open Contexta Desktop.");
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    if (!configured) return;
    await signOut(getFirebaseClientAuth());
    setJustSignedUp(false);
    setAutoDownloadedTarget(null);
    setStatus(null);
    setError(null);
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 hover:text-slate-900 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Contexta
          </Link>
          <a
            href={MAC_DMG_URL}
            download={MAC_DMG_FILENAME}
            className="inline-flex items-center gap-1 hover:text-indigo-600 transition"
          >
            <Download className="h-3.5 w-3.5" />
            Direct .dmg
          </a>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xl space-y-5">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 border border-indigo-200">
              <div className="h-3.5 w-3.5 rounded-full bg-indigo-600 shadow-[0_0_10px_rgba(79,70,229,0.5)]" />
            </div>
            <h1 className="text-xl font-semibold text-slate-900">
              {user
                ? justSignedUp
                  ? "Welcome to Contexta"
                  : "Contexta Account Ready"
                : mode === "signup"
                  ? "Create your Contexta account"
                  : "Sign in to Contexta"}
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed">
              {user
                ? "Install the desktop app if you haven't yet, then sign in directly inside Contexta or click below to link."
                : mode === "signup"
                  ? "First-time signup automatically starts downloading the Contexta desktop installer."
                  : "Sign in to link your desktop app or download the latest Contexta installer."}
            </p>
          </div>

          {!configured && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              Firebase environment variables are missing in this environment.
            </div>
          )}

          {!authReady ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Checking account session...
            </div>
          ) : user ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 flex items-center gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-wider text-emerald-700 font-medium">
                    Signed in as
                  </p>
                  <p className="text-sm font-medium text-slate-900 truncate">
                    {user.email || user.displayName || user.uid}
                  </p>
                </div>
              </div>

              {justSignedUp && autoDownloadedTarget && (
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-2.5 text-xs">
                  <div className="flex items-center gap-2 font-medium text-indigo-800">
                    <Download className="h-4 w-4 text-indigo-600 shrink-0" />
                    <span>
                      {autoDownloadedTarget.isDirectFile
                        ? `Downloading ${autoDownloadedTarget.filename}`
                        : "Desktop installer page opened"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Once downloaded, open the installer and drag Contexta to Applications. If
                    macOS shows a warning on first launch, run this in Terminal:
                  </p>
                  <div className="rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-2 font-mono text-[11px] text-indigo-700 flex items-center gap-2 overflow-x-auto">
                    <Terminal className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    <code>xattr -cr /Applications/Contexta.app</code>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Then open Contexta and sign in directly in the app — or click{" "}
                    <span className="text-slate-800 font-medium">Link Installed Desktop App</span>{" "}
                    below.
                  </p>
                </div>
              )}

              <div className="space-y-2.5">
                <a
                  href={MAC_DMG_URL}
                  download={MAC_DMG_FILENAME}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition"
                >
                  <Download className="h-4 w-4" />
                  Download for macOS (.dmg)
                </a>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOpenDesktopApp()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition"
                >
                  <ExternalLink className="h-4 w-4" />
                  Link Installed Desktop App
                </button>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <a
                    href={RELEASES_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-slate-500 hover:text-slate-800 transition"
                  >
                    All macOS releases
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-900 transition"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Explicit Sign Up / Sign In Tab Switcher */}
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setError(null);
                    setStatus(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
                    mode === "signup"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setError(null);
                    setStatus(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
                    mode === "signin"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </button>
              </div>

              <button
                type="button"
                disabled={busy || !configured}
                onClick={() => void handleGoogleAuth()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 shadow-sm transition"
              >
                {mode === "signup" ? "Sign up with Google" : "Continue with Google"}
              </button>

              <div className="flex items-center gap-3 text-xs text-slate-400">
                <div className="h-px flex-1 bg-slate-200" />
                <span>or with email</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "signup" ? "Password (min 6 characters)" : "Password"}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                {mode === "signup" && (
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                )}

                <button
                  type="submit"
                  disabled={busy || !configured}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 shadow-sm transition"
                >
                  {mode === "signup" ? (
                    <>
                      <UserPlus className="h-4 w-4" />
                      {busy ? "Creating account..." : "Create Account & Download App"}
                    </>
                  ) : (
                    <>
                      <LogIn className="h-4 w-4" />
                      {busy ? "Signing in..." : "Sign In"}
                    </>
                  )}
                </button>
              </form>

              <p className="text-[11px] text-center text-slate-500">
                Already installed Contexta? You can also register or sign in natively inside the
                desktop app.
              </p>
            </div>
          )}

          {status && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-800">
              {status}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-xs">
          Loading authentication...
        </div>
      }
    >
      <AuthPageInner />
    </Suspense>
  );
}

