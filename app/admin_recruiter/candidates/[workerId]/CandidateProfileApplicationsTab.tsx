"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import {
  formatProfileMatchStatusLabel,
  type CandidateProfileApplication,
} from "@/lib/admin/candidate-profile-view";
import { formatMatchScore } from "@/lib/jobs/match-analysis/display";
import { isTerminalApplicationStatus } from "@/lib/onboarding/workflow-phase";
import { useSeededTenantEdition } from "@/lib/admin/hooks/use-staff-module-access";
import { applicationReviewHref } from "./candidate-profile-ui";

const CARD_CLASS = "rounded-xl border border-[#E5E7EB] bg-white";

const TABLE_HEADER_CLASS =
  "px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-[#94A3B8] first:pl-5 last:pr-5";

const TABLE_CELL_CLASS = "px-4 py-4 align-middle text-sm text-[#0F172A] first:pl-5 last:pr-5";

function displayValue(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : "—";
}

function applicationStatusLabel(row: CandidateProfileApplication): string {
  return displayValue(row.statusName || row.status);
}

function isFrozenApplication(row: CandidateProfileApplication): boolean {
  return isTerminalApplicationStatus(row.status);
}

function applicationMatchFields(row: CandidateProfileApplication) {
  const matchStatus =
    row.matchFitLabel?.trim() ||
    formatProfileMatchStatusLabel(row.matchCategory, row.matchScore);
  const matchScore = formatMatchScore(row.matchScore);
  return { matchStatus, matchScore };
}

type CandidateProfileApplicationsTabProps = {
  applications: CandidateProfileApplication[];
  onScheduleInterview: () => void;
};

function ApplicationMobileCard({
  row,
  showBillRate,
  showClientFacility,
}: {
  row: CandidateProfileApplication;
  showBillRate: boolean;
  showClientFacility: boolean;
}) {
  const { matchStatus, matchScore } = applicationMatchFields(row);
  const frozen = isFrozenApplication(row);
  const statusNote = row.statusNote?.trim();

  return (
    <article className="w-full min-w-0 rounded-xl border border-[#E5E7EB] bg-white p-4">
      <Link
        href={applicationReviewHref(row.id, row.jobRequisitionId)}
        className="block break-words text-sm font-semibold text-[color:var(--brand-primary)] hover:underline"
      >
        {row.jobTitle}
      </Link>
      <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        {showClientFacility ? (
          <>
            <div className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wide text-[#94A3B8]">Client</dt>
              <dd className="mt-0.5 break-words text-[#0F172A]">{displayValue(row.clientName)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wide text-[#94A3B8]">Facility</dt>
              <dd className="mt-0.5 break-words text-[#0F172A]">
                {displayValue(row.facilityName || row.companyName)}
              </dd>
            </div>
          </>
        ) : null}
        <div className="min-w-0">
          <dt className="text-xs font-medium uppercase tracking-wide text-[#94A3B8]">Location</dt>
          <dd className="mt-0.5 break-words text-[#0F172A]">{displayValue(row.location)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs font-medium uppercase tracking-wide text-[#94A3B8]">Status</dt>
          <dd className="mt-0.5 break-words font-medium text-[#0F172A]">
            {applicationStatusLabel(row)}
            {frozen && statusNote ? (
              <span className="mt-0.5 block text-xs font-normal text-[#64748B]">{statusNote}</span>
            ) : null}
          </dd>
        </div>
        {showBillRate ? (
          <div className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-[#94A3B8]">Bill Rate</dt>
            <dd className="mt-0.5 text-[#0F172A]">{displayValue(row.billRate)}</dd>
          </div>
        ) : null}
        <div className="min-w-0">
          <dt className="text-xs font-medium uppercase tracking-wide text-[#94A3B8]">
            Agreed Pay Rate
          </dt>
          <dd className="mt-0.5 text-[#0F172A]">{displayValue(row.agreedPayRate)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs font-medium uppercase tracking-wide text-[#94A3B8]">Match Status</dt>
          <dd className="mt-0.5 break-words text-[#0F172A]">{matchStatus}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs font-medium uppercase tracking-wide text-[#94A3B8]">Match Score</dt>
          <dd className="mt-0.5 font-semibold text-[#0F172A]">{matchScore}</dd>
        </div>
      </dl>
    </article>
  );
}

export function CandidateProfileApplicationsTab({
  applications,
  onScheduleInterview,
}: CandidateProfileApplicationsTabProps) {
  const canScheduleInterview = applications.some((row) => !isFrozenApplication(row));
  const isSmb = useSeededTenantEdition() === "smb";
  // SMB FSD A11: bill rate is Staffing-only (the API also strips it for SMB tenants).
  const showBillRate = !isSmb;
  // BUG-546: Client / Facility are Staffing (client placement) concepts; SMB jobs have neither.
  const showClientFacility = !isSmb;

  return (
    <section className={`${CARD_CLASS} mt-5 overflow-hidden`}>
      <div className="flex flex-col gap-4 border-b border-[#E5E7EB] px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-[#0F172A]">Applications</h2>
          <p className="mt-1 text-sm text-[#64748B]">
            One person. Each bind has its own pipeline status and match.
          </p>
        </div>
        <button
          type="button"
          onClick={onScheduleInterview}
          disabled={!canScheduleInterview}
          title={
            canScheduleInterview
              ? undefined
              : "No open applications left to schedule (others were frozen after offer accept)."
          }
          className="inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[color:var(--brand-primary)] px-4 text-sm font-semibold text-white transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Schedule an Interview
        </button>
      </div>

      {applications.length === 0 ? (
        <p className="px-5 py-10 text-sm text-[#64748B]">
          This candidate has not applied to any jobs yet.
        </p>
      ) : (
        <>
          {/* BUG-148: stacked cards below 768px; desktop/web table unchanged at md+ */}
          <div className="flex flex-col gap-3 p-4 md:hidden">
            {applications.map((row) => (
              <ApplicationMobileCard
                key={row.id}
                row={row}
                showBillRate={showBillRate}
                showClientFacility={showClientFacility}
              />
            ))}
          </div>
          <div className="hidden overflow-x-auto overscroll-x-contain md:block">
            <table className="min-w-[1100px] w-full text-left">
              <thead>
                <tr className="border-b border-[#E5E7EB]">
                  <th className={TABLE_HEADER_CLASS}>Job Title</th>
                  {showClientFacility ? (
                    <>
                      <th className={TABLE_HEADER_CLASS}>Client</th>
                      <th className={TABLE_HEADER_CLASS}>Facility</th>
                    </>
                  ) : null}
                  <th className={TABLE_HEADER_CLASS}>Location/Rem</th>
                  {showBillRate ? <th className={TABLE_HEADER_CLASS}>Bill Rate</th> : null}
                  <th className={TABLE_HEADER_CLASS}>Agreed Pay Rate</th>
                  <th className={TABLE_HEADER_CLASS}>Status</th>
                  <th className={TABLE_HEADER_CLASS}>Match Status</th>
                  <th className={TABLE_HEADER_CLASS}>Match Score</th>
                </tr>
              </thead>
              <tbody>
                {applications.map((row) => {
                  const { matchStatus, matchScore } = applicationMatchFields(row);
                  const frozen = isFrozenApplication(row);
                  const statusNote = row.statusNote?.trim();
                  return (
                    <tr key={row.id} className="border-b border-[#F1F5F9] last:border-b-0">
                      <td className={TABLE_CELL_CLASS}>
                        <Link
                          href={applicationReviewHref(row.id, row.jobRequisitionId)}
                          className="block max-w-[180px] truncate font-medium text-[color:var(--brand-primary)] hover:underline"
                        >
                          {row.jobTitle}
                        </Link>
                      </td>
                      {showClientFacility ? (
                        <>
                          <td className={TABLE_CELL_CLASS}>
                            <span className="block max-w-[140px] truncate">
                              {displayValue(row.clientName)}
                            </span>
                          </td>
                          <td className={TABLE_CELL_CLASS}>
                            <span className="block max-w-[160px] truncate">
                              {displayValue(row.facilityName || row.companyName)}
                            </span>
                          </td>
                        </>
                      ) : null}
                      <td className={TABLE_CELL_CLASS}>
                        <span className="block max-w-[140px] truncate">
                          {displayValue(row.location)}
                        </span>
                      </td>
                      {showBillRate ? (
                        <td className={TABLE_CELL_CLASS}>{displayValue(row.billRate)}</td>
                      ) : null}
                      <td className={TABLE_CELL_CLASS}>{displayValue(row.agreedPayRate)}</td>
                      <td className={TABLE_CELL_CLASS}>
                        <div className="min-w-0">
                          <p className="font-medium">{applicationStatusLabel(row)}</p>
                          {frozen && statusNote ? (
                            <p
                              className="mt-0.5 max-w-[220px] truncate text-xs text-[#64748B]"
                              title={statusNote}
                            >
                              {statusNote}
                            </p>
                          ) : null}
                        </div>
                      </td>
                      <td className={TABLE_CELL_CLASS}>{matchStatus}</td>
                      <td className={`${TABLE_CELL_CLASS} font-semibold`}>{matchScore}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
