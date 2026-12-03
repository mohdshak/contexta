# Contexta

*Click anywhere on your screen. Understand everything.*

Contexta is an always-on-top floating desktop AI assistant (`apps/desktop`) paired with a Next.js App Router backend, searchable history dashboard, and Stripe monetization layer (`apps/web`).

## Architecture

- **`apps/web`** — Next.js App Router, Firebase Auth + Cloud Firestore, Gemini (`gemini-2.5-flash`) API routes (`/api/analyze`, `/api/chat`), Stripe Checkout & Webhooks (`/api/stripe/checkout`, `/api/stripe/webhook`), `/auth/desktop` deep-link bridge, and `/dashboard`.
- **`apps/desktop`** — Electron + React + Tailwind floating pill, global hotkey (`Cmd/Ctrl+Shift+Space`), interactive fullscreen crosshair region cropper, client-side JPEG compression (max `1440px`, `0.75` quality), and live Firestore sync.
- **`firestore.rules`** — Cloud Firestore security rules.

## Local Development

### 1. Configure Environment Variables

Copy the example env files and fill in your Firebase, Gemini, and Stripe credentials:

```bash
cp apps/web/.env.example apps/web/.env.local
cp apps/desktop/.env.example apps/desktop/.env
```

### 2. Run the Web & API Server

```bash
npm run dev:web
```

### 3. Run the Electron Desktop App

```bash
npm run dev:desktop
```

### 4. Test Stripe Webhooks Locally

```bash
stripe listen --forward-to http://localhost:3000/api/stripe/webhook
```

Copy the printed webhook signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET` in `apps/web/.env.local`.

## Deploying `apps/web` to Vercel

1. Import `mohdshak/contexta` in Vercel.
2. Set **Root Directory** to `apps/web`.
3. Add all environment variables from `apps/web/.env.example` in Vercel Project Settings (updating `NEXT_PUBLIC_APP_URL` to your live `https://...vercel.app` URL).
4. Point your Stripe Webhook endpoint to `https://<your-domain>/api/stripe/webhook` listening for `checkout.session.completed`.

