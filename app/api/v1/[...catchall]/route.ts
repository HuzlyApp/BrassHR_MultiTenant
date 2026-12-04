import { integrationError } from "@/lib/integrations/http";

export const runtime = "nodejs";

const NOT_FOUND_HANDLER = async () =>
  integrationError(404, "NOT_FOUND", "API endpoint not found", [], {
    "Cache-Control": "private, no-store",
  });

export const GET = NOT_FOUND_HANDLER;
export const POST = NOT_FOUND_HANDLER;
export const PUT = NOT_FOUND_HANDLER;
export const PATCH = NOT_FOUND_HANDLER;
export const DELETE = NOT_FOUND_HANDLER;
export const HEAD = NOT_FOUND_HANDLER;
export const OPTIONS = NOT_FOUND_HANDLER;
