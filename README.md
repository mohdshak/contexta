# Contexta

> **Click anywhere on your screen. Understand everything.**

Contexta is an ambient macOS desktop AI assistant (`apps/desktop`) backed by a Next.js API & billing web platform (`apps/web`) and a Super Admin operations console (`apps/admin`). Highlight text anywhere on screen, capture a region, or analyze a whole screen to get instant explanations, context-aware Quick AI Actions, follow-up Q&A, and direct `Insert into App` paste-back — metered with usage-based weighted credits and powered globally by Stripe and plan-tiered Google Gemini Flash models.

---

## Live Deployments

- **Web App, API & OTA Host (`apps/web`):** https://contexta-jet.vercel.app/
- **Super Admin Console (`apps/admin`):** https://contexta-gklk.vercel.app/
- **Desktop Installer (`apps/desktop`):** Distributed as macOS Apple Silicon `.dmg` via GitHub Releases and `/api/desktop/download`

---

## Monorepo Architecture

| Package | Stack & Purpose |
| :--- | :--- |
| **`apps/web`** | Next.js 16 (App Router), React 19, Tailwind CSS, Firebase Auth & Admin SDK, Cloud Firestore, plan-tiered Gemini Flash API routes, Stripe Checkout + Customer Portal + Webhooks, public landing page (`/`), `/auth`, `/auth/desktop`, `/billing`, and OTA desktop bundle hosting (`/desktop`). |
| **`apps/desktop`** | Electron + Vite + React + Tailwind + custom Objective-C++ macOS native addon (`native/ContextaNative.mm`). Renders the light-themed **Floating Pill**, zero-credit **Auto-Detect Confirmation Pill**, **AI Card** with **Quick Actions** and **`Insert into App`**, and translucent **Workspace Window** (`History`, `Studio`, `Billing & Credits`). Loads live OTA UI updates from `apps/web/public/desktop` and supports in-app updates via GitHub Releases. |
| **`apps/admin`** | Dedicated Next.js 16 Super Admin dashboard (local port `3001`), gated by `ADMIN_EMAILS`, for inspecting user wallets & ledger history, overriding plans/credits, monitoring live service health probes, managing `config/desktop` release metadata, and reviewing Stripe revenue/webhook events. |

---

## Usage-Based Credits, Plans & Global Stripe Billing

### Weighted Credit Metering

Credits are deducted atomically inside Firestore transactions and logged to `credit_ledger`:

| Action | Cost |
| :--- | :--- |
| Highlighted text capture (`text`) | **1 credit** |
| Follow-up chat message / Quick AI Action (`chat_followup`) | **1 credit** |
| Selected screen region (`region`) | **2 credits** |
| Web URL / page context (`url`) | **2 credits** |
| Full screen analysis (`screen`) | **3 credits** |

Auto-detected text highlights show a subtle confirmation pill first and consume **0 credits** until you click **Explain** or choose an action.

### Two-Wallet Credit System

Every user account maintains two credit buckets:
1. **`subscriptionCreditsRemaining`** — spent first; resets on each monthly billing cycle.
2. **`topupCreditsRemaining`** — non-expiring rollover balance purchased via one-time Top-Up Packs.

### Subscription Plans & Model Routing

| Plan | Monthly Price (USD base) | Monthly Credits | Gemini Model Tier |
| :--- | :--- | :--- | :--- |
| **Free** | \$0 | 15 credits | `gemini-3.5-flash-lite` |
| **Plus** | \$9 / mo | 300 credits | `gemini-3.5-flash-lite` |
| **Pro** | \$19 / mo | 1,200 credits | `gemini-3.5-flash` |
| **Max** | \$39 / mo | 3,500 credits | `gemini-3.8-flash` |

*(If a higher-tier Gemini model returns a transient `503`/`UNAVAILABLE`/`429`, the backend automatically falls back across available Flash tiers so requests still succeed.)*

### One-Time Top-Up Packs (Never Expire)

- **100 Credits** — \$5 USD
- **500 Credits** — \$19 USD
- **1,500 Credits** — \$49 USD

### Global Stripe Features

- Automatic country & local currency detection (`x-vercel-ip-country` + Stripe `currency_options` presentment)
- Localized Checkout (`locale: "auto"`), `tax_id_collection`, and `allow_promotion_codes`
- Optional `STRIPE_ADAPTIVE_PRICING` and `STRIPE_AUTOMATIC_TAX` flags
- Self-serve subscription management via **Stripe Customer Portal** (`/api/stripe/portal`)
- Desktop deep-link return flow (`contexta://billing?status=...`) back into the macOS app

---

## Quick Start (Local Development)

### 1. Prerequisites

- Node.js **22.x** & npm
- macOS with Xcode Command Line Tools (`clang++`, Cocoa & ApplicationServices frameworks) for building `apps/desktop/native/ContextaNative.mm`
- Firebase project (Authentication + Cloud Firestore)
- Google Gemini API key
- Stripe account & Stripe CLI (for local webhook forwarding)

### 2. Install Dependencies

Install dependencies in each app:

```bash
npm --prefix apps/web install
npm --prefix apps/desktop install
npm --prefix apps/admin install
```

### 3. Configure Environment Variables

Copy the example files and fill in your credentials (never commit `.env` or `.env.local`):

```bash
cp apps/web/.env.example apps/web/.env.local
cp apps/desktop/.env.example apps/desktop/.env
cp apps/admin/.env.local.example apps/admin/.env.local
```

#### `apps/web/.env.local`

| Variable | Purpose |
| :--- | :--- |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase Web Client SDK |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Firebase Admin SDK |
| `GEMINI_API_KEY` *(optional `GEMINI_MODEL`)* | Google Gemini API key & default model override |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe API + webhook verification |
| `STRIPE_PLUS_PRICE_ID`, `STRIPE_PRO_PRICE_ID`, `STRIPE_MAX_PRICE_ID` | Recurring subscription Price IDs |
| `STRIPE_PACK_100_PRICE_ID`, `STRIPE_PACK_500_PRICE_ID`, `STRIPE_PACK_1500_PRICE_ID` | One-time Top-Up Pack Price IDs |
| `STRIPE_ADAPTIVE_PRICING`, `STRIPE_AUTOMATIC_TAX` | Optional `"true"` flags for Checkout |
| `GITHUB_RELEASES_TOKEN` *(or `GITHUB_TOKEN`)* | Optional token for GitHub release lookup in `/api/desktop/version` & `/api/desktop/download` |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` locally or `https://contexta-jet.vercel.app` in production |

#### `apps/desktop/.env`

- `VITE_API_BASE_URL` (`http://localhost:3000` locally; defaults to `https://contexta-jet.vercel.app` in packaged builds)
- `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`
- Optional `CONTEXTA_UI_URL` to override the OTA renderer URL

#### `apps/admin/.env.local`

- `ADMIN_EMAILS` — comma-separated allowlist of Super Admin Google account emails
- `CONTEXTA_WEB_URL` — connected `apps/web` base URL (`https://contexta-jet.vercel.app`)
- Firebase Client + Admin SDK variables, `STRIPE_SECRET_KEY`, `STRIPE_PRO_PRICE_ID`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GITHUB_RELEASES_TOKEN`

### 4. Run Locally

```bash
# 1. Web & API (http://localhost:3000)
npm run dev:web

# 2. Desktop Electron app (requires dev:web or VITE_API_BASE_URL target)
npm run dev:desktop

# 3. Super Admin console (http://localhost:3001)
npm run dev:admin
```

### 5. Local Stripe Webhooks

Forward Stripe events to `apps/web`:

```bash
stripe listen --forward-to http://localhost:3000/api/stripe/webhook
```

Configure your Stripe webhook endpoint (local or `https://contexta-jet.vercel.app/api/stripe/webhook`) for:
- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `invoice.paid`
- `customer.subscription.updated`
- `customer.subscription.deleted`

---

## Desktop Native Addon, OTA UI & macOS Release Flow

### Syncing OTA Renderer Updates to Web

Because `apps/desktop` loads its renderer UI from `https://contexta-jet.vercel.app/desktop/index.html` (with cache-busting, automatic ETag refresh on hide, and a tray **Reload Latest UI** action), UI-only updates do not require users to re-download the `.dmg`:

```bash
npm run sync:desktop-ota
git add apps/web/public/desktop && git commit -m "chore: sync desktop OTA bundle" && git push
```

### Building Native Addon & macOS `.dmg`

```bash
# Recompile Objective-C++ macOS Accessibility & paste-back addon (universal arm64 + x86_64)
npm --prefix apps/desktop run build:native

# Build Electron main + Vite renderer and package macOS DMG into apps/desktop/release/
npm --prefix apps/desktop run package:mac
```

---

## Deployment

- **Firestore Security Rules:** Deploy [firestore.rules](file:///Users/mohamedshakheen/Documents/Contexta/firestore.rules) to Firebase (`firebase deploy --only firestore:rules`).
- **`apps/web` & `apps/admin` on Vercel:** Both apps run as independent Vercel projects pointing to Root Directory `apps/web` and `apps/admin` on Node `22.x` (`next build --webpack`). Configure all environment variables in each Vercel project's Settings before triggering production deployments.
