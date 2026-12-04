import { integrationError } from "@/lib/integrations/http";

export const runtime = "nodejs";

/** Inbound APIs intentionally omit list/export endpoints. */
export async function GET() {
  return integrationError(
    400,
    "VALIDATION_ERROR",
    "Listing applicants is not supported. Use GET /api/v1/applicants/search with email or phone.",
    [],
    { "Cache-Control": "private, no-store" }
  );
}

const METHOD_NOT_ALLOWED = async () =>
  integrationError(405, "VALIDATION_ERROR", "Method Not Allowed", [], {
    Allow: "GET",
    "Cache-Control": "private, no-store",
  });

export const POST = METHOD_NOT_ALLOWED;
export const PUT = METHOD_NOT_ALLOWED;
export const PATCH = METHOD_NOT_ALLOWED;
export const DELETE = METHOD_NOT_ALLOWED;
