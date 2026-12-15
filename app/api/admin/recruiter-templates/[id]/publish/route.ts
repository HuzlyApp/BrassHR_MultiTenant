import { NextResponse } from "next/server";
import {
  handleRecruiterTemplateRouteError,
  requireRecruiterTemplateAdminContext,
} from "@/lib/recruiter-templates/api-helpers";
import {
  getRecruiterTemplateDetail,
  publishRecruiterTemplate,
} from "@/lib/recruiter-templates/service";
import { findClientMergeFieldsInRecruiterTemplate } from "@/lib/recruiter-templates/smb-template-guard";
import { isSmbTenant } from "@/lib/tenant/smb-gating";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_req: Request, context: RouteContext) {
  try {
    const ctx = await requireRecruiterTemplateAdminContext();
    if (ctx instanceof NextResponse) return ctx;

    const { id } = await context.params;
    const smb = await isSmbTenant(ctx.supabase, ctx.tenantId).catch(() => false);
    if (smb) {
      const detail = await getRecruiterTemplateDetail(ctx.supabase, ctx.tenantId, id);
      const mergeCheck = findClientMergeFieldsInRecruiterTemplate(detail);
      if (mergeCheck.hasClientMergeFields) {
        return NextResponse.json(
          {
            error: `Remove client merge fields before publishing in SMB Edition: ${mergeCheck.matchedFields.join(", ")}`,
            code: "EDITION_GATED",
            flagged_client_merge_fields: mergeCheck.matchedFields,
          },
          { status: 400 }
        );
      }
    }

    const template = await publishRecruiterTemplate(
      ctx.supabase,
      ctx.tenantId,
      id,
      ctx.auth.userId
    );

    return NextResponse.json({ template, published: true });
  } catch (e) {
    return handleRecruiterTemplateRouteError(e);
  }
}
