import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  AuthError,
  InsufficientCreditsError,
  applyCreditSpendInTx,
  ensureUserRecord,
  verifyBearerToken,
} from "@/lib/auth";
import {
  getCreditCostForMode,
  getGeminiModelOrderForPlan,
  isPaidPlan,
} from "@/lib/billing";
import { getAdminDb } from "@/lib/firebase-admin";
import {
  InvalidInputError,
  UrlRequiresCaptureError,
  analyzeCapture,
} from "@/lib/gemini";
import { resolvePersonaPrompt } from "@/lib/personas";
import { corsPreflightResponse } from "@/lib/cors";
import type { AnalyzeRequestBody, CaptureMode, PersonaId } from "@/lib/types";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflightResponse();
}

const VALID_MODES = new Set<CaptureMode>(["text", "url", "region", "screen"]);

function buildSourcePreview(body: AnalyzeRequestBody): string {
  if (body.mode === "text" && body.content) {
    const collapsed = body.content.trim().replace(/\s+/g, " ");
    return collapsed.length > 140 ? `${collapsed.slice(0, 137)}...` : collapsed;
  }
  if (body.mode === "url" && body.url) {
    return body.url.trim();
  }
  if (body.mode === "region") {
    return "Cropped region screenshot";
  }
  return "Full screen capture";
}

export async function POST(req: NextRequest) {
  try {
    const decoded = await verifyBearerToken(req);
    const uid = decoded.uid;
    const email = decoded.email ?? "";

    const body = (await req.json()) as Partial<AnalyzeRequestBody>;
    if (!body.mode || !VALID_MODES.has(body.mode)) {
      return NextResponse.json(
        { error: "INVALID_MODE", message: "mode must be one of text, url, region, or screen." },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const userState = await ensureUserRecord(uid, email);
    const creditCost = getCreditCostForMode(body.mode);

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

    const settingsSnap = await db.collection("settings").doc(uid).get();
    const settingsData = settingsSnap.data() ?? {};

    const requestedPersona =
      (body.persona as PersonaId | undefined) ??
      (settingsData.activePersona as PersonaId | undefined) ??
      "strategist";

    const customSystemPrompt =
      typeof settingsData.customSystemPrompt === "string"
        ? settingsData.customSystemPrompt
        : "";

    const { personaUsed, systemInstruction } = resolvePersonaPrompt(
      requestedPersona,
      customSystemPrompt,
      isPaidPlan(userState.plan)
    );

    const analysis = await analyzeCapture({
      mode: body.mode,
      content: body.content,
      url: body.url,
      imageBase64: body.imageBase64,
      personaInstruction: systemInstruction,
      preferredModels: getGeminiModelOrderForPlan(userState.plan),
    });

    const userRef = db.collection("users").doc(uid);
    const captureRef = db.collection("captures").doc();
    const sourcePreview = buildSourcePreview(body as AnalyzeRequestBody);

    const creditSummary = await db.runTransaction(async (tx) => {
      const userSnap = await tx.get(userRef);
      const userData = userSnap.data() ?? {};
      const nextCredits = applyCreditSpendInTx({
        tx,
        db,
        uid,
        userData,
        cost: creditCost,
        reason: `Capture (${body.mode})`,
        incrementDailyCounter: true,
      });

      const sourceContent =
        body.mode === "text" && body.content ? body.content.trim().slice(0, 6000) : undefined;

      tx.set(captureRef, {
        userId: uid,
        mode: body.mode,
        sourcePreview,
        ...(sourceContent ? { sourceContent } : {}),
        personaUsed,
        expandedContext: analysis.expandedContext,
        suggestedQuestions: analysis.suggestedQuestions,
        suggestedActions: analysis.suggestedActions,
        messages: [],
        pinned: false,
        creditsUsed: creditCost,
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.set(
        db.collection("settings").doc(uid),
        {
          desktopConnected: true,
          desktopLastSeenAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return nextCredits;
    });

    return NextResponse.json({
      captureId: captureRef.id,
      expandedContext: analysis.expandedContext,
      suggestedQuestions: analysis.suggestedQuestions,
      suggestedActions: analysis.suggestedActions,
      creditsUsed: creditCost,
      remainingQuota: creditSummary.totalCreditsRemaining,
      totalCreditsRemaining: creditSummary.totalCreditsRemaining,
      subscriptionCreditsRemaining: creditSummary.subscriptionCreditsRemaining,
      topupCreditsRemaining: creditSummary.topupCreditsRemaining,
      plan: creditSummary.plan,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof UrlRequiresCaptureError) {
      return NextResponse.json({ error: "URL_REQUIRES_CAPTURE" }, { status: 422 });
    }
    if (err instanceof InvalidInputError) {
      return NextResponse.json({ error: "INVALID_INPUT", message: err.message }, { status: 400 });
    }
    if (err instanceof InsufficientCreditsError || (err instanceof Error && err.message === "QUOTA_EXCEEDED")) {
      const requiredCredits = err instanceof InsufficientCreditsError ? err.requiredCredits : 1;
      const remainingCredits = err instanceof InsufficientCreditsError ? err.remainingCredits : 0;
      return NextResponse.json(
        {
          error: "INSUFFICIENT_CREDITS",
          requiredCredits,
          remainingCredits,
          upgradeRequired: true,
        },
        { status: 402 }
      );
    }

    console.error("[POST /api/analyze] Error:", err);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Failed to analyze capture." },
      { status: 500 }
    );
  }
}

