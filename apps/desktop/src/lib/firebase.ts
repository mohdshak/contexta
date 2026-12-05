import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from "firebase/firestore";
import { normalizeDesktopPlan, PLAN_MONTHLY_ALLOWANCE } from "./billing";
import type { CaptureMode, PersonaId, SuggestedActionItem, UserProfileState, UserSettingsState } from "../types";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

function getDesktopFirebaseApp(): FirebaseApp {
  if (!isFirebaseConfigured()) {
    throw new Error(
      "Firebase is not configured. Populate apps/desktop/.env with VITE_FIREBASE_* keys."
    );
  }
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

export function getDesktopAuth(): Auth {
  return getAuth(getDesktopFirebaseApp());
}

export function getDesktopDb(): Firestore {
  return getFirestore(getDesktopFirebaseApp());
}

export async function signInDesktopWithCustomToken(customToken: string): Promise<User> {
  const auth = getDesktopAuth();
  const cred = await signInWithCustomToken(auth, customToken);
  return cred.user;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "http://localhost:3000").replace(
  /\/$/,
  ""
);

async function ensureBackendUserRecord(user: User): Promise<void> {
  const token = await user.getIdToken();
  await fetch(`${API_BASE}/api/auth/ensure-user`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

export async function signInDesktopWithEmail(email: string, password: string): Promise<User> {
  const auth = getDesktopAuth();
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await ensureBackendUserRecord(cred.user);
  return cred.user;
}

export async function signUpDesktopWithEmail(email: string, password: string): Promise<User> {
  const auth = getDesktopAuth();
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await ensureBackendUserRecord(cred.user);
  return cred.user;
}

export async function getFreshIdToken(): Promise<string> {
  if (!isFirebaseConfigured()) {
    throw new Error("FIREBASE_NOT_CONFIGURED");
  }
  const auth = getDesktopAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error("AUTH_REQUIRED");
  }
  return user.getIdToken();
}

export async function signOutDesktop(): Promise<void> {
  if (!isFirebaseConfigured()) return;
  await signOut(getDesktopAuth());
}

export function subscribeDesktopAuth(cb: (user: User | null) => void): () => void {
  if (!isFirebaseConfigured()) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(getDesktopAuth(), cb);
}

export function subscribeUserProfile(
  uid: string,
  cb: (profile: UserProfileState | null) => void
): () => void {
  if (!isFirebaseConfigured()) return () => {};
  const db = getDesktopDb();
  return onSnapshot(
    doc(db, "users", uid),
    (snap) => {
      if (!snap.exists()) {
        cb(null);
        return;
      }
      const data = snap.data();
      const plan = normalizeDesktopPlan(data.plan);
      const subCredits =
        typeof data.subscriptionCreditsRemaining === "number"
          ? Math.max(0, Math.floor(data.subscriptionCreditsRemaining))
          : plan === "free"
            ? Math.max(0, PLAN_MONTHLY_ALLOWANCE.free - (typeof data.freeCapturesUsedToday === "number" ? data.freeCapturesUsedToday : 0))
            : PLAN_MONTHLY_ALLOWANCE[plan];
      const topupCredits =
        typeof data.topupCreditsRemaining === "number"
          ? Math.max(0, Math.floor(data.topupCreditsRemaining))
          : 0;
      cb({
        email: typeof data.email === "string" ? data.email : "",
        plan,
        subscriptionCreditsRemaining: subCredits,
        topupCreditsRemaining: topupCredits,
        totalCreditsRemaining: subCredits + topupCredits,
        creditResetCycle: typeof data.creditResetCycle === "string" ? data.creditResetCycle : "",
        subscriptionStatus:
          typeof data.subscriptionStatus === "string" ? data.subscriptionStatus : null,
        currentPeriodEnd:
          typeof data.currentPeriodEnd === "string" ? data.currentPeriodEnd : null,
        cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
        freeCapturesUsedToday:
          typeof data.freeCapturesUsedToday === "number" ? data.freeCapturesUsedToday : 0,
        lastResetDate: typeof data.lastResetDate === "string" ? data.lastResetDate : "",
      });
    },
    (err) => {
      console.warn("User profile snapshot error:", err);
    }
  );
}

export function subscribeUserSettings(
  uid: string,
  cb: (settings: UserSettingsState | null) => void
): () => void {
  if (!isFirebaseConfigured()) return () => {};
  const db = getDesktopDb();
  return onSnapshot(
    doc(db, "settings", uid),
    (snap) => {
      if (!snap.exists()) {
        cb(null);
        return;
      }
      const data = snap.data();
      const activePersona =
        data.activePersona === "builder" ||
        data.activePersona === "eli5" ||
        data.activePersona === "custom"
          ? data.activePersona
          : "strategist";
      cb({
        activePersona,
        customSystemPrompt:
          typeof data.customSystemPrompt === "string" ? data.customSystemPrompt : "",
        autoSuggest: data.autoSuggest !== false,
      });
    },
    (err) => {
      console.warn("User settings snapshot error:", err);
    }
  );
}

export interface DesktopCaptureItem {
  id: string;
  mode: CaptureMode;
  sourcePreview: string;
  personaUsed: PersonaId;
  expandedContext: string;
  suggestedQuestions: string[];
  suggestedActions?: SuggestedActionItem[];
  messages: { role: "user" | "assistant"; content: string }[];
  pinned: boolean;
  createdAtMs: number;
}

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

export function subscribeUserCaptures(
  uid: string,
  cb: (items: DesktopCaptureItem[]) => void
): () => void {
  if (!isFirebaseConfigured()) return () => {};
  const db = getDesktopDb();
  const capturesQuery = query(collection(db, "captures"), where("userId", "==", uid));
  return onSnapshot(
    capturesQuery,
    (snap) => {
      const items: DesktopCaptureItem[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        const mode: CaptureMode =
          d.mode === "url" || d.mode === "region" || d.mode === "screen" ? d.mode : "text";
        const personaUsed: PersonaId =
          d.personaUsed === "builder" ||
          d.personaUsed === "eli5" ||
          d.personaUsed === "custom"
            ? d.personaUsed
            : "strategist";

        return {
          id: docSnap.id,
          mode,
          sourcePreview: typeof d.sourcePreview === "string" ? d.sourcePreview : "",
          personaUsed,
          expandedContext: typeof d.expandedContext === "string" ? d.expandedContext : "",
          suggestedQuestions: Array.isArray(d.suggestedQuestions)
            ? d.suggestedQuestions.filter((q): q is string => typeof q === "string")
            : [],
          suggestedActions: Array.isArray(d.suggestedActions)
            ? d.suggestedActions.filter(
                (a): a is SuggestedActionItem =>
                  Boolean(a) &&
                  typeof a.label === "string" &&
                  typeof a.prompt === "string"
              )
            : [],
          messages: Array.isArray(d.messages)
            ? d.messages
                .filter(
                  (m): m is { role: "user" | "assistant"; content: string } =>
                    Boolean(m) &&
                    (m.role === "user" || m.role === "assistant") &&
                    typeof m.content === "string"
                )
                .map((m) => ({ role: m.role, content: m.content }))
            : [],
          pinned: Boolean(d.pinned),
          createdAtMs: extractMillis(d.createdAt),
        };
      });

      items.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAtMs - a.createdAtMs;
      });

      cb(items);
    },
    (err) => {
      console.warn("Captures snapshot error:", err);
    }
  );
}

export async function deleteCapture(captureId: string): Promise<void> {
  const db = getDesktopDb();
  await deleteDoc(doc(db, "captures", captureId));
}

export async function saveUserSettings(
  uid: string,
  settings: Pick<UserSettingsState, "activePersona" | "customSystemPrompt" | "autoSuggest">
): Promise<void> {
  const db = getDesktopDb();
  await setDoc(
    doc(db, "settings", uid),
    {
      activePersona: settings.activePersona,
      customSystemPrompt: settings.customSystemPrompt,
      autoSuggest: settings.autoSuggest,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function setCapturePinned(captureId: string, pinned: boolean): Promise<void> {
  const db = getDesktopDb();
  await updateDoc(doc(db, "captures", captureId), { pinned });
}

export async function updateDesktopPresence(uid: string, connected: boolean): Promise<void> {
  if (!isFirebaseConfigured()) return;
  const db = getDesktopDb();
  await setDoc(
    doc(db, "settings", uid),
    {
      desktopConnected: connected,
      desktopLastSeenAt: serverTimestamp(),
    },
    { merge: true }
  );
}

