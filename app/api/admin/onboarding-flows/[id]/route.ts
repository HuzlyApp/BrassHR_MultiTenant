import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import type { OnboardingDbClient } from "@/lib/onboarding/load-tenant-config";
import {
  deleteOnboardingFlow,
  duplicateOnboardingFlow,
  getOnboardingFlowById,
  OnboardingFlowDeleteError,
  OnboardingFlowConflictError,
  saveOnboardingFlowAsTemplate,
  updateOnboardingFlow,
  type OnboardingFlowStatus,
} from "@/lib/onboarding/onboarding-flows";
import { getOnboardingLibraryById } from "@/lib/onboarding/onboarding-libraries";
import { publishOnboardingFromWorkflow } from "@/lib/onboarding/publish-onboarding-from-workflow";
import { syncActiveWorkflowInstancesSafely } from "@/lib/onboarding/sync-workflow-instances";
import {
  isSerializableWorkflowState,
  type SerializableWorkflowState,
} from "@/lib/onboarding/workflow-builder-serialization";
import { requireWorkflowAdmin } from "@/lib/auth/workflow-admin";
import { isUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

function flowNotFound() {
  return NextResponse.json({ error: "Flow not found" }, { status: 404 });
}

function isInvalidUuidError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "object" && err && "message" in err
        ? String((err as { message: unknown }).message)
        : "";
  return /invalid input syntax for type uuid/i.test(message);
}

async function resolveTenantId(
  supabase: OnboardingDbClient,
  auth: Awaited<ReturnType<typeof requireStaffApiSession>>
): Promise<string | null> {
  if (auth instanceof NextResponse) return null;
  return resolveEffectiveAdminTenantId(supabase, {
    userId: auth.userId,
    authUser: auth.authUser,
    godAdmin: auth.godAdmin,
  });
}

export async function GET(req: NextRequest, context: RouteContext) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const forbidden = requireWorkflowAdmin(auth);
  if (forbidden) return forbidden;

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const { id } = await context.params;
  if (!isUuid(id)) return flowNotFound();

  try {
    const tenantId = await resolveTenantId(supabase as OnboardingDbClient, auth);
    if (!tenantId) {
      return NextResponse.json(
        { error: "No tenant selected", code: "TENANT_REQUIRED" },
        { status: 400 }
      );
    }

    const flow = await getOnboardingFlowById(supabase as OnboardingDbClient, tenantId, id, {
      includePendingDraft: req.nextUrl.searchParams.get("includePendingDraft") === "true",
    });
    if (!flow) {
      return NextResponse.json({ error: "Flow not found" }, { status: 404 });
    }

    return NextResponse.json({ flow });
  } catch (err: unknown) {
    if (isInvalidUuidError(err)) return flowNotFound();
    const msg = err instanceof Error ? err.message : "Failed to load flow";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

type PatchBody = {
  expectedUpdatedAt?: string;
  duplicate?: boolean;
  name?: string;
  status?: OnboardingFlowStatus;
  libraryId?: string | null;
  employmentType?: "W2" | "1099" | "RNR" | null;
  builderDraft?: SerializableWorkflowState;
  publish?: boolean;
  saveTemplate?: boolean;
  templateName?: string;
};

export async function PATCH(req: NextRequest, context: RouteContext) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const forbidden = requireWorkflowAdmin(auth);
  if (forbidden) return forbidden;

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const { id } = await context.params;
  if (!isUuid(id)) return flowNotFound();

  let body: PatchBody = {};
  try {
    body = (await req.json()) as PatchBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const tenantId = await resolveTenantId(supabase as OnboardingDbClient, auth);
    if (!tenantId) {
      return NextResponse.json(
        { error: "No tenant selected", code: "TENANT_REQUIRED" },
        { status: 400 }
      );
    }

    if (body.duplicate === true) {
      const flow = await duplicateOnboardingFlow(supabase as OnboardingDbClient, tenantId, id, auth.userId);
      return NextResponse.json({ flow }, { status: 201 });
    }

    const builderDraft =
      body.builderDraft && isSerializableWorkflowState(body.builderDraft)
        ? body.builderDraft
        : undefined;

    let status = body.status;
    if (body.publish === true) {
      status = "published";
    }
    // Do not demote to draft when the client omits publish or sends publish:false on autosave.

    const nextLibraryId =
      body.libraryId === undefined
        ? undefined
        : typeof body.libraryId === "string"
          ? body.libraryId.trim() || null
          : body.libraryId;
    if (typeof nextLibraryId === "string") {
      const library = await getOnboardingLibraryById(
        supabase as OnboardingDbClient,
        tenantId,
        nextLibraryId
      );
      if (!library) {
        return NextResponse.json({ error: "Library not found for this tenant" }, { status: 404 });
      }
    }

    const employmentType =
      body.employmentType === "W2" || body.employmentType === "1099" || body.employmentType === "RNR"
        ? body.employmentType
        : body.employmentType === null
          ? null
          : undefined;

    const flow = await updateOnboardingFlow(supabase as OnboardingDbClient, tenantId, id, {
      name: body.name,
      status,
      libraryId: nextLibraryId,
      employmentType,
      builderDraft,
      publish: body.publish === true,
      updatedBy: auth.userId,
      expectedUpdatedAt: body.expectedUpdatedAt,
    });

    if (body.publish === true) {
      const draftToPublish = builderDraft ?? flow.builderDraft;
      if (!isSerializableWorkflowState(draftToPublish)) {
        return NextResponse.json({ error: "Invalid builder draft" }, { status: 400 });
      }
      await publishOnboardingFromWorkflow(
        supabase as OnboardingDbClient,
        tenantId,
        draftToPublish,
        auth.userId,
        body.name?.trim() || flow.name
      );
      await syncActiveWorkflowInstancesSafely(supabase as OnboardingDbClient, {
        tenantId,
        flowId: id,
        draft: draftToPublish,
        flowName: body.name?.trim() || flow.name,
      });
    }

    let savedTemplate: { templateId: string } | null = null;
    if (body.saveTemplate && builderDraft) {
      savedTemplate = await saveOnboardingFlowAsTemplate(
        supabase as OnboardingDbClient,
        tenantId,
        id,
        {
          templateName: body.templateName?.trim() || flow.name,
          createdBy: auth.userId,
        }
      );
    }

    return NextResponse.json({ flow, savedTemplate });
  } catch (err: unknown) {
    console.error("[onboarding-flows PATCH]", err);
    if (isInvalidUuidError(err)) return flowNotFound();
    if (err instanceof OnboardingFlowConflictError) return NextResponse.json({ error: err.message, code: "FLOW_CONFLICT" }, { status: 409 });
    const msg = err instanceof Error ? err.message : "Failed to update flow";
    const status = msg.includes("already exists") ? 409 : msg === "Flow not found" ? 404 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function DELETE(_req: NextRequest, context: RouteContext) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const forbidden = requireWorkflowAdmin(auth);
  if (forbidden) return forbidden;

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const { id } = await context.params;
  if (!isUuid(id)) return flowNotFound();

  try {
    const tenantId = await resolveTenantId(supabase as OnboardingDbClient, auth);
    if (!tenantId) {
      return NextResponse.json(
        { error: "No tenant selected", code: "TENANT_REQUIRED" },
        { status: 400 }
      );
    }

    await deleteOnboardingFlow(supabase as OnboardingDbClient, tenantId, id);
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to delete workflow";
    const status = err instanceof OnboardingFlowDeleteError ? err.status : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
