import { NextResponse } from "next/server";
import { JobValidationError } from "@/lib/jobs/types";

/** SQL-like tautology text that the upstream firewall rejects as an HTML error. */
export function hasUnsupportedInboundSearchSyntax(value: string): boolean {
  return /\b(?:or|and)\s+\d+\s*=\s*\d+\s*--/i.test(value);
}

/** Reject unsupported query syntax before the upstream firewall turns it into an HTML error. */
export function validateInboundSearchText(value: string, field: string): void {
  if (hasUnsupportedInboundSearchSyntax(value)) {
    throw new JobValidationError(`${field} contains unsupported search syntax`, {}, "VALIDATION_ERROR");
  }
}

export type IntegrationErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "UNPROCESSABLE"
  | "RATE_LIMITED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL";

export type IntegrationErrorDetail = {
  field?: string;
  message: string;
};

export function integrationError(
  status: number,
  code: IntegrationErrorCode,
  message: string,
  details: IntegrationErrorDetail[] = [],
  headers?: HeadersInit
): NextResponse {
  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has("Cache-Control")) {
    mergedHeaders.set("Cache-Control", "private, no-store");
  }
  return NextResponse.json(
    {
      error: {
        code,
        message,
        details,
      },
    },
    { status, headers: mergedHeaders }
  );
}

export function integrationRateLimited(retryAfterSec: number): NextResponse {
  return integrationError(
    429,
    "RATE_LIMITED",
    "Too many requests. Retry after the period indicated by Retry-After.",
    [],
    {
      "Retry-After": String(Math.max(1, retryAfterSec)),
    }
  );
}
