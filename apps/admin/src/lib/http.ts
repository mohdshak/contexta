import { NextResponse } from "next/server";
import { AdminAuthError } from "./admin-auth";

export function adminErrorResponse(err: unknown, context: string) {
  if (err instanceof AdminAuthError) {
    return NextResponse.json(
      { error: err.code, message: err.message },
      { status: err.status }
    );
  }
  console.error(`[${context}] Error:`, err);
  return NextResponse.json(
    {
      error: "INTERNAL_ERROR",
      message: err instanceof Error ? err.message : "Unexpected server error.",
    },
    { status: 500 }
  );
}

export function timestampToIso(value: unknown): string | null {
  if (!value) return null;
  if (
    typeof value === "object" &&
    value !== null &&
    "toDate" in value &&
    typeof (value as { toDate: unknown }).toDate === "function"
  ) {
    return ((value as { toDate: () => Date }).toDate()).toISOString();
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return null;
}

