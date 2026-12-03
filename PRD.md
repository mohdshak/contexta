# Product Requirements Document (PRD): Contexta

**Product Name:** Contexta  
**Tagline:** *Click anywhere on your screen. Understand everything.*  
**Version:** 1.2 (Final Implementation-Ready Spec)  
**Target Event:** Make It Count × Stripe  
**Tech Stack:** Electron + React + Tailwind CSS (`apps/desktop`), Next.js App Router (`apps/web`), Firebase (Auth + Cloud Firestore), Gemini API (`gemini-2.5-flash`), Stripe (Checkout + Webhooks), GitHub + Vercel  

---

## 1. Product Overview

**Contexta** is an always-on-top floating desktop AI assistant that captures context anywhere across a user's screen—whether selected text, a URL, a cropped picture/UI region, or a full window—expands the underlying meaning, generates context-aware suggested questions, and enables interactive follow-up Q&A.

Users can customize AI personas, browse and search past captures in a synced web dashboard, and upgrade from a daily free tier to **Contexta Pro** via Stripe Checkout.

---

## 2. Monorepo & Deployment Architecture

### 2.1 Repository Structure
```text
contexta/
├── apps/
│   ├── web/                     # Next.js App Router (Deployed on Vercel; Root Directory: apps/web)
│   │   ├── src/app/
│   │   │   ├── page.tsx                     # Product landing page + Desktop download + Pricing
│   │   │   ├── dashboard/page.tsx           # Searchable History + Custom Persona Settings
│   │   │   ├── auth/desktop/page.tsx        # Browser-to-Electron auth handoff bridge
│   │   │   └── api/
│   │   │       ├── analyze/route.ts         # Multi-mode Gemini analysis + quota enforcement
│   │   │       ├── chat/route.ts            # Follow-up Q&A thread endpoint
│   │   │       └── stripe/
│   │   │           ├── checkout/route.ts    # Creates Stripe Checkout session
│   │   │           └── webhook/route.ts     # Handles checkout.session.completed
│   └── desktop/                 # Electron + React + Tailwind (Runs locally / GitHub Releases)
│       ├── electron/
│       │   ├── main.ts                      # Frameless alwaysOnTop window, shortcuts, IPC
│       │   └── preload.ts                   # Secure contextBridge APIs
│       └── src/                             # Floating pill, crosshair cropper, expandable AI card
├── PRD.md
└── package.json

```

### 2.2 Deployment Pipeline

* **Web & API Backend (`apps/web`):** Connected to GitHub and deployed automatically to **Vercel** with Root Directory set to `apps/web`. Provides a live HTTPS endpoint for Stripe webhooks and web dashboard access.
* **Desktop Client (`apps/desktop`):** Runs locally via Electron during development and can be packaged into a `.dmg` / `.exe` installer distributed via **GitHub Releases** linked from the landing page.

---

## 3. Core Functional Requirements

### 3.1 Floating Desktop Overlay (`apps/desktop`)

* **Always-On-Top Translucent Pill:** Compact, draggable floating widget hovering above all OS windows without stealing focus until clicked.
* **Global Hotkey:** `Cmd+Shift+Space` (macOS) / `Ctrl+Shift+Space` (Windows) triggers smart auto-capture from any application.
* **Expandable Glassmorphic AI Card:**
* **Expanded Context:** Structured breakdown/explanation of the captured content.
* **3 Mode-Specific Suggested Questions:** One-click prompt chips tailored to the capture type.
* **Interactive Follow-Up Chat:** Text input box for multi-turn Q&A inside the floating overlay.
* **Instant Utility Actions:**
* **Copy Answer:** Copies the AI response straight to the system clipboard.
* **Pin / Bookmark:** Marks high-value captures in Firestore so they appear at the top of the dashboard.
* **Live Persona Switcher:** Re-runs the active capture under a different persona (*Strategist*, *Builder/Dev*, *ELI5*, or *Custom Prompt*) without re-capturing.





### 3.2 Multi-Mode Input Capture & Smart Auto-Routing

Contexta supports **4 input modes** with automatic intent detection when the user clicks the primary trigger or presses the global hotkey:

| Mode | Trigger Behavior | Capture Mechanism | Payload Sent to `/api/analyze` |
| --- | --- | --- | --- |
| **1. Selected Text** | User highlights text in any app and presses hotkey or clicks pill | Saves prior clipboard -> simulates `Cmd/Ctrl+C` -> reads `clipboard.readText()` -> restores prior clipboard | `{ mode: "text", content: string }` |
| **2. URL / Web Link** | Highlighted text matches `http(s)://...` or user pastes link into URL bar | Passes URL directly to Gemini's built-in **URL Context** tool | `{ mode: "url", url: string }` |
| **3. Picture / Region Crop** | User clicks **Crop** icon (or presses hotkey with no text selected) | Captures screen via `desktopCapturer` -> interactive crosshair selection -> crops bounding box -> downscales to max 1440px -> encodes JPEG (75% quality) | `{ mode: "region", imageBase64: string }` (< 400 KB) |
| **4. Full Screen / Window** | User clicks **Screen** icon | Captures active display/window -> downscales to max 1440px -> encodes JPEG (75% quality) | `{ mode: "screen", imageBase64: string }` (< 600 KB) |

* **Clipboard Image Bonus:** If `clipboard.readImage()` contains a newly copied image, surface a one-click *"Analyze Copied Image"* chip inside the floating pill.

### 3.3 Web Dashboard (`apps/web`)

* **Searchable History:** Filter past captures by keyword, input mode (`text`, `url`, `region`, `screen`), date, or pinned status.
* **Customization Studio:** Configure default persona preset, custom system prompt instructions, and auto-suggest toggle.
* **Billing & Usage Portal:** Displays current plan (`Free` vs. `Contexta Pro`), daily capture counter, and one-click upgrade button.

### 3.4 Monetization with Stripe (`Contexta Pro`)

* **Free Tier:** 5 captures per day (resets daily by UTC date) + built-in personas.
* **Contexta Pro (via Stripe Checkout):** Unlimited daily captures, custom system prompts, and full multimodal analysis.
* **Real-Time Unlock:** `apps/desktop` listens to `users/{uid}` in Firestore via `onSnapshot` so completing Stripe Checkout in the browser immediately unlocks Pro inside the floating desktop widget without restarting.

---

## 4. Firestore Data Model & Security Rules

### 4.1 Collections Schema

1. **`users/{uid}`**
```json
{
  "email": "user@example.com",
  "plan": "free",
  "stripeCustomerId": "cus_...",
  "freeCapturesUsedToday": 2,
  "lastResetDate": "2026-12-03",
  "createdAt": "Timestamp"
}

```


2. **`settings/{uid}`**
```json
{
  "activePersona": "strategist",
  "customSystemPrompt": "",
  "autoSuggest": true,
  "updatedAt": "Timestamp"
}

```


3. **`captures/{captureId}`** *(Raw base64 images are NEVER stored in Firestore)*
```json
{
  "userId": "uid",
  "mode": "region",
  "sourcePreview": "Pricing table screenshot / URL / snippet",
  "personaUsed": "strategist",
  "expandedContext": "Markdown breakdown...",
  "suggestedQuestions": ["Q1", "Q2", "Q3"],
  "messages": [
    { "role": "user", "content": "Q1", "createdAt": "Timestamp" },
    { "role": "assistant", "content": "Answer...", "createdAt": "Timestamp" }
  ],
  "pinned": false,
  "createdAt": "Timestamp"
}

```



### 4.2 Firestore Security Rules

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid} {
      allow read: if request.auth != null && request.auth.uid == uid;
      allow write: if false; // Updated strictly via Firebase Admin / Stripe Webhook
    }
    match /settings/{uid} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
    match /captures/{captureId} {
      allow read, update, delete: if request.auth != null && resource.data.userId == request.auth.uid;
      allow create: if false; // Created via authenticated /api/analyze route
    }
  }
}

```

---

## 5. API Contracts (`apps/web/src/app/api`)

All authenticated routes verify `Authorization: Bearer <firebase_id_token>` via `firebase-admin`.

* **`POST /api/analyze`**
* **Body:** `{ mode: "text" | "url" | "region" | "screen", content?: string, url?: string, imageBase64?: string, persona?: string }`
* **Behavior:** Validates token -> checks daily quota (`users/{uid}`) -> calls Gemini API (`gemini-2.5-flash`) with structured JSON schema (`expandedContext`, `suggestedQuestions[3]`) -> writes capture document to Firestore -> increments `freeCapturesUsedToday` if `plan === "free"`.
* **Response (`200`):** `{ captureId, expandedContext, suggestedQuestions, remainingQuota }`
* **Quota Exceeded (`402`):** `{ error: "QUOTA_EXCEEDED", upgradeRequired: true }`
* **Private/Blocked URL (`422`):** `{ error: "URL_REQUIRES_CAPTURE" }`


* **`POST /api/chat`**
* **Body:** `{ captureId: string, question: string }`
* **Behavior:** Verifies ownership of `captures/{captureId}` -> generates contextual reply with thread history -> appends user question and assistant reply to `messages`.
* **Response (`200`):** `{ answer: string }`


* **`POST /api/stripe/checkout`**
* **Behavior:** Creates a Stripe Checkout session (`mode: "payment"` or `"subscription"`) with `client_reference_id: uid` and `metadata: { uid }` and returns `{ checkoutUrl }`.


* **`POST /api/stripe/webhook`**
* **Behavior:** Verifies `stripe-signature` header against raw request body -> deduplicates `event.id` -> on `checkout.session.completed`, updates `users/{uid}` to `{ plan: "pro", stripeCustomerId }`.



---

## 6. Practical Implementation Guardrails (Zero-Surprise Checklist)

1. **Desktop-to-Web Auth Handshake & Token Refresh (`contexta://` Deep Link)**
* Electron opens `${NEXT_PUBLIC_APP_URL}/auth/desktop` in the system browser for Firebase sign-in, then redirects back via custom protocol `contexta://auth?customToken=...` so `apps/desktop` signs in via `signInWithCustomToken` and holds a persistent Firebase Auth session.
* Always call `await auth.currentUser?.getIdToken()` immediately before every `/api/analyze` or `/api/chat` request so expired 60-minute Firebase ID tokens refresh automatically.


2. **macOS Screen Recording & Accessibility Permission Handling**
* Check `systemPreferences.getMediaAccessStatus('screen')` on startup. If not `"granted"`, show a guided setup card with a button opening `x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture`. *(During `npm run dev`, macOS attributes Screen Recording permission to your terminal or IDE).*
* Because simulated `Cmd+C` requires macOS **Accessibility** permission, wrap auto-copy in a try/catch fallback that reads the existing clipboard or focuses a quick-paste input inside the floating card if Accessibility is not granted.


3. **Vercel Payload Limit (4.5 MB) & Client-Side JPEG Compression**
* Resize all `region` and `screen` captures in `apps/desktop` via an offscreen `<canvas>` to a maximum width of **1440px** and encode as **JPEG at 0.75 quality** (~200–600 KB) prior to `POST /api/analyze`.
* Handle HTTP `413` responses gracefully in the desktop UI with a prompt to crop a smaller region.


4. **Stripe Webhook Raw Body, Idempotency & Lazy Client Init**
* In `apps/web/src/app/api/stripe/webhook/route.ts`, export `export const dynamic = 'force-dynamic'` and read the unparsed payload using `const rawBody = await req.text()` before calling `stripe.webhooks.constructEvent(...)`. Never call `req.json()` prior to signature verification.
* Deduplicate processed webhook events by `event.id` so Stripe retries remain idempotent.
* Instantiate `new Stripe(process.env.STRIPE_SECRET_KEY!)` inside route handlers rather than at module top-level so `next build` on Vercel succeeds cleanly before runtime environment secrets are evaluated.


5. **Gemini URL Context Guardrail & Login-Wall Fallback**
* Gemini's **URL Context** tool supports public web pages and direct PDF links (up to 34 MB), but does not extract content from paywalled/authenticated pages (Gmail, private Notion, internal dashboards), YouTube videos, Google Docs/Sheets, or `localhost` URLs.
* When `/api/analyze` detects a local/private URL or an empty/blocked retrieval result, return `{ error: "URL_REQUIRES_CAPTURE" }` so the floating widget immediately offers a one-click **"Capture Region Screenshot Instead"** action.



---

## 7. Environment Variables Checklist

### `apps/web/.env.local` (and Vercel Project Settings)

```env
# Firebase Client SDK
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=

# Firebase Admin SDK
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# Gemini API
GEMINI_API_KEY=

# Stripe
STRIPE_SECRET_KEY=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=
STRIPE_PRO_PRICE_ID=
STRIPE_WEBHOOK_SECRET=

# App URL
NEXT_PUBLIC_APP_URL=http://localhost:3000

```

### `apps/desktop/.env`

```env
VITE_API_BASE_URL=http://localhost:3000
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_APP_ID=

```

---

## 8. Phased Build Plan

1. **Phase 1: Backend, Firebase & Stripe Foundation (`apps/web`)** — Scaffold Next.js App Router, Firebase Admin/Client setup, multi-mode `/api/analyze` + `/api/chat`, and Stripe Checkout + Webhook routes.
2. **Phase 2: Floating Desktop Shell (`apps/desktop`)** — Scaffold Electron + React + Tailwind, frameless `alwaysOnTop` translucent pill, macOS permission checks, and all 4 capture modes (`text`, `url`, `region` crosshair cropper, `screen` with JPEG compression).
3. **Phase 3: End-to-End AI Loop & Live Customization** — Wire desktop auth handshake (`contexta://`), connect captures to `/api/analyze`, render expanded context + suggested questions + follow-up chat + live persona switching.
4. **Phase 4: Web Dashboard, History & Vercel Deployment** — Build `/dashboard` (searchable history + persona customization), test Stripe Checkout end-to-end with `stripe listen --forward-to`, and deploy `apps/web` to Vercel via GitHub.

