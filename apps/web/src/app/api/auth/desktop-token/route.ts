import { NextResponse, type NextRequest } from "next/server";
import { AuthError, ensureUserRecord, verifyBearerToken } from "@/lib/auth";
import { getAdminAuth } from "@/lib/firebase-admin";
import { corsPreflightResponse } from "@/lib/cors";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflightResponse();
}

/**
 * Mints a Firebase custom token for the Desktop Electron auth handoff (`contexta://auth?customToken=...`).
 */
export async function POST(req: NextRequest) {
  try {
    const decoded = await verifyBearerToken(req);
    await ensureUserRecord(decoded.uid, decoded.email ?? "");
    const customToken = await getAdminAuth().createCustomToken(decoded.uid);
    return NextResponse.json({ customToken });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/auth/desktop-token] Error:", err);
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}

