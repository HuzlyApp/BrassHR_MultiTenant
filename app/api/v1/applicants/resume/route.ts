import { randomUUID } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { auditInboundApiCall, requireInboundApiAuth } from "@/lib/integrations/auth";
import {
  INBOUND_RESUME_SYNC_BUDGET_MS,
  preflightInboundResumeUpload,
  raceInboundResumeUpload,
  uploadInboundApplicantResume,
} from "@/lib/integrations/applicants";
import { integrationError } from "@/lib/integrations/http";
import { JobValidationError } from "@/lib/jobs/types";
import { MAX_RESUME_UPLOAD_BYTES } from "@/lib/resume/validate-resume-upload";

export const runtime = "nodejs";
export const maxDuration = 180;

function mapResumeError(error: unknown): NextResponse {
  if (error instanceof JobValidationError) {
    const details = Object.entries(error.fieldErrors ?? {}).map(([field, message]) => ({
      field,
      message: String(message),
    }));
    if (error.code === "CONFLICT") {
      return integrationError(409, "CONFLICT", error.message, details);
    }
    if (error.code === "PAYLOAD_TOO_LARGE") {
      return integrationError(413, "PAYLOAD_TOO_LARGE", error.message, details);
    }
    if (error.code === "UNPROCESSABLE") {
      return integrationError(422, "UNPROCESSABLE", error.message, details);
    }
    if (error.code === "NOT_FOUND") {
      return integrationError(404, "NOT_FOUND", error.message, details);
    }
    if (error.code === "STORAGE_UNAVAILABLE") {
      return integrationError(503, "SERVICE_UNAVAILABLE", error.message, details);
    }
    return integrationError(400, "VALIDATION_ERROR", error.message, details);
  }

  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  console.error("[api/v1/applicants/resume]", {
    message,
    stack,
    name: error instanceof Error ? error.name : typeof error,
  });
  return integrationError(
    500,
    "INTERNAL",
    "Failed to process resume"
  );
}

export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  const auth = await requireInboundApiAuth(req, { kind: "write" });
  if (auth instanceof NextResponse) return auth;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    auditInboundApiCall({
      req,
      auth,
      action: "inbound_api.applicants.resume",
      entityType: "applicant",
      outcome: "failure",
      metadata: { reason: "invalid_multipart" },
    });
    return integrationError(400, "VALIDATION_ERROR", "Content-Type must be multipart/form-data");
  }

  const fileValue = form.get("file");
  const file = fileValue instanceof File && fileValue.size > 0 ? fileValue : null;
  if (!file) {
    auditInboundApiCall({
      req,
      auth,
      action: "inbound_api.applicants.resume",
      entityType: "applicant",
      outcome: "failure",
      metadata: { reason: "missing_file" },
    });
    return integrationError(400, "VALIDATION_ERROR", "file is required", [
      { field: "file", message: "Resume file is required" },
    ]);
  }

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_RESUME_UPLOAD_BYTES + 1024 * 512) {
    return integrationError(413, "PAYLOAD_TOO_LARGE", "Resume exceeds the 5 MB limit");
  }

  const jobId = String(form.get("job_id") ?? "").trim() || null;
  const externalReqId = String(form.get("external_req_id") ?? "").trim() || null;
  const source = String(form.get("source") ?? "").trim() || null;
  const workCity = String(form.get("work_city") ?? "").trim() || null;
  const workState = String(form.get("work_state") ?? "").trim() || null;
  const willRelocate =
    String(form.get("will_relocate") ?? "").trim().toLowerCase() === "true" ||
    String(form.get("will_relocate") ?? "").trim() === "1";

  try {
    // BUG-509: fail-fast job/eligibility before buffering/parsing.
    const preflight = await preflightInboundResumeUpload(auth.supabase, {
      tenantId: auth.tenantId,
      actorUserId: auth.createdByUserId,
      jobId,
      externalReqId,
      workCity,
      workState,
      willRelocate,
    });

    // Buffer once so background continuation cannot depend on a drained request body.
    const bufferedFile = new File([await file.arrayBuffer()], file.name, {
      type: file.type || "application/octet-stream",
    });

    const uploadPromise = uploadInboundApplicantResume(auth.supabase, {
      tenantId: auth.tenantId,
      actorUserId: auth.createdByUserId,
      file: bufferedFile,
      firstName: typeof form.get("first_name") === "string" ? String(form.get("first_name")).trim() : null,
      lastName: typeof form.get("last_name") === "string" ? String(form.get("last_name")).trim() : null,
      fullName: typeof form.get("full_name") === "string" ? String(form.get("full_name")).trim() : null,
      jobId,
      externalReqId,
      source,
      workCity,
      workState,
      willRelocate,
      preflight,
    });

    const outcome = await raceInboundResumeUpload(uploadPromise, {
      budgetMs: Math.max(0, INBOUND_RESUME_SYNC_BUDGET_MS - (performance.now() - startedAt)),
      linkedJobId: preflight.linkedJobId,
      requestId: randomUUID(),
    });

    if (outcome.status === "completed") {
      auditInboundApiCall({
        req,
        auth,
        action: "inbound_api.applicants.resume",
        entityType: "applicant",
        entityId: outcome.result.applicant_id,
        outcome: "success",
        metadata: {
          created: outcome.result.created,
          linked_job_id: outcome.result.linked_job_id,
          application_id: outcome.result.application_id,
          mode: "sync",
        },
      });

      return NextResponse.json(outcome.result, {
        status: outcome.result.created ? 201 : 200,
        headers: { "Cache-Control": "private, no-store" },
      });
    }

    // Slow parse/create: accept within the SLA and finish after the response (BUG-509).
    after(async () => {
      try {
        const result = await outcome.continuation;
        auditInboundApiCall({
          req,
          auth,
          action: "inbound_api.applicants.resume",
          entityType: "applicant",
          entityId: result.applicant_id,
          outcome: "success",
          metadata: {
            created: result.created,
            linked_job_id: result.linked_job_id,
            application_id: result.application_id,
            mode: "async",
            request_id: outcome.accepted.request_id,
          },
        });
      } catch (error) {
        auditInboundApiCall({
          req,
          auth,
          action: "inbound_api.applicants.resume",
          entityType: "applicant",
          outcome: "failure",
          metadata: {
            mode: "async",
            request_id: outcome.accepted.request_id,
            message: error instanceof Error ? error.message : "unknown",
            code: error instanceof JobValidationError ? error.code : null,
          },
        });
        console.error("[api/v1/applicants/resume] background processing failed", {
          request_id: outcome.accepted.request_id,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    });

    auditInboundApiCall({
      req,
      auth,
      action: "inbound_api.applicants.resume",
      entityType: "applicant",
      outcome: "success",
      metadata: {
        mode: "accepted",
        request_id: outcome.accepted.request_id,
        linked_job_id: outcome.accepted.linked_job_id,
      },
    });

    return NextResponse.json(outcome.accepted, {
      status: 202,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    auditInboundApiCall({
      req,
      auth,
      action: "inbound_api.applicants.resume",
      entityType: "applicant",
      outcome: "failure",
      metadata: {
        message: error instanceof Error ? error.message : "unknown",
        code: error instanceof JobValidationError ? error.code : null,
      },
    });
    return mapResumeError(error);
  }
}

const METHOD_NOT_ALLOWED = async () =>
  integrationError(405, "VALIDATION_ERROR", "Method Not Allowed", [], {
    Allow: "POST",
    "Cache-Control": "private, no-store",
  });

export const GET = METHOD_NOT_ALLOWED;
export const PUT = METHOD_NOT_ALLOWED;
export const PATCH = METHOD_NOT_ALLOWED;
export const DELETE = METHOD_NOT_ALLOWED;
