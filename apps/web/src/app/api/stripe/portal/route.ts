import { NextResponse, type NextRequest } from "next/server";
import Stripe from "stripe";
import { AuthError, ensureUserRecord, verifyBearerToken } from "@/lib/auth";
import { corsPreflightResponse } from "@/lib/cors";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflightResponse();
}

export async function POST(req: NextRequest) {
  try {
    const decoded = await verifyBearerToken(req);
    const stripeSecretKey = process.env.STRIPE_SECRET_KEY;

    if (!stripeSecretKey) {
      return NextResponse.json(
        { error: "STRIPE_NOT_CONFIGURED", message: "STRIPE_SECRET_KEY is not configured." },
        { status: 500 }
      );
    }

    const userState = await ensureUserRecord(decoded.uid, decoded.email ?? "");
    if (!userState.stripeCustomerId || !userState.stripeCustomerId.startsWith("cus_")) {
      return NextResponse.json(
        {
          error: "NO_STRIPE_CUSTOMER",
          message: "Start a subscription or purchase credits first to access the billing portal.",
        },
        { status: 400 }
      );
    }

    const stripe = new Stripe(stripeSecretKey);
    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || req.nextUrl.origin;

    const session = await stripe.billingPortal.sessions.create({
      customer: userState.stripeCustomerId,
      return_url: `${appUrl}/billing`,
    });

    return NextResponse.json({ portalUrl: session.url });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/stripe/portal] Error:", err);
    return NextResponse.json(
      {
        error: "PORTAL_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to open Stripe Customer Portal (ensure Customer Portal is enabled in Stripe Dashboard).",
      },
      { status: 500 }
    );
  }
}

