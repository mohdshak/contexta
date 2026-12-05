import { NextResponse, type NextRequest } from "next/server";
import Stripe from "stripe";
import { FieldValue } from "firebase-admin/firestore";
import { getUtcMonthString, normalizeUserCreditsFromData } from "@/lib/auth";
import {
  PLANS,
  TOPUP_PACKS,
  type PackId,
  type PaidPlanId,
  resolvePackByStripePriceId,
  resolvePlanByStripePriceId,
} from "@/lib/billing";
import { getAdminDb } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

function extractCustomerId(
  customer: string | Stripe.Customer | Stripe.DeletedCustomer | null | undefined
): string | null {
  if (!customer) return null;
  return typeof customer === "string" ? customer : customer.id ?? null;
}

function toIsoFromUnix(seconds: unknown): string | null {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
    ? new Date(seconds * 1000).toISOString()
    : null;
}

function extractSubscriptionPeriodEnd(sub: Stripe.Subscription): string | null {
  const firstItem = sub.items?.data?.[0] as unknown as { current_period_end?: number } | undefined;
  const subRecord = sub as unknown as { current_period_end?: number };
  return toIsoFromUnix(firstItem?.current_period_end ?? subRecord.current_period_end);
}

function extractSubscriptionPriceId(sub: Stripe.Subscription): string | null {
  return sub.items?.data?.[0]?.price?.id ?? null;
}

function extractInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const invRecord = invoice as unknown as {
    subscription?: string | { id?: string } | null;
    parent?: {
      subscription_details?: {
        subscription?: string | { id?: string } | null;
      };
    };
  };
  const nested = invRecord.parent?.subscription_details?.subscription;
  if (typeof nested === "string") return nested;
  if (nested && typeof nested === "object" && typeof nested.id === "string") return nested.id;
  if (typeof invRecord.subscription === "string") return invRecord.subscription;
  if (invRecord.subscription && typeof invRecord.subscription.id === "string") {
    return invRecord.subscription.id;
  }
  return null;
}

async function resolveUidByCustomerId(customerId: string | null): Promise<string | null> {
  if (!customerId) return null;
  const db = getAdminDb();
  const snap = await db
    .collection("users")
    .where("stripeCustomerId", "==", customerId)
    .limit(1)
    .get();
  return snap.docs[0]?.id ?? null;
}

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

  // Pre-resolve Stripe relationships outside the Firestore transaction so the tx stays fast & clean.
  type ResolvedAction =
    | {
        kind: "topup";
        uid: string;
        customerId: string | null;
        packId: PackId;
      }
    | {
        kind: "subscription_grant";
        uid: string;
        customerId: string | null;
        subscriptionId: string | null;
        planId: PaidPlanId;
        invoiceId: string | null;
        currentPeriodEnd: string | null;
        subscriptionStatus: string;
        reason: string;
        ledgerType: "grant" | "refill";
      }
    | {
        kind: "subscription_sync";
        uid: string;
        customerId: string | null;
        subscriptionId: string;
        planId: PaidPlanId | "free";
        subscriptionStatus: string;
        currentPeriodEnd: string | null;
        cancelAtPeriodEnd: boolean;
      };

  let resolvedAction: ResolvedAction | null = null;

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      const customerId = extractCustomerId(session.customer);
      const uid =
        session.client_reference_id ??
        session.metadata?.uid ??
        (await resolveUidByCustomerId(customerId));

      if (uid) {
        let priceId: string | null = null;
        try {
          const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 5 });
          priceId = lineItems.data[0]?.price?.id ?? null;
        } catch {
          // Metadata fallback handles missing line item lookup cleanly.
        }

        const metaKind = session.metadata?.kind;
        const metaPack = session.metadata?.packId as PackId | undefined;
        const resolvedPack =
          (metaPack && metaPack in TOPUP_PACKS ? metaPack : null) ??
          resolvePackByStripePriceId(priceId);

        if (metaKind === "topup" || (session.mode === "payment" && resolvedPack)) {
          const packId = resolvedPack ?? "pack_500";
          resolvedAction = {
            kind: "topup",
            uid,
            customerId,
            packId,
          };
        } else {
          const metaPlan = session.metadata?.planId as PaidPlanId | undefined;
          let planId: PaidPlanId =
            (metaPlan && (metaPlan === "plus" || metaPlan === "pro" || metaPlan === "max")
              ? metaPlan
              : null) ??
            resolvePlanByStripePriceId(priceId) ??
            "pro";

          const subscriptionId =
            typeof session.subscription === "string"
              ? session.subscription
              : session.subscription?.id ?? null;
          let currentPeriodEnd: string | null = null;
          let subscriptionStatus = "active";

          if (subscriptionId) {
            try {
              const sub = await stripe.subscriptions.retrieve(subscriptionId);
              const subPriceId = extractSubscriptionPriceId(sub);
              planId = resolvePlanByStripePriceId(subPriceId) ?? planId;
              currentPeriodEnd = extractSubscriptionPeriodEnd(sub);
              subscriptionStatus = sub.status;
            } catch {
              // Keep checkout metadata defaults.
            }
          }

          const invoiceId =
            typeof session.invoice === "string"
              ? session.invoice
              : session.invoice?.id ?? null;

          resolvedAction = {
            kind: "subscription_grant",
            uid,
            customerId,
            subscriptionId,
            planId,
            invoiceId,
            currentPeriodEnd,
            subscriptionStatus,
            reason: `Subscribed to ${PLANS[planId].name}`,
            ledgerType: "grant",
          };
        }
      }
    } else if (event.type === "invoice.paid") {
      const invoice = event.data.object as Stripe.Invoice;
      const customerId = extractCustomerId(invoice.customer);
      const subscriptionId = extractInvoiceSubscriptionId(invoice);

      if (subscriptionId) {
        let sub: Stripe.Subscription | null = null;
        try {
          sub = await stripe.subscriptions.retrieve(subscriptionId);
        } catch {
          sub = null;
        }

        const uid =
          sub?.metadata?.uid ?? (await resolveUidByCustomerId(customerId));
        if (uid) {
          const linePriceId =
            (invoice.lines?.data?.[0] as unknown as { price?: { id?: string } })?.price?.id ??
            (sub ? extractSubscriptionPriceId(sub) : null);
          const metaPlan = sub?.metadata?.planId as PaidPlanId | undefined;
          const planId: PaidPlanId =
            resolvePlanByStripePriceId(linePriceId) ??
            (metaPlan && (metaPlan === "plus" || metaPlan === "pro" || metaPlan === "max")
              ? metaPlan
              : "pro");

          const linePeriodEnd = invoice.lines?.data?.[0]?.period?.end;
          const currentPeriodEnd =
            toIsoFromUnix(linePeriodEnd) ?? (sub ? extractSubscriptionPeriodEnd(sub) : null);

          resolvedAction = {
            kind: "subscription_grant",
            uid,
            customerId,
            subscriptionId,
            planId,
            invoiceId: invoice.id ?? null,
            currentPeriodEnd,
            subscriptionStatus: sub?.status ?? "active",
            reason: `Monthly renewal (${PLANS[planId].name})`,
            ledgerType: "refill",
          };
        }
      }
    } else if (
      event.type === "customer.subscription.updated" ||
      event.type === "customer.subscription.deleted"
    ) {
      const sub = event.data.object as Stripe.Subscription;
      const customerId = extractCustomerId(sub.customer);
      const uid =
        sub.metadata?.uid ?? (await resolveUidByCustomerId(customerId));
      if (uid) {
        const isEnded =
          event.type === "customer.subscription.deleted" ||
          sub.status === "canceled" ||
          sub.status === "unpaid" ||
          sub.status === "incomplete_expired";

        let planId: PaidPlanId | "free" = "free";
        if (!isEnded) {
          const priceId = extractSubscriptionPriceId(sub);
          const metaPlan = sub.metadata?.planId as PaidPlanId | undefined;
          planId =
            resolvePlanByStripePriceId(priceId) ??
            (metaPlan && (metaPlan === "plus" || metaPlan === "pro" || metaPlan === "max")
              ? metaPlan
              : "pro");
        }

        resolvedAction = {
          kind: "subscription_sync",
          uid,
          customerId,
          subscriptionId: sub.id,
          planId,
          subscriptionStatus: sub.status,
          currentPeriodEnd: extractSubscriptionPeriodEnd(sub),
          cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
        };
      }
    }
  } catch (err) {
    console.error("[POST /api/stripe/webhook] Pre-resolution error:", err);
  }

  const db = getAdminDb();
  const eventRef = db.collection("stripe_events").doc(event.id);
  const currentMonthUtc = getUtcMonthString();

  try {
    const alreadyProcessed = await db.runTransaction(async (tx) => {
      const existingEvent = await tx.get(eventRef);
      if (existingEvent.exists) {
        return true;
      }

      if (resolvedAction) {
        const userRef = db.collection("users").doc(resolvedAction.uid);
        const userSnap = await tx.get(userRef);
        const userData = userSnap.data() ?? {};
        const normalized = normalizeUserCreditsFromData(userData);

        if (resolvedAction.kind === "topup") {
          const pack = TOPUP_PACKS[resolvedAction.packId];
          const nextTopup = normalized.topupCreditsRemaining + pack.credits;
          tx.set(
            userRef,
            {
              topupCreditsRemaining: nextTopup,
              subscriptionCreditsRemaining: normalized.subscriptionCreditsRemaining,
              ...(resolvedAction.customerId ? { stripeCustomerId: resolvedAction.customerId } : {}),
            },
            { merge: true }
          );

          tx.set(db.collection("credit_ledger").doc(), {
            userId: resolvedAction.uid,
            type: "topup",
            amount: pack.credits,
            bucket: "topup",
            reason: `Purchased ${pack.name} add-on`,
            planAfter: normalized.plan,
            subscriptionAfter: normalized.subscriptionCreditsRemaining,
            topupAfter: nextTopup,
            createdAt: FieldValue.serverTimestamp(),
          });
        } else if (resolvedAction.kind === "subscription_grant") {
          const alreadyCreditedInvoice =
            Boolean(resolvedAction.invoiceId) &&
            userData.lastCreditedInvoiceId === resolvedAction.invoiceId;

          const nextSubCredits = alreadyCreditedInvoice
            ? normalized.subscriptionCreditsRemaining
            : PLANS[resolvedAction.planId].monthlyCredits;

          tx.set(
            userRef,
            {
              plan: resolvedAction.planId,
              subscriptionCreditsRemaining: nextSubCredits,
              topupCreditsRemaining: normalized.topupCreditsRemaining,
              creditResetCycle: currentMonthUtc,
              subscriptionStatus: resolvedAction.subscriptionStatus,
              cancelAtPeriodEnd: false,
              ...(resolvedAction.currentPeriodEnd
                ? { currentPeriodEnd: resolvedAction.currentPeriodEnd }
                : {}),
              ...(resolvedAction.customerId ? { stripeCustomerId: resolvedAction.customerId } : {}),
              ...(resolvedAction.subscriptionId
                ? { stripeSubscriptionId: resolvedAction.subscriptionId }
                : {}),
              ...(resolvedAction.invoiceId
                ? { lastCreditedInvoiceId: resolvedAction.invoiceId }
                : {}),
            },
            { merge: true }
          );

          if (!alreadyCreditedInvoice) {
            tx.set(db.collection("credit_ledger").doc(), {
              userId: resolvedAction.uid,
              type: resolvedAction.ledgerType,
              amount: PLANS[resolvedAction.planId].monthlyCredits,
              bucket: "subscription",
              reason: resolvedAction.reason,
              planAfter: resolvedAction.planId,
              subscriptionAfter: nextSubCredits,
              topupAfter: normalized.topupCreditsRemaining,
              createdAt: FieldValue.serverTimestamp(),
            });
          }
        } else if (resolvedAction.kind === "subscription_sync") {
          const nextPlan = resolvedAction.planId;
          const nextSubCredits =
            nextPlan === "free"
              ? Math.min(normalized.subscriptionCreditsRemaining, PLANS.free.monthlyCredits)
              : normalized.subscriptionCreditsRemaining;

          tx.set(
            userRef,
            {
              plan: nextPlan,
              subscriptionCreditsRemaining: nextSubCredits,
              subscriptionStatus: resolvedAction.subscriptionStatus,
              cancelAtPeriodEnd: resolvedAction.cancelAtPeriodEnd,
              ...(resolvedAction.currentPeriodEnd
                ? { currentPeriodEnd: resolvedAction.currentPeriodEnd }
                : {}),
              ...(resolvedAction.customerId ? { stripeCustomerId: resolvedAction.customerId } : {}),
              stripeSubscriptionId: nextPlan === "free" ? null : resolvedAction.subscriptionId,
            },
            { merge: true }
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

