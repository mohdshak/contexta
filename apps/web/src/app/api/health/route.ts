import { NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const envCheck = {
    node: process.version,
    hasFirebaseProjectId: Boolean(process.env.FIREBASE_PROJECT_ID),
    hasFirebaseClientEmail: Boolean(process.env.FIREBASE_CLIENT_EMAIL),
    hasFirebasePrivateKey: Boolean(process.env.FIREBASE_PRIVATE_KEY),
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    hasStripeSecret: Boolean(process.env.STRIPE_SECRET_KEY),
    hasStripePriceId: Boolean(process.env.STRIPE_PRO_PRICE_ID),
  };

  try {
    getAdminAuth();
    getAdminDb();
    return NextResponse.json({ ok: true, adminInitialized: true, ...envCheck });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        adminInitialized: false,
        error: err instanceof Error ? err.message : String(err),
        ...envCheck,
      },
      { status: 500 }
    );
  }
}

