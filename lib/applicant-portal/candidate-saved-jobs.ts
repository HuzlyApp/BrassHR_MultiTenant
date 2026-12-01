import type { OnboardingDbClient } from "@/lib/onboarding/load-tenant-config";
import { normalizeJobToken } from "@/lib/jobs/public-application-routing";

export type CandidateSavedJobRow = {
  job_requisition_id: string;
  public_job_token: string;
  created_at: string;
};

async function resolveJobForTenant(
  supabase: OnboardingDbClient,
  tenantId: string,
  jobToken: string
): Promise<{ id: string; public_job_token: string } | null> {
  const token = normalizeJobToken(jobToken);
  if (!token) return null;

  const { data, error } = await supabase
    .from("job_requisitions")
    .select("id, public_job_token")
    .eq("tenant_id", tenantId)
    .eq("public_job_token", token)
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) return null;

  return {
    id: String(data.id),
    public_job_token: normalizeJobToken(String(data.public_job_token ?? token)) || token,
  };
}

export async function listCandidateSavedJobTokens(
  supabase: OnboardingDbClient,
  tenantId: string,
  workerId: string
): Promise<string[]> {
  const { data, error } = await supabase
    .from("candidate_saved_jobs")
    .select("public_job_token, created_at")
    .eq("tenant_id", tenantId)
    .eq("worker_id", workerId)
    .order("created_at", { ascending: false });
  if (error) throw error;

  const tokens: string[] = [];
  for (const row of data ?? []) {
    const token = normalizeJobToken(String((row as { public_job_token?: string }).public_job_token ?? ""));
    if (token) tokens.push(token);
  }
  return tokens;
}

export async function saveCandidateJob(
  supabase: OnboardingDbClient,
  tenantId: string,
  workerId: string,
  jobToken: string
): Promise<{ saved: true; jobToken: string }> {
  const job = await resolveJobForTenant(supabase, tenantId, jobToken);
  if (!job) {
    throw new Error("Job not found");
  }

  const { error } = await supabase.from("candidate_saved_jobs").upsert(
    {
      tenant_id: tenantId,
      worker_id: workerId,
      job_requisition_id: job.id,
      public_job_token: job.public_job_token,
    },
    { onConflict: "tenant_id,worker_id,job_requisition_id", ignoreDuplicates: true }
  );
  if (error) throw error;

  return { saved: true, jobToken: job.public_job_token };
}

export async function unsaveCandidateJob(
  supabase: OnboardingDbClient,
  tenantId: string,
  workerId: string,
  jobToken: string
): Promise<{ saved: false; jobToken: string }> {
  const token = normalizeJobToken(jobToken);
  if (!token) throw new Error("jobToken is required");

  const { error } = await supabase
    .from("candidate_saved_jobs")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("worker_id", workerId)
    .eq("public_job_token", token);
  if (error) throw error;

  return { saved: false, jobToken: token };
}
