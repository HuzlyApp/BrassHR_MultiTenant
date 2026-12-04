import { notFound, redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { APPLICATION_ROUTES } from "@/lib/onboarding/application-routes";
import { APPLICANT_ACCESS_COOKIE } from "@/lib/onboarding/request-access";
import { JobApplicationGateError, resolveTenantApplicationEntry, validatePublishedJobForApplication } from "@/lib/jobs/validate-job-application";
import { findExistingPublicJobApplication } from "@/lib/jobs/public-apply-existing-application";
import { normalizeJobToken } from "@/lib/jobs/public-application-routing";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { applicationPath } from "@/lib/tenant/with-tenant";
import { resolveRequestTenantHost } from "@/lib/tenant/resolve-tenant-context";
import { SERVICE_AREA_COPY } from "@/lib/service-area/copy";
import ApplyWorkLocationClient from "@/app/apply/ApplyWorkLocationClient";

function ApplicationUnavailable({ message }: { message: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
      <section className="max-w-lg rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">Applications unavailable</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">{message}</p>
      </section>
    </main>
  );
}

function AlreadyAppliedNotice({
  jobTitle,
  continueHref,
}: {
  jobTitle: string;
  continueHref: string;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
      <section className="max-w-lg rounded-xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">You already applied</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Your application for <span className="font-medium text-slate-900">{jobTitle}</span> is on
          file. Continue where you left off or check your application status.
        </p>
        <Link
          href={continueHref}
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
        >
          View application status
        </Link>
      </section>
    </main>
  );
}

export default async function ApplyPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; job_token?: string; workflow_id?: string }>;
}) {
  const query = await searchParams;
  const supabase = createServiceRoleClient();
  if (!supabase) notFound();

  const hostTenant = resolveRequestTenantHost(await headers()).subdomainLabel;
  const tenantSlug = query.tenant?.trim().toLowerCase() || hostTenant || "";

  if (query.workflow_id?.trim()) {
    return (
      <ApplicationUnavailable message="Applications must start from a published job listing." />
    );
  }

  const token = normalizeJobToken(query.job_token);
  if (!token) {
    try {
      const route = await resolveTenantApplicationEntry(supabase, tenantSlug);
      redirect(route.path);
    } catch (error) {
      if (error instanceof JobApplicationGateError) notFound();
      throw error;
    }
  }

  try {
    const validated = await validatePublishedJobForApplication(supabase, tenantSlug, token);

    const applicantToken = (await cookies()).get(APPLICANT_ACCESS_COOKIE)?.value?.trim();
    if (applicantToken) {
      const { data: authData, error: authError } = await supabase.auth.getUser(applicantToken);
      if (!authError && authData.user?.id) {
        const existing = await findExistingPublicJobApplication(supabase, {
          tenantId: validated.tenantId,
          jobRequisitionId: validated.jobId,
          authUserId: authData.user.id,
        });
        if (existing) {
          const statusPath = `${APPLICATION_ROUTES.applicationStatus}?job_token=${encodeURIComponent(validated.jobToken)}`;
          return (
            <AlreadyAppliedNotice
              jobTitle={validated.jobTitle}
              continueHref={applicationPath(statusPath, validated.tenantSlug)}
            />
          );
        }
      }
    }

    return (
      <ApplyWorkLocationClient
        tenantSlug={validated.tenantSlug}
        jobToken={validated.jobToken}
        jobTitle={validated.jobTitle}
        jobCity={validated.jobLocation}
        jobLocationType={validated.jobLocationType}
        continueHref={validated.screeningPath}
      />
    );
  } catch (error) {
    if (error instanceof JobApplicationGateError) {
      return <ApplicationUnavailable message={SERVICE_AREA_COPY.opening_unavailable} />;
    }
    throw error;
  }
}
