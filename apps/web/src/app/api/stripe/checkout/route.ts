import { NextResponse, type NextRequest } from "next/server";
import Stripe from "stripe";
import { AuthError, ensureUserRecord, verifyBearerToken } from "@/lib/auth";
import { getAdminDb } from "@/lib/firebase-admin";
import { corsPreflightResponse } from "@/lib/cors";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflightResponse();
}

export async function POST(req: NextRequest) {
  try {
    const decoded = await verifyBearerToken(req);
    const uid = decoded.uid;
    const email = decoded.email ?? "";

    const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
    const priceId = process.env.STRIPE_PRO_PRICE_ID;

    if (!stripeSecretKey || !priceId) {
      return NextResponse.json(
        { error: "STRIPE_NOT_CONFIGURED", message: "Stripe environment variables are missing." },
        { status: 500 }
      );
    }

    await ensureUserRecord(uid, email);

    const db = getAdminDb();
    const userSnap = await db.collection("users").doc(uid).get();
    const existingCustomerId = userSnap.data()?.stripeCustomerId;

    const stripe = new Stripe(stripeSecretKey);
    const price = await stripe.prices.retrieve(priceId);
    const checkoutMode: "subscription" | "payment" =
      price.type === "recurring" ? "subscription" : "payment";

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || req.nextUrl.origin;

    const session = await stripe.checkout.sessions.create({
      mode: checkoutMode,
      line_items: [{ price: priceId, quantity: 1 }],
      client_reference_id: uid,
      metadata: { uid },
      ...(typeof existingCustomerId === "string" && existingCustomerId.startsWith("cus_")
        ? { customer: existingCustomerId }
        : email
          ? { customer_email: email }
          : {}),
      success_url: `${appUrl}/dashboard?upgrade=success`,
      cancel_url: `${appUrl}/dashboard?upgrade=cancelled`,
    });

    if (!session.url) {
      return NextResponse.json(
        { error: "CHECKOUT_SESSION_FAILED", message: "Stripe did not return a checkout URL." },
        { status: 500 }
      );
    }

    return NextResponse.json({ checkoutUrl: session.url });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/stripe/checkout] Error:", err);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Failed to create Stripe Checkout session." },
      { status: 500 }
    );
  }
}

