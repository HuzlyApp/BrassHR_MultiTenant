import { NextRequest, NextResponse } from "next/server";
import {
  handleRecruiterTemplateRouteError,
  requireRecruiterTemplateAdminContext,
} from "@/lib/recruiter-templates/api-helpers";
import {
  createRecruiterTemplate,
  getRecruiterTemplateDetail,
  listRecruiterTemplates,
} from "@/lib/recruiter-templates/service";
import {
  ensureSmbOfferAgreementStarterTemplates,
  findClientMergeFieldsInRecruiterTemplate,
} from "@/lib/recruiter-templates/smb-template-guard";
import { isSmbTenant } from "@/lib/tenant/smb-gating";
import {
  listRecruiterTemplatesQuerySchema,
  saveRecruiterTemplateSchema,
  validateFieldMappings,
  validateRoleOrders,
} from "@/lib/recruiter-templates/validation";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireRecruiterTemplateAdminContext();
    if (ctx instanceof NextResponse) return ctx;

    const url = new URL(req.url);
    const filters = listRecruiterTemplatesQuerySchema.parse({
      status: url.searchParams.get("status") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      search: url.searchParams.get("search") ?? undefined,
    });

    const smb = await isSmbTenant(ctx.supabase, ctx.tenantId).catch(() => false);
    if (smb) {
      await ensureSmbOfferAgreementStarterTemplates(ctx.supabase, ctx.tenantId, ctx.auth.userId);
    }

    const rawTemplates = await listRecruiterTemplates(ctx.supabase, ctx.tenantId, filters);
    if (!smb) {
      const templates = rawTemplates.filter((t) => t.edition_scope !== "smb");
      return NextResponse.json({ tenantId: ctx.tenantId, templates });
    }

    const templates = await Promise.all(
      rawTemplates
        .filter((t) => t.edition_scope !== "staffing")
        .map(async (item) => {
          const detail = await getRecruiterTemplateDetail(ctx.supabase, ctx.tenantId, item.id).catch(() => null);
          const check = findClientMergeFieldsInRecruiterTemplate(detail ?? item);
          return {
            ...item,
            has_client_merge_fields: check.hasClientMergeFields,
            flagged_client_merge_fields: check.matchedFields,
          };
        })
    );
    return NextResponse.json({ tenantId: ctx.tenantId, templates });
  } catch (e) {
    return handleRecruiterTemplateRouteError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireRecruiterTemplateAdminContext();
    if (ctx instanceof NextResponse) return ctx;

    const body = saveRecruiterTemplateSchema.parse(await req.json());
    const smb = await isSmbTenant(ctx.supabase, ctx.tenantId).catch(() => false);
    if (smb) {
      const mergeCheck = findClientMergeFieldsInRecruiterTemplate(body);
      if (mergeCheck.hasClientMergeFields) {
        return NextResponse.json(
          {
            error: `Client merge fields are not allowed in SMB Edition templates: ${mergeCheck.matchedFields.join(", ")}`,
            code: "EDITION_GATED",
            flagged_client_merge_fields: mergeCheck.matchedFields,
          },
          { status: 400 }
        );
      }
    }

    const roleIssues = validateRoleOrders(body.roles);
    const fieldIssues = validateFieldMappings(
      body.fields,
      new Set(body.roles.map((r) => r.role_key))
    );
    const issues = [...roleIssues, ...fieldIssues];
    if (issues.length > 0) {
      return NextResponse.json(
        { error: "Validation failed", code: "VALIDATION_ERROR", issues },
        { status: 400 }
      );
    }

    const template = await createRecruiterTemplate(
      ctx.supabase,
      ctx.tenantId,
      body,
      ctx.auth.userId
    );

    return NextResponse.json({ template }, { status: 201 });
  } catch (e) {
    return handleRecruiterTemplateRouteError(e);
  }
}
