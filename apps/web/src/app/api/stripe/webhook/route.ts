import { NextResponse, type NextRequest } from "next/server";
import Stripe from "stripe";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!stripeSecretKey || !webhookSecret) {
    return NextResponse.json(
      { error: "STRIPE_WEBHOOK_NOT_CONFIGURED" },
      { status: 500 }
    );
  }

  const signature = req.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "MISSING_SIGNATURE" }, { status: 400 });
  }

  // Read unparsed raw body before signature verification.
  const rawBody = await req.text();
  const stripe = new Stripe(stripeSecretKey);

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    console.error("[POST /api/stripe/webhook] Signature verification failed:", err);
    return NextResponse.json({ error: "INVALID_SIGNATURE" }, { status: 400 });
  }

  const db = getAdminDb();
  const eventRef = db.collection("stripe_events").doc(event.id);

  try {
    const alreadyProcessed = await db.runTransaction(async (tx) => {
      const existingEvent = await tx.get(eventRef);
      if (existingEvent.exists) {
        return true;
      }

      if (event.type === "checkout.session.completed") {
        const session = event.data.object as Stripe.Checkout.Session;
        const uid = session.client_reference_id ?? session.metadata?.uid;
        const stripeCustomerId =
          typeof session.customer === "string"
            ? session.customer
            : session.customer?.id ?? null;

        if (uid) {
          const userRef = db.collection("users").doc(uid);
          tx.set(
            userRef,
            {
              plan: "pro",
              ...(stripeCustomerId ? { stripeCustomerId } : {}),
            },
            { merge: true }
          );
        } else {
          console.warn(
            `[POST /api/stripe/webhook] checkout.session.completed missing uid for session ${session.id}`
          );
        }
      }

      tx.set(eventRef, {
        type: event.type,
        processedAt: FieldValue.serverTimestamp(),
      });

      return false;
    });

    return NextResponse.json({ received: true, duplicate: alreadyProcessed });
  } catch (err) {
    console.error("[POST /api/stripe/webhook] Processing error:", err);
    return NextResponse.json({ error: "WEBHOOK_PROCESSING_FAILED" }, { status: 500 });
  }
}

