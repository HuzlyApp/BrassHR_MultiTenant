import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { headers } from "next/headers";
import { PublicJobShareControls } from "@/app/jobs/PublicJobShareControls";
import { formatEastern } from "@/lib/datetime/eastern";
import { formatStoredJobDescriptionHtml, JobDescriptionHtml } from "@/lib/jobs/job-description-html";
import { formatPublicJobPayRate } from "@/lib/jobs/format-public-job-pay-rate";
import { isJobRequisitionOpen, publicJobDisplayTitle } from "@/lib/jobs/public-application-routing";
import {
  absolutePublicJobShareUrl,
  buildPublicJobPostingJsonLd,
  buildPublicJobSharePath,
  publicJobShareDescription,
} from "@/lib/jobs/public-job-share";
import { getPublishedJobByToken } from "@/lib/jobs/service";
import { isOpenJobRequisitionStatus } from "@/lib/jobs/job-status";
import { resolvePublicTenant } from "@/lib/jobs/tenant";
import { resolveAppOrigin } from "@/lib/resolve-app-origin";
import { resolveApplicantEmailOrigin } from "@/lib/email/applicant-public-origin";
import { pickTenantVanityLabel } from "@/lib/tenant/tenant-vanity-url";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { loadTenantBrandingBySlug } from "@/lib/tenant/load-tenant-branding-server";
import { brandingToCssVars } from "@/lib/tenant/tenant-branding";
import { resolveRequestTenantHost } from "@/lib/tenant/resolve-tenant-context";
import {
  JOB_POSTING_BODY_CLASS,
  JOB_POSTING_COMPANY_CLASS,
  JOB_POSTING_DESCRIPTION_CSS,
  JOB_POSTING_HELPER_CLASS,
  JOB_POSTING_METADATA_CLASS,
  JOB_POSTING_PAGE_TITLE_CLASS,
  JOB_POSTING_SECTION_HEADING_CLASS,
} from "@/app/admin_recruiter/jobs/job-posting-typography";

type PublicJobPageProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ tenant?: string }>;
};

function relationName(value: unknown): string {
  const row = Array.isArray(value) ? value[0] : value;
  return row && typeof row === "object" && "name" in row ? String(row.name ?? "") : "";
}

function formatPublicDescriptionHtml(raw: string, hasSeparateBenefits: boolean): string {
  return formatStoredJobDescriptionHtml(raw, { stripBenefits: hasSeparateBenefits });
}

function benefitItems(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return value
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function jsonLdScript(value: Record<string, unknown>): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

const loadPublishedPublicJob = cache(async (token: string, tenantQuery?: string) => {
  const supabase = createServiceRoleClient();
  if (!supabase) return null;
  const requestHeaders = await headers();
  const hostTenant = resolveRequestTenantHost(requestHeaders).subdomainLabel;
  const tenant = await resolvePublicTenant(supabase, tenantQuery ?? hostTenant);
  if (!tenant) return null;
  const job = await getPublishedJobByToken(supabase, tenant.id, token, { includeUnavailable: true });
  if (!job) return null;
  const branding = await loadTenantBrandingBySlug(tenant.slug);
  const appOrigin = resolveAppOrigin({ headers: requestHeaders });
  // Share links open on this tenant's own host (`{subdomain}.{root}`), not the platform apex.
  // Local / preview deploys keep the current origin and rely on `?tenant=`.
  const vanityLabel = pickTenantVanityLabel(tenant);
  const origin =
    appOrigin && vanityLabel ? resolveApplicantEmailOrigin(appOrigin, vanityLabel) : appOrigin;
  const sharePath = buildPublicJobSharePath(tenant.slug, String(job.public_job_token ?? token));
  const shareUrl = sharePath ? absolutePublicJobShareUrl(sharePath, origin) : "";
  return { tenant, job, branding, shareUrl };
});

export async function generateMetadata({
  params,
  searchParams,
}: PublicJobPageProps): Promise<Metadata> {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const loaded = await loadPublishedPublicJob(token, query.tenant);
  if (!loaded) return { title: "Job" };

  const { tenant, job, branding, shareUrl } = loaded;
  const title = publicJobDisplayTitle(job);
  const description =
    publicJobShareDescription(String(job.public_description ?? "")) ||
    `${title} at ${tenant.name}`;
  const pageTitle = `${title} | ${tenant.name}`;
  const logo = branding.logoUrl?.trim();
  const images = logo && /^https?:\/\//i.test(logo) ? [{ url: logo }] : undefined;

  return {
    title: pageTitle,
    description,
    alternates: shareUrl ? { canonical: shareUrl } : undefined,
    openGraph: {
      type: "website",
      title: pageTitle,
      description,
      url: shareUrl || undefined,
      siteName: tenant.name,
      images,
    },
    twitter: {
      card: images ? "summary_large_image" : "summary",
      title: pageTitle,
      description,
      images: images?.map((image) => image.url),
    },
  };
}

export default async function PublicJobDetailPage({
  params,
  searchParams,
}: PublicJobPageProps) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const loaded = await loadPublishedPublicJob(token, query.tenant);
  if (!loaded) notFound();

  const { tenant, job, branding, shareUrl } = loaded;
  const brandVars = brandingToCssVars(branding);
  const secondaryColor = branding.secondaryHex || "#012352";
  const title = publicJobDisplayTitle(job);

  const applyUrl = `/apply?tenant=${encodeURIComponent(tenant.slug)}&job_token=${encodeURIComponent(String(job.public_job_token))}`;
  const acceptingApplications = isOpenJobRequisitionStatus(job.status) && isJobRequisitionOpen(job);
  const canApply = acceptingApplications && Boolean(job.can_apply);
  const employmentType = job.employment_type?.trim() || "";
  const jobType = String((job as { shift_type?: string | null }).shift_type ?? "").trim();
  const workplaceType = String(job.location_type ?? "").trim() || String(job.schedule ?? "").trim();
  const facts = [
    relationName(job.professions),
    relationName(job.specialties),
    jobType || null,
    workplaceType && workplaceType !== jobType ? workplaceType : null,
    job.hours_per_week != null ? `${job.hours_per_week} hours per week` : null,
  ].filter(Boolean);

  const separateBenefits = benefitItems(job.benefits);
  const payRate = formatPublicJobPayRate(job);
  const descriptionHtml = formatPublicDescriptionHtml(
    String(job.public_description ?? ""),
    separateBenefits.length > 0
  );
  const jsonLd = buildPublicJobPostingJsonLd({
    url: shareUrl,
    title,
    descriptionHtml,
    companyName: tenant.name,
    companyLogoUrl: branding.logoUrl,
    location: job.location ? String(job.location) : null,
    locationType: job.location_type ? String(job.location_type) : null,
    employmentType,
    datePosted: job.published_at ? String(job.published_at) : null,
    validThrough: job.application_deadline ? String(job.application_deadline) : null,
    payRateMin: typeof job.pay_rate_min === "number" ? job.pay_rate_min : null,
    payRateMax: typeof job.pay_rate_max === "number" ? job.pay_rate_max : null,
    payRate: typeof job.pay_rate === "number" ? job.pay_rate : null,
    payRatePeriod: job.pay_rate_period ? String(job.pay_rate_period) : null,
    currency: job.currency ? String(job.currency) : null,
  });

  return (
    <main className="tenant-branded-surface min-h-screen bg-slate-50 text-slate-900" style={brandVars}>
      {acceptingApplications ? <script nonce={(await headers()).get("x-nonce") ?? undefined} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(jsonLd) }} /> : null}
      {!acceptingApplications ? <div role="status" className="border-b border-amber-200 bg-amber-50 px-5 py-4 text-center text-sm font-medium text-amber-900">
        {job.status === "paused" ? "This job is paused." : job.status === "filled" ? "This position has been filled." : "This job is closed."} Applications are no longer being accepted. <Link className="underline" href={`/jobs?tenant=${encodeURIComponent(tenant.slug)}`}>Browse available jobs</Link>
      </div> : null}
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto w-full px-5 py-5 sm:px-8 md:w-3/4">
          <Link
            href={`/jobs?tenant=${encodeURIComponent(tenant.slug)}`}
            className="inline-flex items-center gap-1 text-sm font-medium transition hover:opacity-80"
            style={{ color: secondaryColor }}
          >
            <span
              aria-hidden
              className="inline-block h-[14px] w-[14px] shrink-0"
              style={{
                backgroundColor: "currentColor",
                maskImage: "url(/eva_arrow-back-fill.svg)",
                WebkitMaskImage: "url(/eva_arrow-back-fill.svg)",
                maskSize: "contain",
                WebkitMaskSize: "contain",
                maskRepeat: "no-repeat",
                WebkitMaskRepeat: "no-repeat",
                maskPosition: "center",
                WebkitMaskPosition: "center",
              }}
            />
            Back to all jobs
          </Link>
        </div>
      </div>
      <div className="mx-auto grid w-full gap-6 px-5 py-8 sm:px-8 md:w-3/4 lg:grid-cols-[1fr_280px]">
        <article className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <p className={JOB_POSTING_COMPANY_CLASS}>
            {tenant.name}
          </p>
          <h1 className={`mt-2 ${JOB_POSTING_PAGE_TITLE_CLASS}`}>
            {title}
          </h1>
          <p className={`mt-3 ${JOB_POSTING_METADATA_CLASS}`}>{job.location}</p>
          {facts.length ? (
            <p className={`mt-2 ${JOB_POSTING_METADATA_CLASS}`}>{facts.join(" · ")}</p>
          ) : null}
          {employmentType ? (
            <p className={`mt-2 ${JOB_POSTING_METADATA_CLASS}`}>Payroll type: {employmentType}</p>
          ) : null}
          {jobType ? <p className={`mt-2 ${JOB_POSTING_METADATA_CLASS}`}>Job type: {jobType}</p> : null}
          {payRate ? (
            <p className="mt-3 text-sm text-slate-700">
              <span className="font-medium text-slate-500">Pay Rate :</span>{" "}
              <span className="font-semibold text-slate-900">{payRate}</span>
            </p>
          ) : null}

          <section className="mt-8">
            <h2 className={JOB_POSTING_SECTION_HEADING_CLASS}>Job summary</h2>
            <style>{JOB_POSTING_DESCRIPTION_CSS.replaceAll(".job-posting-description", ".public-job-description")}</style>
            <JobDescriptionHtml
              html={descriptionHtml}
              className="public-job-description mt-4"
              emptyLabel=""
            />
          </section>
          {job.responsibilities ? (
            <section className="mt-7">
              <h2 className={JOB_POSTING_SECTION_HEADING_CLASS}>Responsibilities</h2>
              <p className={`mt-3 whitespace-pre-wrap ${JOB_POSTING_BODY_CLASS}`}>
                {job.responsibilities}
              </p>
            </section>
          ) : null}
          {job.qualifications ? (
            <section className="mt-7">
              <h2 className={JOB_POSTING_SECTION_HEADING_CLASS}>Qualifications</h2>
              <p className={`mt-3 whitespace-pre-wrap ${JOB_POSTING_BODY_CLASS}`}>
                {job.qualifications}
              </p>
            </section>
          ) : null}
          {separateBenefits.length ? (
            <section className="mt-7">
              <h2 className={JOB_POSTING_SECTION_HEADING_CLASS}>Benefits</h2>
              <ul className={`mt-3 list-outside list-disc space-y-1.5 pl-5 ${JOB_POSTING_BODY_CLASS}`}>
                {separateBenefits.map((benefit) => (
                  <li key={benefit}>{benefit}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </article>
        <aside className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-6">
          <h2 className="font-semibold text-slate-900">{acceptingApplications ? "Ready to apply?" : "Applications closed"}</h2>
          <p className={`mt-2 ${JOB_POSTING_HELPER_CLASS}`}>
            {canApply
              ? "Start by uploading your resume. An account is not required."
              : !acceptingApplications ? "This posting is no longer accepting applications. Browse available jobs for other opportunities." : "This job is posted for visibility. Online applications are not open yet."}
          </p>
          {canApply ? (
            <Link
              href={applyUrl}
              className="mt-5 flex w-full items-center justify-center rounded-lg bg-[color:var(--brand-primary)] px-4 py-3 text-sm font-semibold text-white transition hover:brightness-95"
            >
              Apply
            </Link>
          ) : (
            <span
              className="mt-5 flex w-full cursor-not-allowed items-center justify-center rounded-lg bg-slate-200 px-4 py-3 text-sm font-semibold text-slate-500"
              title={acceptingApplications ? "Online applications are not available for this job yet" : "This job is no longer accepting applications"}
            >
              Apply
            </span>
          )}
          {job.application_deadline ? (
            <p className="mt-3 text-xs text-slate-500">
              Apply by {formatEastern(job.application_deadline, { month: "long", day: "numeric", year: "numeric" })}
            </p>
          ) : null}
          <PublicJobShareControls
            shareUrl={shareUrl}
            title={title}
            companyName={tenant.name}
          />
        </aside>
      </div>
    </main>
  );
}
