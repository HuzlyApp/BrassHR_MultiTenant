"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useApplicantPortal } from "./ApplicantPortalProvider";
import { applicantPortalApiPath } from "@/lib/applicant-portal/client-tenant";
import type { CandidateHiringJourney as Journey } from "@/lib/applicant-portal/hiring-journey";
import { CANDIDATE_BTN_NAVY, CANDIDATE_BTN_OUTLINE } from "./candidate-portal-ui";
import { setScopedApplicantId } from "@/lib/tenant/scoped-storage";

export function CandidateHiringJourney({ applicationId, tenant }: { applicationId: string; tenant: string | null }) {
  const { sessionReady, authHeaders } = useApplicantPortal();
  const [journey, setJourney] = useState<Journey | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");
      const response = await fetch(applicantPortalApiPath(`/api/applicant-portal/applications/${encodeURIComponent(applicationId)}/journey`, tenant), { headers, cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not load your hiring journey.");
      setJourney(payload.journey);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your hiring journey.");
    } finally { setLoading(false); }
  }, [applicationId, tenant, authHeaders]);
  useEffect(() => {
    if (!sessionReady) return;
    void load();
    const refresh = () => { void load(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [sessionReady, load]);

  function openStep() {
    // Existing onboarding screens use the authenticated user id to load progress.
    if (journey?.applicantId) setScopedApplicantId(journey.applicantId);
  }

  const complete = journey?.steps.filter((step) => step.complete).length ?? 0;
  return <section aria-label="Hiring Journey" className="space-y-4 rounded-xl border border-[#E5E7EB] bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="font-semibold text-[#012352]">Hiring Journey</h3><p className="mt-1 text-xs text-[#64748B]">{journey?.workflowName || "Your application progress and assigned tasks."}</p></div>
      <button type="button" onClick={() => void load()} disabled={loading} className={CANDIDATE_BTN_OUTLINE}>Refresh progress</button>
    </div>
    {loading ? <p role="status" className="text-sm">Loading hiring journey…</p> : error ? <p role="alert" className="text-sm text-red-700">{error}</p> : journey ? <>
      {journey.steps.length ? <>
        {journey.workflowProgress ? <p className="text-sm">Onboarding Workflow Progress: {journey.workflowProgress.percent}% ({journey.workflowProgress.complete} of {journey.workflowProgress.total} steps)</p> : null}
        <p className="text-xs text-[#64748B]">Your tasks: {complete} of {journey.steps.length} completed</p>
        <progress className="h-2 w-full" style={{ accentColor: "var(--brand-primary,#BC8B41)" }} aria-label="Application progress" value={complete} max={journey.steps.length} />
        <ol className="divide-y divide-[#E5E7EB]">{journey.steps.map((step, index) => <li key={step.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="flex min-w-0 items-start gap-3"><span aria-hidden className="rounded-full bg-[#F3F4F6] px-2 py-1 text-xs">{step.complete ? "✓" : index + 1}</span><div><p className="text-sm font-medium">{step.title}</p><p className="mt-1 text-xs text-[#64748B]">{step.phase === "pre_hire" ? "Pre-Hire" : "Post-Hire"} · {step.required ? "Required" : "Optional"} · {step.statusLabel}</p></div></div>
          {step.href ? <Link href={step.href} onClick={openStep} aria-label={`${step.status === "not_started" ? "Start task" : "Continue task"}: ${step.title}`} className={CANDIDATE_BTN_NAVY}>{step.status === "not_started" ? "Start task" : "Continue task"}</Link> : null}
        </li>)}</ol>
      </> : <p className="text-sm text-[#64748B]">No candidate tasks are assigned to this application yet.</p>}
      {journey.postHireLocked ? <p className="rounded-lg bg-[#F9FAFB] p-3 text-sm text-[#64748B]">Post-Hire tasks will appear when your recruiter activates the next phase.</p> : null}
      {journey.frozen ? <p className="text-sm text-[#64748B]">This application is read-only.</p> : null}
    </> : null}
  </section>;
}
