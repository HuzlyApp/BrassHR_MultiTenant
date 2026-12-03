import { NextRequest, NextResponse } from "next/server";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import { applicationAnswerRows } from "@/lib/applicant-portal/application-summary";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;
    const id = parseRequiredUuid((await context.params).id, "application");
    if (!id.ok) return NextResponse.json({ error: "Application not found." }, { status: 404 });
    const { supabase, applicant } = auth;
    const application = await supabase.from("job_applications").select("id, submitted_at, created_at")
      .eq("id", id.value).eq("worker_id", applicant.id).eq("tenant_id", applicant.tenant_id).maybeSingle();
    if (application.error) throw application.error;
    if (!application.data) return NextResponse.json({ error: "Application not found." }, { status: 404 });
    const [profile, references, steps] = await Promise.all([
      supabase.from("worker").select("first_name, last_name, email, phone, job_role, address1, address2, city, state, zip")
        .eq("id", applicant.id).eq("tenant_id", applicant.tenant_id).maybeSingle(),
      supabase.from("worker_references").select("id, reference_first_name, reference_last_name, reference_email, reference_phone")
        .eq("worker_id", applicant.id).eq("tenant_id", applicant.tenant_id).order("created_at", { ascending: true }),
      supabase.from("worker_onboarding_step_progress").select("id, data, status, tenant_onboarding_steps(title)")
        .eq("worker_id", applicant.id).eq("tenant_id", applicant.tenant_id).eq("application_id", id.value).limit(100),
    ]);
    if (profile.error) throw profile.error;
    if (references.error) throw references.error;
    if (steps.error) throw steps.error;
    const p = profile.data;
    return NextResponse.json({ summary: {
      submittedAt: application.data.submitted_at || application.data.created_at,
      fields: p ? [
        { label: "Name", value: [p.first_name, p.last_name].filter(Boolean).join(" ") },
        { label: "Email", value: p.email }, { label: "Phone", value: p.phone },
        { label: "Profession", value: p.job_role },
        { label: "Address", value: [p.address1, p.address2, p.city, p.state, p.zip].filter(Boolean).join(", ") },
      ] : [],
      references: (references.data || []).map(r => ({
        id: r.id, name: [r.reference_first_name, r.reference_last_name].filter(Boolean).join(" "), email: r.reference_email, phone: r.reference_phone,
      })),
      answers: (steps.data || []).map(step => ({
        id: step.id, title: ((Array.isArray(step.tenant_onboarding_steps) ? step.tenant_onboarding_steps[0] : step.tenant_onboarding_steps) as { title?: string } | null)?.title || "Application step",
        fields: applicationAnswerRows(step.data),
      })).filter(step => step.fields.length > 0),
    } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load application information. Please try again." }, { status: 500 });
  }
}
