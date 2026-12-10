import { NextRequest, NextResponse } from "next/server";
import { auditInboundApiCall, requireInboundApiAuth } from "@/lib/integrations/auth";
import { integrationError } from "@/lib/integrations/http";
import { createInboundJob } from "@/lib/integrations/jobs";
import { JobValidationError } from "@/lib/jobs/types";
import { findSmbJobPayloadViolation, isSmbTenant } from "@/lib/tenant/smb-gating";

export const runtime = "nodejs";

const REQUEST_FIELD_NAMES: Record<string, string> = {
  publicTitle: "title",
  publicDescription: "description",
  externalRequisitionId: "external_req_id",
  sourceJobDetails: "source_description",
  jobLocationType: "location_type",
  hoursPerWeek: "expected_hours",
  suggestedPayRate: "pay_rate",
  payRateMin: "pay_min",
  payRateMax: "pay_max",
  payRatePeriod: "rate_unit",
};

function mapJobError(error: unknown): NextResponse {
  if (error instanceof JobValidationError) {
    const details = Object.entries(error.fieldErrors ?? {}).map(([field, message]) => ({
      field: REQUEST_FIELD_NAMES[field] ?? field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
      message: String(message),
    }));
    if (error.code === "CONFLICT") {
      return integrationError(409, "CONFLICT", error.message, details, {
        "Cache-Control": "private, no-store",
      });
    }
    return integrationError(400, "VALIDATION_ERROR", error.message, details, {
      "Cache-Control": "private, no-store",
    });
  }
  console.error("[api/v1/jobs POST]", error);
  return integrationError(
    500,
    "INTERNAL",
    "Failed to create job",
    [],
    { "Cache-Control": "private, no-store" }
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireInboundApiAuth(req, { kind: "write" });
  if (auth instanceof NextResponse) return auth;

  const contentType = req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    auditInboundApiCall({
      req,
      auth,
      action: "inbound_api.jobs.create",
      entityType: "job_requisition",
      outcome: "failure",
      metadata: { reason: "invalid_content_type" },
    });
    return integrationError(415, "VALIDATION_ERROR", "Content-Type must be application/json");
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    auditInboundApiCall({
      req,
      auth,
      action: "inbound_api.jobs.create",
      entityType: "job_requisition",
      outcome: "failure",
      metadata: { reason: "invalid_json" },
    });
    return integrationError(400, "VALIDATION_ERROR", "Request body must be JSON");
  }

  try {
    const smb = await isSmbTenant(auth.supabase, auth.tenantId);
    let inboundBody = body;
    if (smb) {
      const violation = findSmbJobPayloadViolation({
        sourceType: body.source_type,
        placementType: body.placement_type,
        employmentType: body.employment_type,
        eorType: body.eor_type,
        mspClient: body.msp_client,
        mspName: body.msp_name,
        externalRequisitionId: body.external_req_id ?? body.external_requisition_id,
        sourceJobTitle: body.source_job_title,
        sourceJobUrl: body.source_job_url,
        sourceJobDetails: body.source_description,
        billRate: body.bill_rate,
        commissionPercent: body.commission_percent,
        commissionFixedAmount: body.commission_fixed_amount,
      });
      if (violation) {
        return integrationError(403, "FORBIDDEN", violation, [], {
          "Cache-Control": "private, no-store",
        });
      }
      inboundBody = {
        ...body,
        source_type: "Internal",
        placement_type: "Internal",
      };
    }
    const result = await createInboundJob(auth.supabase, {
      tenantId: auth.tenantId,
      actorUserId: auth.createdByUserId,
      body: inboundBody,
    });
    auditInboundApiCall({
      req,
      auth,
      action: "inbound_api.jobs.create",
      entityType: "job_requisition",
      entityId: result.id,
      outcome: "success",
      metadata: {
        created: result.created,
        external_req_id: result.external_req_id,
      },
    });
    return NextResponse.json(result, {
      status: result.created ? 201 : 200,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    auditInboundApiCall({
      req,
      auth,
      action: "inbound_api.jobs.create",
      entityType: "job_requisition",
      outcome: "failure",
      metadata: {
        message: error instanceof Error ? error.message : "unknown",
      },
    });
    return mapJobError(error);
  }
}

export async function GET() {
  return integrationError(
    400,
    "VALIDATION_ERROR",
    "Listing jobs is not supported. Use GET /api/v1/jobs/search with exactly one identifier.",
    [],
    { "Cache-Control": "private, no-store" }
  );
}

const METHOD_NOT_ALLOWED = async () =>
  integrationError(405, "VALIDATION_ERROR", "Method Not Allowed", [], {
    Allow: "GET, POST",
    "Cache-Control": "private, no-store",
  });

export const PUT = METHOD_NOT_ALLOWED;
export const PATCH = METHOD_NOT_ALLOWED;
export const DELETE = METHOD_NOT_ALLOWED;
