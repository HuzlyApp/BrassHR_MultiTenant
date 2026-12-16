import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseUrl } from "@/lib/supabase-env";
import { resolveTenantIdBySlug } from "@/lib/onboarding/resolve-worker-context";
import { getTenantEdition } from "@/lib/tenant/smb-gating";
import { applicantSkillCategories, stripSkillAssessmentCorrectAnswers } from "@/lib/skill-assessment/catalog";
import { loadSkillAssessmentIntro } from "@/lib/skill-assessment/intro";
import {
  loadTenantSkillAssessmentSettings,
  publishedCatalogForApplicants,
} from "@/lib/skill-assessment/load-settings";

export const runtime = "nodejs";

/** Public applicant catalog. Unpublished drafts are never returned. */
export async function GET(req: NextRequest) {
  try {
    const slug = req.nextUrl.searchParams.get("slug")?.trim() || "";
    const tenantIdParam = req.nextUrl.searchParams.get("tenantId")?.trim() || "";
    const url = getSupabaseUrl();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    const supabase = createClient(url, key);
    let tenantId = tenantIdParam;
    if (!tenantId && slug) {
      tenantId = (await resolveTenantIdBySlug(supabase, slug)) ?? "";
    }
    if (!tenantId) {
      return NextResponse.json({ error: "Missing tenant slug or tenantId" }, { status: 400 });
    }

    const [record, edition] = await Promise.all([
      loadTenantSkillAssessmentSettings(supabase, tenantId),
      getTenantEdition(supabase, tenantId),
    ]);
    const published = publishedCatalogForApplicants(record, edition);
    const catalog = published.scoring.showResultsToApplicant
      ? published
      : stripSkillAssessmentCorrectAnswers(published);
    const intro = await loadSkillAssessmentIntro(supabase, tenantId, catalog, {
      jobToken: req.nextUrl.searchParams.get("job_token") || req.nextUrl.searchParams.get("jobToken"),
      applicationId: req.nextUrl.searchParams.get("applicationId"),
    }).catch((error) => {
      console.warn("[skill-assessment-catalog] intro", error);
      return null;
    });

    const jobToken = req.nextUrl.searchParams.get("job_token")?.trim();
    let professionId: string | null = null;
    if (jobToken) {
      const { data: job, error } = await supabase.from("job_requisitions")
        .select("profession_id, professions(name)")
        .eq("tenant_id", tenantId).eq("public_job_token", jobToken).maybeSingle();
      if (error) throw error;
      if (!job) return NextResponse.json({ error: "Job not found." }, { status: 404 });
      professionId = job.profession_id;
      const profession = Array.isArray(job.professions) ? job.professions[0] : job.professions;
      if (profession?.name) {
        const linked = await supabase.from("tenant_professions").select("id")
          .eq("tenant_id", tenantId).eq("name", profession.name).eq("is_active", true).limit(1).maybeSingle();
        if (linked.error) throw linked.error;
        professionId = linked.data?.id ?? professionId;
      }
    }
    catalog.categories = applicantSkillCategories(catalog, professionId, { edition });

    return NextResponse.json({
      catalog,
      intro,
      enabled: published.enabled,
      allowSkip: published.allowSkip,
      scoring: {
        showResultsToApplicant: published.scoring.showResultsToApplicant,
        scoreByCategory: published.scoring.scoreByCategory,
        showOverallScore: published.scoring.showOverallScore,
        passingScore: published.scoring.passingScore,
      },
      publishedVersion: record.publishedVersion,
    });
  } catch (error) {
    console.error("[onboarding/skill-assessment-catalog]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load skill assessment" },
      { status: 500 }
    );
  }
}
