import { NextResponse, type NextRequest } from "next/server";
import Stripe from "stripe";
import { verifySuperAdmin } from "@/lib/admin-auth";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { adminErrorResponse, timestampToIso } from "@/lib/http";
import type { StripeOverviewResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await verifySuperAdmin(req);
    const secretKey = process.env.STRIPE_SECRET_KEY;
    const db = getAdminDb();

    const eventsSnap = await db
      .collection("stripe_events")
      .orderBy("processedAt", "desc")
      .limit(30)
      .get();

    const webhookEvents = eventsSnap.docs.map((doc) => {
      const d = doc.data();
      return {
        id: doc.id,
        type: typeof d.type === "string" ? d.type : "unknown",
        processedAt: timestampToIso(d.processedAt),
      };
    });

    if (!secretKey) {
      const empty: StripeOverviewResponse = {
        configured: false,
        mode: "unconfigured",
        summary: {
          paidSessionsCount: 0,
          grossPaidCents: 0,
          currency: "usd",
          activeSubscriptionsCount: 0,
          customersCount: 0,
        },
        sessions: [],
        subscriptions: [],
        webhookEvents,
      };
      return NextResponse.json(empty);
    }

    const stripe = new Stripe(secretKey);
    const [sessionsList, subscriptionsList, customersList] = await Promise.all([
      stripe.checkout.sessions.list({ limit: 25 }),
      stripe.subscriptions.list({ limit: 25, expand: ["data.customer"] }),
      stripe.customers.list({ limit: 100 }),
    ]);

    let paidSessionsCount = 0;
    let grossPaidCents = 0;
    let defaultCurrency = "usd";

    const sessions = sessionsList.data.map((s) => {
      if (s.payment_status === "paid") {
        paidSessionsCount += 1;
        grossPaidCents += s.amount_total ?? 0;
        if (s.currency) defaultCurrency = s.currency;
      }
      const customerId =
        typeof s.customer === "string" ? s.customer : s.customer?.id ?? null;

      return {
        id: s.id,
        uid: s.client_reference_id ?? s.metadata?.uid ?? null,
        customerEmail: s.customer_details?.email ?? s.customer_email ?? null,
        customerId,
        amountTotal: s.amount_total ?? null,
        currency: s.currency ?? null,
        paymentStatus: s.payment_status,
        status: s.status ?? null,
        mode: s.mode,
        createdAt: new Date(s.created * 1000).toISOString(),
      };
    });

    const subscriptions = subscriptionsList.data.map((sub) => {
      const custObj =
        typeof sub.customer === "object" && sub.customer && !("deleted" in sub.customer)
          ? sub.customer
          : null;
      const customerId =
        typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? null;

      return {
        id: sub.id,
        customerId,
        customerEmail: custObj?.email ?? null,
        status: sub.status,
        currentPeriodEnd:
          "current_period_end" in sub && typeof sub.current_period_end === "number"
            ? new Date(sub.current_period_end * 1000).toISOString()
            : null,
        cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
      };
    });

    const activeSubscriptionsCount = subscriptions.filter(
      (s) => s.status === "active" || s.status === "trialing"
    ).length;

    const payload: StripeOverviewResponse = {
      configured: true,
      mode: secretKey.startsWith("sk_live_") ? "live" : "test",
      summary: {
        paidSessionsCount,
        grossPaidCents,
        currency: defaultCurrency,
        activeSubscriptionsCount,
        customersCount: customersList.data.length,
      },
      sessions,
      subscriptions,
      webhookEvents,
    };

    return NextResponse.json(payload);
  } catch (err) {
    return adminErrorResponse(err, "GET /api/admin/stripe");
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySuperAdmin(req);
    const secretKey = process.env.STRIPE_SECRET_KEY;
    if (!secretKey) {
      return NextResponse.json({ error: "STRIPE_NOT_CONFIGURED" }, { status: 400 });
    }

    const body = (await req.json()) as { sessionId?: string };
    if (!body.sessionId) {
      return NextResponse.json({ error: "MISSING_SESSION_ID" }, { status: 400 });
    }

    const stripe = new Stripe(secretKey);
    const session = await stripe.checkout.sessions.retrieve(body.sessionId);

    if (session.payment_status !== "paid") {
      return NextResponse.json(
        {
          error: "SESSION_NOT_PAID",
          message: `Session payment_status is "${session.payment_status}".`,
        },
        { status: 400 }
      );
    }

    let uid = session.client_reference_id ?? session.metadata?.uid ?? null;
    if (!uid) {
      const email = session.customer_details?.email ?? session.customer_email;
      if (email) {
        try {
          const authUser = await getAdminAuth().getUserByEmail(email);
          uid = authUser.uid;
        } catch {
          // Leave uid null if no matching user exists.
        }
      }
    }

    if (!uid) {
      return NextResponse.json(
        {
          error: "USER_NOT_FOUND",
          message: "Could not resolve a Firebase user for this Checkout Session.",
        },
        { status: 404 }
      );
    }

    const customerId =
      typeof session.customer === "string"
        ? session.customer
        : session.customer?.id ?? null;

    const db = getAdminDb();
    const userRef = db.collection("users").doc(uid);

    const PLAN_CREDITS: Record<"plus" | "pro" | "max", number> = {
      plus: 300,
      pro: 1200,
      max: 3500,
    };
    const PACK_CREDITS: Record<"pack_100" | "pack_500" | "pack_1500", number> = {
      pack_100: 100,
      pack_500: 500,
      pack_1500: 1500,
    };

    const metaKind = session.metadata?.kind;
    if (metaKind === "topup" || session.mode === "payment") {
      const packId =
        session.metadata?.packId === "pack_100" ||
        session.metadata?.packId === "pack_500" ||
        session.metadata?.packId === "pack_1500"
          ? session.metadata.packId
          : "pack_500";
      const creditGrant = PACK_CREDITS[packId];
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        const prevTopup =
          typeof snap.data()?.topupCreditsRemaining === "number"
            ? (snap.data()?.topupCreditsRemaining as number)
            : 0;
        tx.set(
          userRef,
          {
            topupCreditsRemaining: prevTopup + creditGrant,
            ...(customerId ? { stripeCustomerId: customerId } : {}),
          },
          { merge: true }
        );
      });
    } else {
      const planId =
        session.metadata?.planId === "plus" ||
        session.metadata?.planId === "pro" ||
        session.metadata?.planId === "max"
          ? session.metadata.planId
          : "pro";
      await userRef.set(
        {
          plan: planId,
          subscriptionCreditsRemaining: PLAN_CREDITS[planId],
          subscriptionStatus: "active",
          ...(customerId ? { stripeCustomerId: customerId } : {}),
        },
        { merge: true }
      );
    }

    return NextResponse.json({ ok: true, uid, customerId });
  } catch (err) {
    return adminErrorResponse(err, "POST /api/admin/stripe");
  }
}

