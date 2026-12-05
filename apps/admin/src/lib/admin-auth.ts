import type { NextRequest } from "next/server";
import { getAdminAuth } from "./firebase-admin";

export class AdminAuthError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface SuperAdminIdentity {
  uid: string;
  email: string;
}

export function getAllowedAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS || "mohdshakheen@gmail.com";
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
}

export async function verifySuperAdmin(req: NextRequest): Promise<SuperAdminIdentity> {
  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    throw new AdminAuthError(401, "UNAUTHORIZED", "Missing Bearer ID token.");
  }

  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) {
    throw new AdminAuthError(401, "UNAUTHORIZED", "Empty Bearer ID token.");
  }

  let decoded;
  try {
    decoded = await getAdminAuth().verifyIdToken(idToken);
  } catch {
    throw new AdminAuthError(401, "INVALID_TOKEN", "Invalid or expired Firebase ID token.");
  }

  const email = (decoded.email || "").trim().toLowerCase();
  const hasAdminClaim = decoded.admin === true;
  const allowlisted = email.length > 0 && getAllowedAdminEmails().has(email);

  if (!hasAdminClaim && !allowlisted) {
    throw new AdminAuthError(
      403,
      "NOT_SUPER_ADMIN",
      `Account "${decoded.email || decoded.uid}" is not in the Super Admin allowlist.`
    );
  }

  return {
    uid: decoded.uid,
    email: decoded.email || decoded.uid,
  };
}

