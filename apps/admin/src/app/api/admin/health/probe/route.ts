import { NextResponse, type NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import Stripe from "stripe";
import { verifySuperAdmin } from "@/lib/admin-auth";
import { CONTEXTA_WEB_BASE_URL } from "@/lib/desktop-config";
import { getAdminDb } from "@/lib/firebase-admin";
import { adminErrorResponse } from "@/lib/http";
import type { ServiceProbeResult } from "@/lib/types";

export const dynamic = "force-dynamic";

async function probeHttp(name: string, url: string): Promise<ServiceProbeResult> {
  const start = Date.now();
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(7000) });
    return {
      name,
      target: url,
      ok: res.ok,
      status: res.status,
      latencyMs: Date.now() - start,
      detail: res.ok ? "Reachable" : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      name,
      target: url,
      ok: false,
      status: "ERR",
      latencyMs: Date.now() - start,
      detail: err instanceof Error ? err.message : "Request failed",
    };
  }
}

async function probeFirebase(): Promise<ServiceProbeResult> {
  const start = Date.now();
  try {
    await getAdminDb().collection("config").doc("desktop").get();
    return {
      name: "Firebase Firestore & Auth",
      target: process.env.FIREBASE_PROJECT_ID || "firestore",
      ok: true,
      status: "CONNECTED",
      latencyMs: Date.now() - start,
      detail: "Admin SDK read succeeded",
    };
  } catch (err) {
    return {
      name: "Firebase Firestore & Auth",
      target: process.env.FIREBASE_PROJECT_ID || "firestore",
      ok: false,
      status: "ERR",
      latencyMs: Date.now() - start,
      detail: err instanceof Error ? err.message : "Firestore failed",
    };
  }
}

async function probeStripe(): Promise<ServiceProbeResult> {
  const start = Date.now();
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    return {
      name: "Stripe Billing API",
      target: "api.stripe.com",
      ok: false,
      status: "UNCONFIGURED",
      latencyMs: 0,
      detail: "STRIPE_SECRET_KEY not set",
    };
  }
  try {
    const stripe = new Stripe(key);
    await stripe.balance.retrieve();
    return {
      name: "Stripe Billing API",
      target: key.startsWith("sk_live_") ? "Live Mode" : "Test Mode",
      ok: true,
      status: "CONNECTED",
      latencyMs: Date.now() - start,
      detail: "Balance API verified",
    };
  } catch (err) {
    return {
      name: "Stripe Billing API",
      target: "api.stripe.com",
      ok: false,
      status: "ERR",
      latencyMs: Date.now() - start,
      detail: err instanceof Error ? err.message : "Stripe API error",
    };
  }
}

async function probeGemini(): Promise<ServiceProbeResult> {
  const start = Date.now();
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!apiKey) {
    return {
      name: "Gemini Flash AI",
      target: model,
      ok: false,
      status: "UNCONFIGURED",
      latencyMs: 0,
      detail: "GEMINI_API_KEY not set",
    };
  }
  try {
    const ai = new GoogleGenAI({ apiKey });
    const resp = await ai.models.generateContent({
      model,
      contents: "Reply with OK.",
    });
    const text = (resp.text || "").trim();
    return {
      name: "Gemini Flash AI",
      target: model,
      ok: Boolean(text),
      status: "OK",
      latencyMs: Date.now() - start,
      detail: text ? `Responded: "${text.slice(0, 40)}"` : "Empty model output",
    };
  } catch (err) {
    return {
      name: "Gemini Flash AI",
      target: model,
      ok: false,
      status: "ERR",
      latencyMs: Date.now() - start,
      detail: err instanceof Error ? err.message : "Gemini API error",
    };
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySuperAdmin(req);
    const probes = await Promise.all([
      probeHttp("Contexta Web API Health", `${CONTEXTA_WEB_BASE_URL}/api/health`),
      probeHttp("Desktop Version Feed", `${CONTEXTA_WEB_BASE_URL}/api/desktop/version`),
      probeHttp("Desktop OTA Bundle", `${CONTEXTA_WEB_BASE_URL}/desktop/index.html`),
      probeHttp("Web Auth / Signup Page", `${CONTEXTA_WEB_BASE_URL}/auth`),
      probeFirebase(),
      probeStripe(),
      probeGemini(),
    ]);

    return NextResponse.json({
      checkedAt: new Date().toISOString(),
      probes,
    });
  } catch (err) {
    return adminErrorResponse(err, "POST /api/admin/health/probe");
  }
}

