# Product Requirements Document (PRD): Contexta

**Product Name:** Contexta  
**Tagline:** *Click anywhere on your screen. Understand everything.*  
**Version:** 2.0 (Implemented Production Spec — Desktop v0.1.6, Usage-Based Credits & Global Stripe)  
**Target Event:** Make It Count × Stripe  
**Tech Stack:** Electron + Vite + React + Tailwind CSS + macOS Objective-C++ Native Addon (`apps/desktop`), Next.js 16 App Router (`apps/web`), Super Admin Console (`apps/admin`), Firebase Auth & Cloud Firestore, Plan-Tiered Google Gemini Flash (`gemini-3.5-flash-lite` / `gemini-3.5-flash` / `gemini-3.8-flash`), Stripe (Global Multi-Currency Checkout, Customer Portal & Webhooks), GitHub Releases & Vercel  

---

## 1. Executive Summary

Knowledge workers constantly pause to look up technical terms, decode error traces, rewrite draft snippets, or parse dense UI screens across browsers, IDEs, PDFs, Slack, and terminals. Context switching into a separate browser tab and crafting prompts breaks flow and wastes time.

**Contexta** eliminates that friction by living directly on the macOS desktop as an always-on-top **Floating Pill**. Highlighting text or invoking the global shortcut captures context straight from the active app via macOS Accessibility APIs or screen capture, pairs it with **context-aware Quick AI Actions** and follow-up chat powered by Gemini Flash, and lets users paste the result straight back into their active app (`Insert into App`) — all backed by an atomic **weighted credit ledger** and **global multi-currency Stripe billing**.

---

## 2. Target Audience & Core Problems Solved

| Segment | Pain Point | Contexta Solution |
| :--- | :--- | :--- |
| **Software Engineers** | Stack traces, unfamiliar library APIs, and cryptic compiler errors require leaving the IDE. | Highlight text or select a screen region; inspect instant explanations, follow-up Q&A, or apply Quick Actions (`Explain Error`, `Fix Code`). |
| **Students & Researchers** | Academic papers, formulas, and foreign-language sources disrupt deep reading. | Auto-detect highlight triggers a zero-credit confirmation pill (`Explain`); instant contextual summary appears over the document. |
| **Writers, Founders & Operators** | Drafting, proofreading, summarizing threads, and translating across apps requires constant copy-pasting into chat tools. | Run Quick AI Actions (`Rewrite`, `Summarize`, `Translate`) and click **Insert into App** to paste output directly back to the cursor location. |

---

## 3. System Architecture (3-App Monorepo)

1. **Desktop Client (`apps/desktop` — v0.1.6)**
   - **Floating Pill & Translucent Light UI:** Always-on-top frameless `BrowserWindow` positioned smoothly near selection/cursor, styled in a crisp daylight palette (`#FFFFFF` / frosted glass surfaces, high-contrast typography).
   - **Native macOS Bridge (`native/ContextaNative.mm`):** Universal (`arm64` + `x86_64`) Objective-C++ Node addon compiled against `Cocoa` and `ApplicationServices` providing Accessibility (`AXUIElement`) selected-text reading, global mouse-click watcher for auto-detect highlights, focus restoration, and automated `Insert into App` paste-back.
   - **Desktop Workspace Window:** Three integrated tabs — **`History`** (synced capture feed), **`Studio`** (standalone prompt / text workspace), and **`Billing & Credits`** (live wallet breakdown, plan comparison, top-up packs, Stripe Checkout & Portal triggers).
   - **OTA Renderer Delivery:** Packaged Electron builds load the renderer bundle from `https://contexta-jet.vercel.app/desktop/index.html` (`npm run sync:desktop-ota` publishes `apps/desktop/dist` to `apps/web/public/desktop`), performing ETag checks on hide, cache-busting, and tray **Reload Latest UI** so frontend updates ship without rebuilding the `.dmg`.
   - **In-App `.dmg` Updater:** Polls `/api/desktop/version` (backed by Firestore `config/desktop` + GitHub Releases) and links downloads through `/api/desktop/download`.

2. **Web Platform, API & Billing Hub (`apps/web` — https://contexta-jet.vercel.app/)**
   - **Public Marketing Landing Page (`/`):** Clean light-mode overview with navbar (`Sign In`, `Get Started`) and primary hero CTA (`Download for macOS (.dmg)`).
   - **Web Auth & Desktop Deep-Link Handoff (`/auth`, `/auth/desktop`):** Google Sign-In & Email/Password Firebase authentication issuing custom tokens (`/api/auth/desktop-token`) and redirecting via `contexta://auth?...` back into Electron.
   - **Self-Serve Billing Web Page (`/billing`):** Accessible from browser or desktop; launches localized Stripe Checkout (`contexta://billing?...` deep-link return on completion) and opens Stripe Customer Portal.
   - **Stateless API Layer (`/api/*`):** Token verification (`Firebase Admin Auth`), atomic Firestore credit transactions, tiered Gemini inference, Stripe Checkout/Portal/Webhooks, and desktop release endpoints.

3. **Super Admin Operations Console (`apps/admin` — https://contexta-gklk.vercel.app/, local port `3001`)**
   - Protected server-side and client-side by `ADMIN_EMAILS`.
   - Displays platform KPIs, live user directory (`users`), per-user credit/plan adjustments (`POST /api/admin/users/[uid]`), `credit_ledger` audit entries, Stripe metrics & webhook events (`/api/admin/stripe`), live service health probes (`/api/admin/health/probe`), and desktop release configuration (`config/desktop` via `/api/admin/desktop-config`).

---

## 4. Core User Flows & Features

### 4.1 Zero-Credit Auto-Detect Text Capture
- When enabled in user settings (`autoDetect`), highlighting text across any macOS app triggers the native mouse-up probe (`ContextaNative.mm`).
- Instead of spending credits immediately on accidental highlights, the Floating Pill enters a lightweight **confirmation state** (`0 credits used yet`) with an **Explain** trigger.
- Clicking **Explain** calls `POST /api/analyze`, deducts **1 credit**, renders the explanation card, and displays **context-aware Quick AI Actions** (`suggestedActions`) returned by Gemini.

### 4.2 Global Shortcut, Region & Full-Screen Capture
- **`Cmd+Shift+Space` (configurable):** Captures currently highlighted text via Accessibility/clipboard fallback, or lets the user select a screen region (`region`: 2 credits) or analyze the full active display (`screen`: 3 credits).
- **URL Context (`url`: 2 credits):** Analyzes fetched page/URL context alongside the prompt.

### 4.3 Quick AI Actions, Follow-Up Chat & Insert into App
- **Quick AI Actions:** Dynamic single-click chips generated for the captured context (`suggestedActions`) and follow-up input inside the AI Card (`POST /api/chat`, **1 credit** per turn).
- **Insert into App:** Copies the AI response and uses `ContextaNative.mm` to restore focus to the originating application and paste directly at the active cursor.

### 4.4 Desktop Auth & Billing Return
- Clicking **Sign In** in Electron opens `https://contexta-jet.vercel.app/auth/desktop` in the system browser; upon Firebase sign-in, `/api/auth/desktop-token` mints a custom token and hands off via `contexta://auth?token=...`.
- Clicking **Upgrade** or **Buy Top-Up** in `Billing & Credits` opens Stripe Checkout via `POST /api/stripe/checkout`; `success_url` / `cancel_url` route through `/billing` and redirect seamlessly back via `contexta://billing?status=...`.

---

## 5. AI Model Routing & Prompt Architecture

Models are routed automatically by active plan tier in `apps/web/src/lib/billing.ts` and `apps/web/src/lib/gemini.ts`:

| Plan Tier | Primary Gemini Model | Automatic Fallback Chain |
| :--- | :--- | :--- |
| **Free / Plus** | `gemini-3.5-flash-lite` | `gemini-3.5-flash` (if transient error) |
| **Pro** | `gemini-3.5-flash` | `gemini-3.5-flash-lite` |
| **Max** | `gemini-3.8-flash` | `gemini-3.5-flash` -> `gemini-3.5-flash-lite` |

- Supports `GEMINI_MODEL` environment override and automatically falls back on transient `503` / `UNAVAILABLE` / `429` responses.
- `/api/analyze` parses structured markdown output alongside context-specific `suggestedActions` stored with the capture document.

---

## 6. Monetization, Credit Economy & Global Stripe Integration

### 6.1 Weighted Credit Matrix

| Operation (`CreditActionType`) | Credits Deducted |
| :--- | :--- |
| `text` (highlighted text explanation) | 1 |
| `chat_followup` (AI follow-up / Quick Action) | 1 |
| `url` (URL / web context analysis) | 2 |
| `region` (cropped screen capture) | 2 |
| `screen` (full screen capture) | 3 |

### 6.2 Two-Wallet Ledger Consumption Order
1. **`subscriptionCreditsRemaining`** — allocated per billing cycle (`Free`: 15, `Plus`: 300, `Pro`: 1,200, `Max`: 3,500) and deducted first.
2. **`topupCreditsRemaining`** — overflow wallet funded by one-time Top-Up Packs (`100` for \$5, `500` for \$19, `1,500` for \$49); **never expires**.

Every credit grant, reset, refund, or deduction appends an immutable record to `credit_ledger` (`entryType`: `grant` | `deduct` | `refund` | `reset` | `topup` | `admin_adjust`).

### 6.3 Global Stripe Capabilities (`/api/stripe/*`)
- **Multi-Currency Presentment:** Detects visitor country from request headers (`x-vercel-ip-country`), fetches Stripe Price `currency_options`, and selects matching local currency automatically.
- **Global Checkout Settings:** Configures `locale: "auto"`, `tax_id_collection: { enabled: true }`, `allow_promotion_codes: true`, and optional `STRIPE_ADAPTIVE_PRICING=true` / `STRIPE_AUTOMATIC_TAX=true`.
- **Idempotent Webhooks (`/api/stripe/webhook`):** Stores processed event IDs in `stripe_events/{eventId}` and handles:
  - `checkout.session.completed` (subscription activation & one-time top-up fulfillment)
  - `checkout.session.async_payment_succeeded` / `checkout.session.async_payment_failed`
  - `invoice.paid` (monthly subscription credit renewal)
  - `customer.subscription.updated` / `customer.subscription.deleted` (plan tier changes, cancellation, downgrade to `free`)
- **Customer Portal (`/api/stripe/portal`):** Lets subscribers update payment methods, download invoices, switch tiers, or cancel cleanly.

---

## 7. Cloud Firestore Data Schema & Security Rules

Deployed via [firestore.rules](file:///Users/mohamedshakheen/Documents/Contexta/firestore.rules):

### Collections
- **`users/{uid}`** *(owner read-only; mutations restricted to Admin SDK)*
  - `uid`, `email`, `displayName`, `photoURL`
  - `plan`: `"free" | "plus" | "pro" | "max"`
  - `subscriptionStatus`: `"active" | "trialing" | "past_due" | "canceled" | "incomplete" | "none"`
  - `subscriptionCreditsRemaining`, `subscriptionCreditsLimit`, `topupCreditsRemaining`
  - `stripeCustomerId`, `stripeSubscriptionId`, `currentPeriodEnd`, `cancelAtPeriodEnd`
  - `billingCurrency`, `billingCountry`, `createdAt`, `updatedAt`
- **`settings/{uid}`** *(owner read & write)*
  - `hotkey`, `responseStyle`, `pillPosition`, `autoDetect`, `theme`
- **`captures/{captureId}`** *(owner read & delete; created/updated via `/api/analyze` & `/api/chat`)*
  - `userId`, `inputType` (`"text" | "region" | "screen" | "url"`), `sourceApp`, `sourceContent`, `prompt`, `response`, `suggestedActions` (`string[]`), `creditsUsed`, `modelUsed`, `createdAt`
- **`credit_ledger/{entryId}`** *(owner read-only; immutable audit trail written by Admin SDK)*
  - `userId`, `entryType`, `actionType`, `deltaSubscription`, `deltaTopup`, `balanceAfter`, `reason`, `stripeEventId`, `createdAt`
- **`stripe_events/{eventId}`** *(Admin SDK only — webhook idempotency log)*
- **`config/desktop`** *(public read for release checks; Admin Console write)*

---

## 8. API Surface & Web Routes

### `apps/web` Pages
- `/` — Marketing landing page (clean light UI + macOS `.dmg` hero download)
- `/auth` — Web sign-in page
- `/auth/desktop` — Desktop deep-link authentication handoff
- `/billing` — Self-serve subscription & top-up billing page (`contexta://billing` return support)

### `apps/web` API Routes
- `POST /api/auth/ensure-user` — Initializes Firestore `users/{uid}` and `settings/{uid}` wallets on sign-up/sign-in
- `POST /api/auth/desktop-token` — Generates Firebase custom token for Electron deep-link login
- `POST /api/analyze` — Verifies auth, deducts weighted credits atomically, runs Gemini Flash, persists capture + `suggestedActions`
- `POST /api/chat` — Follow-up chat / Quick AI Action turn (`1 credit`), appends conversation context in Gemini
- `GET /api/billing/summary` — Returns live two-wallet balance, plan metadata, pricing catalog, recent ledger entries, and active currency
- `POST /api/stripe/checkout` — Creates localized Stripe Checkout Session for a subscription plan (`plus`/`pro`/`max`) or top-up pack (`pack_100`/`pack_500`/`pack_1500`)
- `POST /api/stripe/portal` — Creates a Stripe Billing Portal session
- `POST /api/stripe/webhook` — Verifies Stripe signature & processes billing lifecycle webhooks idempotently
- `GET /api/desktop/version` — Returns latest macOS desktop version & release metadata
- `GET /api/desktop/download` — Resolves/redirects to the latest macOS `.dmg` asset from GitHub Releases
- `GET /api/health` — Public health status endpoint

### `apps/admin` API Routes (Super Admin Gated)
- `GET /api/admin/overview` — Platform stats, users list, recent captures, and recent ledger entries
- `POST /api/admin/users/[uid]` — Admin credit adjustment or plan override
- `GET /api/admin/stripe` — Connected Stripe revenue, active subscriptions, and recent event inspection
- `GET/POST /api/admin/desktop-config` — Read/update `config/desktop` release settings
- `GET /api/admin/health/probe` — Live probe against `apps/web`, Firebase, Stripe, Gemini, and GitHub Releases

---

## 9. Environment Configuration & Deployment

### Root Monorepo Scripts (`package.json`)
- `npm run dev:web` / `npm run build:web` (`apps/web` on port `3000`)
- `npm run dev:admin` / `npm run build:admin` (`apps/admin` on port `3001`)
- `npm run dev:desktop` / `npm run build:desktop` (`apps/desktop`)
- `npm run sync:desktop-ota` — Builds `apps/desktop/dist` and copies it to `apps/web/public/desktop`

### Desktop Native Build & Release
- `npm --prefix apps/desktop run build:native` — Compiles `native/ContextaNative.mm` to `resources/contexta_native.node`
- `npm --prefix apps/desktop run package:mac` — Packages `Contexta-<version>-arm64.dmg` into `apps/desktop/release/`

### Required Deployment Configuration
- **Vercel (`apps/web`):** Root Directory `apps/web`, Node `22.x`, Firebase Client + Admin env vars, `GEMINI_API_KEY`, `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PLUS_PRICE_ID`, `STRIPE_PRO_PRICE_ID`, `STRIPE_MAX_PRICE_ID`, `STRIPE_PACK_100_PRICE_ID`, `STRIPE_PACK_500_PRICE_ID`, `STRIPE_PACK_1500_PRICE_ID`, optional `STRIPE_ADAPTIVE_PRICING` / `STRIPE_AUTOMATIC_TAX`, `NEXT_PUBLIC_APP_URL`.
- **Vercel (`apps/admin`):** Root Directory `apps/admin`, Node `22.x`, `ADMIN_EMAILS`, `CONTEXTA_WEB_URL`, Firebase Client + Admin env vars, `STRIPE_SECRET_KEY`, `GEMINI_API_KEY`, optional `GITHUB_RELEASES_TOKEN`.
- **Stripe Webhook Endpoint:** `https://contexta-jet.vercel.app/api/stripe/webhook` subscribed to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `invoice.paid`, `customer.subscription.updated`, and `customer.subscription.deleted`.
