import { NextResponse, type NextRequest } from "next/server";
import Stripe from "stripe";
import { AuthError, ensureUserRecord, verifyBearerToken } from "@/lib/auth";
import {
  PLANS,
  TOPUP_PACKS,
  type PackId,
  type PaidPlanId,
  resolveStripePriceForPack,
  resolveStripePriceForPlan,
} from "@/lib/billing";
import { corsPreflightResponse } from "@/lib/cors";
import { getAdminDb } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflightResponse();
}

interface CheckoutRequestBody {
  kind?: "subscription" | "topup";
  planId?: PaidPlanId;
  packId?: PackId;
  returnPath?: string;
  currency?: string;
}

const VALID_PAID_PLANS = new Set<PaidPlanId>(["plus", "pro", "max"]);
const VALID_PACKS = new Set<PackId>(["pack_100", "pack_500", "pack_1500"]);

const COUNTRY_TO_CURRENCY: Record<string, string> = {
  US: "usd",
  CA: "cad",
  GB: "gbp",
  AU: "aud",
  NZ: "nzd",
  IN: "inr",
  SG: "sgd",
  JP: "jpy",
  BR: "brl",
  MX: "mxn",
  CH: "chf",
  SE: "sek",
  NO: "nok",
  DK: "dkk",
  PL: "pln",
  MY: "myr",
  TH: "thb",
  AE: "aed",
  // Eurozone countries
  DE: "eur",
  FR: "eur",
  ES: "eur",
  IT: "eur",
  NL: "eur",
  BE: "eur",
  AT: "eur",
  PT: "eur",
  IE: "eur",
  FI: "eur",
  GR: "eur",
};

function detectPreferredCurrency(req: NextRequest, explicit?: string): string | null {
  const cleanExplicit = explicit?.trim().toLowerCase();
  if (cleanExplicit && /^[a-z]{3}$/.test(cleanExplicit)) {
    return cleanExplicit;
  }
  const country = req.headers.get("x-vercel-ip-country")?.trim().toUpperCase();
  if (country && country in COUNTRY_TO_CURRENCY) {
    return COUNTRY_TO_CURRENCY[country]!;
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const decoded = await verifyBearerToken(req);
    const uid = decoded.uid;
    const email = decoded.email ?? "";

    const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
    if (!stripeSecretKey) {
      return NextResponse.json(
        { error: "STRIPE_NOT_CONFIGURED", message: "STRIPE_SECRET_KEY is not configured." },
        { status: 500 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as CheckoutRequestBody;
    const kind: "subscription" | "topup" = body.kind === "topup" ? "topup" : "subscription";

    let priceId: string | null = null;
    let itemLabel = "";
    let envHint = "";
    const metadata: Record<string, string> = { uid, kind };

    if (kind === "topup") {
      const packId: PackId =
        body.packId && VALID_PACKS.has(body.packId) ? body.packId : "pack_500";
      priceId = resolveStripePriceForPack(packId);
      itemLabel = TOPUP_PACKS[packId].name;
      envHint = `STRIPE_${packId.toUpperCase()}_PRICE_ID`;
      metadata.packId = packId;
    } else {
      const planId: PaidPlanId =
        body.planId && VALID_PAID_PLANS.has(body.planId) ? body.planId : "pro";
      priceId = resolveStripePriceForPlan(planId);
      itemLabel = `${PLANS[planId].name} plan`;
      envHint = `STRIPE_${planId.toUpperCase()}_PRICE_ID`;
      metadata.planId = planId;
    }

    if (!priceId) {
      return NextResponse.json(
        {
          error: "STRIPE_PRICE_NOT_CONFIGURED",
          message: `Stripe price ID for ${itemLabel} is not set on the server (${envHint}).`,
        },
        { status: 503 }
      );
    }

    await ensureUserRecord(uid, email);

    const db = getAdminDb();
    const userSnap = await db.collection("users").doc(uid).get();
    const existingCustomerId = userSnap.data()?.stripeCustomerId;

    const stripe = new Stripe(stripeSecretKey);
    const price = await stripe.prices.retrieve(priceId, {
      expand: ["currency_options"],
    });
    const checkoutMode: "subscription" | "payment" =
      price.type === "recurring" ? "subscription" : "payment";

    if (kind === "topup" && checkoutMode !== "payment") {
      return NextResponse.json(
        {
          error: "STRIPE_PRICE_MISMATCH",
          message: `${envHint} must point to a one-time Stripe price, not recurring.`,
        },
        { status: 400 }
      );
    }

    // Activate local currency automatically if configured on this Stripe Price's currency_options.
    const preferredCurrency = detectPreferredCurrency(req, body.currency);
    const priceCurrencyOptions = price.currency_options ?? {};
    const matchedCurrency =
      preferredCurrency &&
      preferredCurrency !== price.currency.toLowerCase() &&
      Object.prototype.hasOwnProperty.call(priceCurrencyOptions, preferredCurrency)
        ? preferredCurrency
        : undefined;

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || req.nextUrl.origin;
    const safeReturnPath =
      typeof body.returnPath === "string" && body.returnPath.startsWith("/")
        ? body.returnPath
        : "/billing";

    const hasExistingCustomer =
      typeof existingCustomerId === "string" && existingCustomerId.startsWith("cus_");

    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: checkoutMode,
      line_items: [{ price: priceId, quantity: 1 }],
      client_reference_id: uid,
      metadata,
      locale: "auto",
      billing_address_collection: "auto",
      allow_promotion_codes: true,
      tax_id_collection: { enabled: true },
      ...(matchedCurrency ? { currency: matchedCurrency } : {}),
      ...(!matchedCurrency && process.env.STRIPE_ADAPTIVE_PRICING === "true"
        ? { adaptive_pricing: { enabled: true } }
        : {}),
      ...(process.env.STRIPE_AUTOMATIC_TAX === "true"
        ? { automatic_tax: { enabled: true } }
        : {}),
      ...(checkoutMode === "subscription" && metadata.planId
        ? {
            subscription_data: {
              metadata: {
                uid,
                planId: metadata.planId,
              },
            },
          }
        : {}),
      ...(hasExistingCustomer
        ? {
            customer: existingCustomerId,
            customer_update: {
              address: "auto",
              name: "auto",
            },
          }
        : email
          ? { customer_email: email }
          : {}),
      success_url: `${appUrl}${safeReturnPath}?upgrade=success&checkout=success&kind=${kind}`,
      cancel_url: `${appUrl}${safeReturnPath}?upgrade=cancelled&checkout=cancelled`,
    };

    const session = await stripe.checkout.sessions.create(sessionParams);

    if (!session.url) {
      return NextResponse.json(
        { error: "CHECKOUT_SESSION_FAILED", message: "Stripe did not return a checkout URL." },
        { status: 500 }
      );
    }

    return NextResponse.json({ checkoutUrl: session.url, mode: checkoutMode });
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

