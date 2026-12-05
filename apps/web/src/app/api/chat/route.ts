import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import {
  AuthError,
  InsufficientCreditsError,
  applyCreditSpendInTx,
  ensureUserRecord,
  verifyBearerToken,
} from "@/lib/auth";
import { CREDIT_COSTS, getGeminiModelOrderForPlan, isPaidPlan } from "@/lib/billing";
import { getAdminDb } from "@/lib/firebase-admin";
import { generateFollowUpReply } from "@/lib/gemini";
import { resolvePersonaPrompt } from "@/lib/personas";
import { corsPreflightResponse } from "@/lib/cors";
import type { CaptureMode, ChatMessage, ChatRequestBody, PersonaId } from "@/lib/types";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflightResponse();
}

export async function POST(req: NextRequest) {
  try {
    const decoded = await verifyBearerToken(req);
    const uid = decoded.uid;

    const body = (await req.json()) as Partial<ChatRequestBody>;
    const captureId = body.captureId?.trim();
    const question = body.question?.trim();
    const actionLabel = body.actionLabel?.trim();

    if (!captureId || !question) {
      return NextResponse.json(
        { error: "INVALID_INPUT", message: "captureId and question are required." },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const userState = await ensureUserRecord(uid, decoded.email ?? "");
    const creditCost = CREDIT_COSTS.chat_followup;

    if (userState.totalCreditsRemaining < creditCost) {
      return NextResponse.json(
        {
          error: "INSUFFICIENT_CREDITS",
          requiredCredits: creditCost,
          remainingCredits: userState.totalCreditsRemaining,
          upgradeRequired: true,
        },
        { status: 402 }
      );
    }

    const captureRef = db.collection("captures").doc(captureId);
    const [captureSnap, settingsSnap] = await Promise.all([
      captureRef.get(),
      db.collection("settings").doc(uid).get(),
    ]);

    if (!captureSnap.exists) {
      return NextResponse.json({ error: "CAPTURE_NOT_FOUND" }, { status: 404 });
    }

    const capture = captureSnap.data()!;
    if (capture.userId !== uid) {
      return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
    }

    const customSystemPrompt =
      typeof settingsSnap.data()?.customSystemPrompt === "string"
        ? (settingsSnap.data()?.customSystemPrompt as string)
        : "";

    const { systemInstruction } = resolvePersonaPrompt(
      (capture.personaUsed as PersonaId | undefined) ?? "strategist",
      customSystemPrompt,
      isPaidPlan(userState.plan)
    );

    const history = Array.isArray(capture.messages) ? (capture.messages as ChatMessage[]) : [];

    const fullSource =
      typeof capture.sourceContent === "string" && capture.sourceContent.trim().length > 0
        ? capture.sourceContent
        : typeof capture.sourcePreview === "string"
          ? capture.sourcePreview
          : "";

    const answer = await generateFollowUpReply({
      mode: (capture.mode as CaptureMode) ?? "text",
      sourcePreview: fullSource,
      expandedContext: typeof capture.expandedContext === "string" ? capture.expandedContext : "",
      history,
      question,
      personaInstruction: systemInstruction,
      preferredModels: getGeminiModelOrderForPlan(userState.plan),
    });

    const savedUserContent = actionLabel || question;
    const now = Timestamp.now();
    const userRef = db.collection("users").doc(uid);

    const creditSummary = await db.runTransaction(async (tx) => {
      const userSnap = await tx.get(userRef);
      const userData = userSnap.data() ?? {};
      const nextCredits = applyCreditSpendInTx({
        tx,
        db,
        uid,
        userData,
        cost: creditCost,
        reason: actionLabel ? `AI Action: ${actionLabel}` : "Follow-up chat",
      });

      tx.update(captureRef, {
        messages: FieldValue.arrayUnion(
          { role: "user", content: savedUserContent, createdAt: now },
          { role: "assistant", content: answer, createdAt: now }
        ),
      });

      return nextCredits;
    });

    return NextResponse.json({
      answer,
      creditsUsed: creditCost,
      totalCreditsRemaining: creditSummary.totalCreditsRemaining,
      subscriptionCreditsRemaining: creditSummary.subscriptionCreditsRemaining,
      topupCreditsRemaining: creditSummary.topupCreditsRemaining,
      plan: creditSummary.plan,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof InsufficientCreditsError) {
      return NextResponse.json(
        {
          error: "INSUFFICIENT_CREDITS",
          requiredCredits: err.requiredCredits,
          remainingCredits: err.remainingCredits,
          upgradeRequired: true,
        },
        { status: 402 }
      );
    }
    console.error("[POST /api/chat] Error:", err);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Failed to generate reply." },
      { status: 500 }
    );
  }
}

