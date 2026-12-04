import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  onAuthStateChanged,
  signInWithCustomToken,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import {
  doc,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from "firebase/firestore";
import type { UserProfileState, UserSettingsState } from "../types";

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
      cb({
        email: typeof data.email === "string" ? data.email : "",
        plan: data.plan === "pro" ? "pro" : "free",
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

