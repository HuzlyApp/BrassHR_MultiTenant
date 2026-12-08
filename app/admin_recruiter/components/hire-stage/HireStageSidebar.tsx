"use client";

import Link from "next/link";
import BrandedSvgIcon from "@/app/components/BrandedSvgIcon";
import { CandidateListAvatar } from "@/app/admin_recruiter/components/CandidateListAvatar";
import { candidateApplicantProfileHref } from "@/app/admin_recruiter/candidates/candidate-links";
import {
  applicationReferenceSourceTagClassName,
  formatApplicationReferenceSourceLabel,
} from "@/lib/jobs/application-reference-source";
import type { HireStageLifecycle } from "@/lib/onboarding/hire-stage-groups";
import { HireFigmaIcon, PRE_HIRE_UI_ICONS } from "./hire-figma-assets";
import { brandScaledFontSize, brandScaledLineHeight } from "@/lib/tenant/tenant-branding";

export type HireStageSidebarProfile = {
  name: string;
  role: string;
  statusLabel: string | null;
  photoUrl: string | null;
  workType: string | null;
  department: string | null;
  location: string | null;
  /** Raw application channel: `applicant` | `admin`. */
  source: string | null;
  dateApplied: string | null;
  /** Job requisition display title for the primary application. */
  jobName: string | null;
  jobRequisitionId: string | null;
  /** Job posting pay range (from job pay_rate_min / pay_rate_max). */
  jobPayRate: string | null;
  /** Application agreed offer rate when available; otherwise null. */
  agreedPayRate: string | null;
};

function jobDetailHref(jobRequisitionId: string) {
  return `/admin_recruiter/jobs/${encodeURIComponent(jobRequisitionId)}`;
}

function SidebarIconTile({
  src,
  alt,
  iconWidth,
  iconHeight,
}: {
  src: string;
  alt: string;
  iconWidth: number;
  iconHeight: number;
}) {
  return (
    <span
      className="relative inline-flex h-[50px] w-[50px] shrink-0 items-center justify-center overflow-hidden rounded-xl"
      style={{ backgroundColor: "var(--brand-secondary)" }}
    >
      <HireFigmaIcon
        src={src}
        alt={alt}
        width={iconWidth}
        height={iconHeight}
        tint="#FFFFFF"
      />
    </span>
  );
}

export function HireStageSidebar({
  lifecycle,
  profile,
  workerId,
  templateName,
  progressPercent,
  progressLabel,
  lastUpdated,
  showProceedToPostHire,
  onProceedToPostHire,
  proceedDisabledReason,
  proceedBusy,
  proceedNote,
  proceedError,
  aiAnalysisHref,
}: {
  lifecycle: HireStageLifecycle;
  profile: HireStageSidebarProfile;
  workerId?: string | null;
  aiAnalysisHref?: string | null;
  templateName: string | null;
  progressPercent: number;
  progressLabel: string;
  lastUpdated: string | null;
  showProceedToPostHire?: boolean;
  onProceedToPostHire?: () => void;
  proceedDisabledReason?: string | null;
  proceedBusy?: boolean;
  /** What proceeding does, shown under the button when it is enabled. */
  proceedNote?: string | null;
  proceedError?: string | null;
}) {
  const phaseLabel = lifecycle === "pre_hire" ? "Pre-hire" : "Post-hire";
  const clamped = Math.max(0, Math.min(100, progressPercent));
  const profileHref = workerId?.trim()
    ? candidateApplicantProfileHref(workerId.trim(), { from: "candidates" })
    : null;
  const jobHref = profile.jobRequisitionId?.trim()
    ? jobDetailHref(profile.jobRequisitionId.trim())
    : null;
  const jobName = profile.jobName?.trim() || profile.role?.trim() || "";
  const sourceLabel = formatApplicationReferenceSourceLabel(profile.source);

  return (
    <aside className="flex w-full max-w-none flex-col gap-4 self-stretch sm:max-w-[366px] sm:self-center lg:w-[366px] lg:max-w-[366px] lg:shrink-0 lg:self-start">
      <section
        className="flex w-full flex-col rounded-2xl border border-[#E8ECF0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5"
        style={{ minHeight: 420 }}
      >
        <h2
          className="text-center font-semibold"
          style={{ color: "#000000", fontSize: brandScaledFontSize(16), lineHeight: brandScaledLineHeight(24), fontWeight: 600 }}
        >
          Candidate Profile
        </h2>

        <div className="mt-6 flex justify-center">
          {profile.photoUrl ? (
            <div className="relative h-[88px] w-[88px] overflow-hidden rounded-full border-2 border-[#E8ECF0] bg-[#EEF2FF]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={profile.photoUrl}
                alt=""
                className="h-full w-full object-cover"
              />
            </div>
          ) : (
            <div className="flex h-[88px] w-[88px] items-center justify-center overflow-hidden rounded-full border-2 border-[#E8ECF0]">
              <CandidateListAvatar
                name={profile.name || "NA"}
                photoUrl={null}
                className="!h-full !w-full !text-2xl"
                size="md"
              />
            </div>
          )}
        </div>

        <div className="mt-4 text-center">
          {profileHref ? (
            <Link
              href={profileHref}
              className="font-semibold hover:underline"
              style={{ color: "#012352", fontSize: brandScaledFontSize(18), lineHeight: brandScaledLineHeight(28), fontWeight: 600 }}
              title="Open candidate profile"
            >
              {profile.name || "—"}
            </Link>
          ) : (
            <p
              className="font-semibold"
              style={{ color: "#012352", fontSize: brandScaledFontSize(18), lineHeight: brandScaledLineHeight(28), fontWeight: 600 }}
            >
              {profile.name || "—"}
            </p>
          )}
          <p
            className="mt-1 font-normal"
            style={{ color: "#6B7280", fontSize: brandScaledFontSize(14), lineHeight: brandScaledLineHeight(20), fontWeight: 400 }}
          >
            {profile.role || "—"}
          </p>
        </div>

        <dl className="mt-6 space-y-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <dt className="shrink-0 font-semibold text-black">Job Name</dt>
            <dd className="min-w-0 max-w-[55%] break-words text-right sm:max-w-[200px]">
              {jobName && jobHref ? (
                <Link
                  href={jobHref}
                  className="font-medium text-[color:var(--brand-primary)] hover:underline"
                  title="Open job detail"
                >
                  {jobName}
                </Link>
              ) : jobName ? (
                <span className="text-[#6B7280]">{jobName}</span>
              ) : (
                <span className="text-[#94A3B8]">—</span>
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="shrink-0 font-semibold text-black">Job Pay Rate</dt>
            <dd className="text-right text-[#6B7280]">{profile.jobPayRate || "—"}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="shrink-0 font-semibold text-black">Agreed Pay Rate</dt>
            <dd className="text-right text-[#6B7280]">{profile.agreedPayRate || "—"}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="shrink-0 font-semibold text-black">Work Type</dt>
            <dd>
              {profile.workType ? (
                <span
                  className="inline-flex rounded-md text-[11px] font-semibold"
                  style={{
                    color: "#12AA00",
                    backgroundColor: "color-mix(in srgb, #12AA00 12%, white)",
                    padding: "4px 6px",
                  }}
                >
                  {profile.workType}
                </span>
              ) : (
                <span className="text-[#94A3B8]">—</span>
              )}
            </dd>
          </div>
          {/* Department / Location stay hidden on Pre-Hire card for now */}
          <div className="flex items-center justify-between gap-3">
            <dt className="shrink-0 font-semibold text-black">Source</dt>
            <dd className="text-right">
              {sourceLabel ? (
                <span
                  className={`inline-flex max-w-[160px] truncate rounded-md px-2 py-0.5 text-[11px] font-semibold ${applicationReferenceSourceTagClassName(profile.source)}`}
                  title={sourceLabel}
                >
                  {sourceLabel}
                </span>
              ) : (
                <span className="text-[#94A3B8]">—</span>
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="shrink-0 font-semibold text-black">Date Applied</dt>
            <dd className="text-right text-[#6B7280]">{profile.dateApplied || "—"}</dd>
          </div>
        </dl>

        {profile.statusLabel ? (
          <div className="mt-auto flex justify-center pt-5">
            <span
              className="inline-flex rounded-md text-[11px] font-semibold"
              style={{
                color: "#0050AA",
                backgroundColor: "color-mix(in srgb, #0050AA 12%, white)",
                padding: "4px 6px",
              }}
            >
              {profile.statusLabel}
            </span>
          </div>
        ) : null}

        {aiAnalysisHref ? (
          <Link
            href={aiAnalysisHref}
            aria-label={`Open AI analysis overview for ${profile.name}`}
            className={`${profile.statusLabel ? "mt-3" : "mt-auto"} inline-flex w-full items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--brand-primary)]`}
            style={{
              color: "var(--brand-primary)",
              borderColor: "color-mix(in srgb, var(--brand-primary) 35%, white)",
              backgroundColor: "color-mix(in srgb, var(--brand-primary) 10%, white)",
            }}
          >
            <BrandedSvgIcon src="/ai-icon.svg" className="h-4 w-4" color="var(--brand-primary)" />
            AI Analysis Overview
          </Link>
        ) : null}
      </section>

      <section className="w-full rounded-2xl border border-[#E8ECF0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <span
              style={{
                color: "#374151",
                fontFamily: "var(--font-tenant-branding-inter), Inter, sans-serif",
                fontSize: brandScaledFontSize(16),
                fontWeight: 600,
                lineHeight: brandScaledLineHeight(24),
              }}
            >
              Progress
            </span>
            <span
              className="text-right"
              style={{
                color: "#374151",
                fontFamily: "var(--font-tenant-branding-inter), Inter, sans-serif",
                fontSize: brandScaledFontSize(12),
                fontWeight: 600,
                lineHeight: brandScaledLineHeight(16),
              }}
            >
              {clamped}% Completed
            </span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-[#E5E7EB]">
            <div
              className="h-full rounded-full bg-[#22C55E] transition-all duration-300"
              style={{ width: `${clamped}%` }}
            />
          </div>
          <p className="mt-2 text-xs font-medium text-[#64748B]">{progressLabel}</p>
          {lastUpdated ? (
            <p
              className="mt-4 flex items-center justify-center gap-1.5 text-center"
              style={{
                color: "#374151",
                fontFamily: "var(--font-tenant-branding-inter), Inter, sans-serif",
                fontSize: brandScaledFontSize(12),
                fontWeight: 600,
                lineHeight: brandScaledLineHeight(16),
              }}
            >
              <HireFigmaIcon src={PRE_HIRE_UI_ICONS.calendarDate} width={16} height={16} />
              Last Updated: {lastUpdated}
            </p>
          ) : null}
        </div>

        <div className="mt-5 space-y-4 border-t border-[#F1F5F9] pt-4">
          <div className="flex items-center gap-3">
            <SidebarIconTile
              src={PRE_HIRE_UI_ICONS.phasePeople}
              alt="Phase"
              iconWidth={25}
              iconHeight={22}
            />
            <div className="min-w-0">
              <p
                style={{
                  color: "#6B7280",
                  fontFamily: "var(--font-tenant-branding-inter), Inter, sans-serif",
                  fontSize: brandScaledFontSize(14),
                  fontWeight: 600,
                  lineHeight: brandScaledLineHeight(20),
                }}
              >
                Phase
              </p>
              <p className="text-sm font-semibold" style={{ color: "var(--brand-secondary)" }}>
                {phaseLabel}
              </p>
            </div>
          </div>

          <div className="border-t border-[#F1F5F9]" />

          <div className="flex items-center gap-3">
            <SidebarIconTile
              src={PRE_HIRE_UI_ICONS.templateSearch}
              alt="Template"
              iconWidth={29}
              iconHeight={29}
            />
            <div className="min-w-0">
              <p
                style={{
                  color: "#6B7280",
                  fontFamily: "var(--font-tenant-branding-inter), Inter, sans-serif",
                  fontSize: brandScaledFontSize(14),
                  fontWeight: 600,
                  lineHeight: brandScaledLineHeight(20),
                }}
              >
                Template
              </p>
              <p
                className="truncate text-sm font-semibold"
                style={{ color: "var(--brand-secondary)" }}
              >
                {templateName || "—"}
              </p>
            </div>
          </div>
        </div>
      </section>

      {showProceedToPostHire ? (
        <section
          className="w-full rounded-2xl border p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          style={{
            borderColor: "color-mix(in srgb, var(--brand-primary) 35%, white)",
            backgroundColor: "color-mix(in srgb, var(--brand-primary) 10%, white)",
          }}
        >
          <h3 className="text-sm font-semibold" style={{ color: "var(--brand-primary)" }}>
            Ready to move forward?
          </h3>
          <p className="mt-2 text-xs leading-relaxed text-[#64748B]">
            Start the pre-boarding process and prepare everything for new hire needs before day
            one.
          </p>
          <button
            type="button"
            onClick={onProceedToPostHire}
            disabled={Boolean(proceedDisabledReason) || proceedBusy}
            aria-busy={proceedBusy || undefined}
            title={proceedDisabledReason || undefined}
            className="mt-4 inline-flex w-full items-center justify-center gap-1 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            {proceedBusy ? "Moving to Post-hire…" : "Proceed to Post-hire process →"}
          </button>
          {proceedError ? (
            <p className="mt-2 text-[11px] text-rose-700" role="alert">
              {proceedError}
            </p>
          ) : proceedDisabledReason ? (
            <p className="mt-2 text-[11px] text-[#B45309]">{proceedDisabledReason}</p>
          ) : proceedNote ? (
            <p className="mt-2 text-[11px] text-[#64748B]">{proceedNote}</p>
          ) : null}
        </section>
      ) : null}
    </aside>
  );
}
