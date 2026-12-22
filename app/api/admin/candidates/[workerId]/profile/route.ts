import { NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { summarizeWorkTypes, workTypeForEdition } from "@/lib/admin/candidate-profile-view";
import { loadCandidateProfile } from "@/lib/admin/load-candidate-profile";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { isSmbTenant } from "@/lib/tenant/smb-gating";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ workerId: string }> };

export async function GET(req: Request, context: RouteContext) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  try {
    const tenantId = await resolveStaffTenantId(supabase, auth);
    if (!tenantId) {
      return NextResponse.json({ error: "No tenant selected" }, { status: 400 });
    }

    const { workerId: workerIdRaw } = await context.params;
    const idCheck = parseRequiredUuid(workerIdRaw, "workerId");
    if (!idCheck.ok) {
      return NextResponse.json({ error: idCheck.error }, { status: 400 });
    }

    const requestedView = new URL(req.url).searchParams.get("view");
    const view = requestedView === "journey" || requestedView === "overview" ||
      requestedView === "applications" || requestedView === "documents" || requestedView === "activity"
      ? requestedView : "full";
    const profile = await loadCandidateProfile(supabase, {
      workerId: idCheck.value,
      tenantId,
      view,
    });
    if (!profile) {
      return NextResponse.json({ error: "Candidate not found" }, { status: 404 });
    }

    // SMB FSD A11: bill rate is Staffing-only, so SMB responses never carry it.
    // If the edition cannot be read, hide it rather than risk showing it to an SMB tenant.
    const smb = await isSmbTenant(supabase, tenantId).catch((editionError: unknown) => {
      console.error("[admin/candidates/profile] edition lookup failed; hiding bill rate", editionError);
      return true;
    });
    if (!smb) return NextResponse.json(profile);
    // SMB FSD A5 / A14: Work Type is only W2 or 1099; EOR / RnR values are never shown.
    const applications = profile.applications.map((application) => ({
      ...application,
      billRate: null,
      workType: workTypeForEdition(application.workType, "smb"),
    }));
    return NextResponse.json({
      ...profile,
      applications,
      // Blank (legacy EOR / RnR) rows are left out so no "Other" slice or label appears.
      workTypeSummary: summarizeWorkTypes(applications.filter((application) => application.workType)),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load candidate profile" },
      { status: 500 }
    );
  }
}
