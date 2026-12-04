"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import { JobDescriptionHtml } from "@/lib/jobs/job-description-html";
import { applicationPath } from "@/lib/tenant/with-tenant";
import { CANDIDATE_BTN_NAVY, CANDIDATE_BTN_OUTLINE, CandidatePageIntro } from "./candidate-portal-ui";

export type CandidateJobCardModel = {
  key: string;
  token: string;
  title: string;
  location: string;
  employmentType: string;
  locationType: string;
  postedLabel: string;
  payLabel: string;
  descriptionHtml: string;
  qualifications: string;
  responsibilities: string;
  benefits: string;
  applied: boolean;
};

type JobSortValue = "recent" | "pay" | "saved";

const JOB_SORT_OPTIONS: Array<{ value: JobSortValue; label: string }> = [
  { value: "recent", label: "Most recent" },
  { value: "pay", label: "Highest pay" },
  { value: "saved", label: "Saved jobs" },
];

const PAGE_SIZE = 11;

function JobSortDropdown({
  value,
  onChange,
}: {
  value: JobSortValue;
  onChange: (next: JobSortValue) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = JOB_SORT_OPTIONS.find((option) => option.value === value) ?? JOB_SORT_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label="Sort jobs"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex h-[30px] min-w-[150px] items-center justify-between gap-2 rounded-lg border border-[#CBD5E1] bg-white py-1 pr-2 pl-2.5 text-left text-[10px] leading-[15px] text-[#111827] outline-none transition hover:border-[#94A3B8] focus:border-[color:var(--brand-primary)] focus:outline-none focus:ring-0"
      >
        <span className="truncate">{selected.label}</span>
        <Image src="/icons/candidate-portal/sort.svg" alt="" width={16} height={16} />
      </button>
      {open ? (
        <ul
          role="listbox"
          aria-label="Sort jobs"
          className="absolute right-0 z-30 mt-1 w-full min-w-[150px] overflow-hidden rounded-lg border border-[#E5E7EB] bg-white py-1 shadow-lg"
        >
          {JOB_SORT_OPTIONS.map((option) => {
            const active = option.value === value;
            return (
              <li key={option.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`flex w-full px-2.5 py-1.5 text-left text-[10px] leading-[15px] outline-none transition focus:outline-none focus:ring-0 ${
                    active
                      ? "bg-[color:var(--brand-primary)] font-semibold text-white"
                      : "text-[#111827] hover:bg-[#F8FAFC]"
                  }`}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                >
                  {option.label}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function SaveJobBookmarkIcon({ saved }: { saved: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path
        d="M12.75 2.25H5.25C4.425 2.25 3.75 2.925 3.75 3.75V15.75L9 13.5L14.25 15.75V3.75C14.25 2.925 13.575 2.25 12.75 2.25Z"
        fill={saved ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatPosted(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export function formatCandidatePostedLabel(iso: string | null | undefined): string {
  const label = formatPosted(iso);
  return label ? `Posted: ${label}` : "";
}

export function formatCandidatePay(job: {
  pay_rate_min?: number | null;
  pay_rate_max?: number | null;
  pay_rate?: number | null;
  pay_rate_period?: string | null;
  rate_unit?: string | null;
}): string {
  const period = (job.pay_rate_period || job.rate_unit || "hr").replace(/^\//, "");
  const min = job.pay_rate_min;
  const max = job.pay_rate_max;
  if (min != null && max != null && min !== max) return `$${min} - $${max} / ${period}`;
  const single = min ?? max ?? job.pay_rate;
  if (single == null || Number.isNaN(Number(single))) return "";
  return `$${single} / ${period}`;
}

function DetailLine({ label, value }: { label: string; value: string }) {
  if (!value.trim()) return null;
  return (
    <p className="text-xs leading-4 text-[#111827]">
      <span className="font-semibold">{label}: </span>
      <span className="font-normal text-[#374151]">{value}</span>
    </p>
  );
}

export function CandidateFindJobsView({
  companyName,
  jobs,
  loading,
  error,
  query,
  location,
  employmentType,
  savedJobTokens = [],
  savingJobToken = null,
  onQueryChange,
  onLocationChange,
  onEmploymentTypeChange,
  onSearch,
  onApply,
  applySuccessMessage,
  onToggleSave,
}: {
  companyName: string;
  jobs: CandidateJobCardModel[];
  loading: boolean;
  error: string | null;
  query: string;
  location: string;
  employmentType: string;
  savedJobTokens?: string[];
  savingJobToken?: string | null;
  onQueryChange: (value: string) => void;
  onLocationChange: (value: string) => void;
  onEmploymentTypeChange: (value: string) => void;
  onSearch: () => void;
  onApply: (token: string) => void;
  applySuccessMessage?: string | null;
  onToggleSave?: (token: string, currentlySaved: boolean) => void | Promise<void>;
}) {
  const searchParams = useSearchParams();
  const tenant = searchParams?.get("tenant");
  const requestedJob = searchParams?.get("job");
  const [sort, setSort] = useState<JobSortValue>("recent");
  const [page, setPage] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(() => searchParams?.get("job") ?? null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(Boolean(requestedJob));
  const [shareStatus, setShareStatus] = useState("");

  const savedJobs = useMemo(() => new Set(savedJobTokens), [savedJobTokens]);

  const sorted = useMemo(() => {
    const next =
      sort === "saved" ? jobs.filter((job) => savedJobs.has(job.token) || savedJobs.has(job.key)) : [...jobs];
    if (sort === "pay") {
      next.sort((a, b) => {
        const amount = (label: string) => {
          const match = label.match(/\$(\d+(?:\.\d+)?)/g);
          if (!match?.length) return 0;
          return Math.max(...match.map((part) => Number(part.replace("$", ""))));
        };
        return amount(b.payLabel) - amount(a.payLabel);
      });
    }
    return next;
  }, [jobs, savedJobs, sort]);

  useEffect(() => {
    const index = sorted.findIndex((job) => job.token === requestedJob);
    setPage(index < 0 ? 0 : Math.floor(index / PAGE_SIZE));
    setSelectedKey(requestedJob ?? null);
  }, [sorted, requestedJob]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = sorted.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const selected = visible.find((job) => job.key === selectedKey || job.token === selectedKey) ?? visible[0] ?? null;

  async function shareJob(job: CandidateJobCardModel) {
    const path = applicationPath(`/jobs/${job.token}`, tenant);
    const url = `${window.location.origin}${path}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: job.title, url });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareStatus("Job link copied.");
    } catch {
      setShareStatus("Could not copy the link. Use Open public job to share this role.");
    }
  }

  return (
    <div className="w-full min-w-0 p-6">
      <div className={mobileDetailsOpen ? "hidden min-[1200px]:block" : ""}>
      <CandidatePageIntro
        eyebrow={companyName}
        title="Open Positions"
        subtitle="Find a published role that matches your background."
      />

      </div>
      <form
        className={`mb-6 items-center gap-5 ${mobileDetailsOpen ? "hidden min-[1200px]:flex" : "flex"}`}
        onSubmit={(event) => {
          event.preventDefault();
          onSearch();
        }}
      >
        <div className="flex min-w-0 flex-1 items-center rounded-lg border border-[#012352] bg-white p-1">
          <label className="flex h-[30px] min-w-0 flex-1 items-center gap-1 border-r border-[#CBD5E1] px-2.5">
            <Image src="/icons/candidate-portal/search.svg" alt="" width={12} height={12} />
            <span className="sr-only">Job title or keyword</span>
            <input
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search by job, skills, experience, location..."
              className="min-w-0 flex-1 bg-transparent text-[10px] leading-[15px] text-black outline-none placeholder:text-[#94A3B8]"
            />
          </label>
          <button type="submit" className="ml-1 inline-flex h-[30px] shrink-0 items-center rounded-lg bg-[color:var(--brand-secondary,#012352)] px-2.5 text-[10px] font-semibold text-white hover:brightness-110">
            Search
          </button>
        </div>
        <div className="relative">
          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#012352]"
            aria-label="Filter jobs"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <Image src="/icons/candidate-portal/filter.svg" alt="" width={16} height={16} />
          </button>
          {filtersOpen ? (
            <div className="absolute right-0 z-20 mt-2 w-44 rounded-lg border border-[#E5E7EB] bg-white p-2 shadow-lg">
              <label className="mb-3 block text-[11px] font-medium text-[#6B7280]">
                Location
                <input value={location} onChange={(event) => onLocationChange(event.target.value)} placeholder="City, state, or remote" className="mt-1 h-9 w-full rounded-md border border-[#CBD5E1] px-2 text-xs text-[#111827]" />
              </label>
              <label className="block text-[11px] font-medium text-[#6B7280]">
                Work type
                <select
                  value={employmentType}
                  onChange={(event) => onEmploymentTypeChange(event.target.value)}
                  className="mt-1 h-9 w-full rounded-md border border-[#CBD5E1] px-2 text-xs text-[#111827]"
                >
                  <option value="">Any</option>
                  <option value="W2">W2</option>
                  <option value="1099">1099</option>
                  <option value="Contract">Contract</option>
                </select>
              </label>
            </div>
          ) : null}
        </div>
      </form>

      {loading ? <p className="text-sm text-[#6B7280]">Loading open positions…</p> : null}
      {error ? <p className="text-sm text-[#B91C1C]">{error}</p> : null}

      {!loading && !error ? (
        <div className="grid items-start gap-[30px] min-[1200px]:grid-cols-[minmax(280px,387px)_minmax(0,1fr)]">
          <div className={mobileDetailsOpen ? "hidden min-[1200px]:block" : ""}>
            <div className="flex flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
              <div className="flex h-[58px] shrink-0 items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-3.5">
                <p className="text-xs text-[#6B7280]">
                  <span className="mr-1 font-semibold text-black">{sorted.length}</span>Jobs
                </p>
                <JobSortDropdown
                  value={sort}
                  onChange={(next) => {
                    setSort(next);
                    setPage(0);
                  }}
                />
              </div>
              <div className="max-h-[1506px] min-h-0 flex-1 overflow-y-auto max-[1199px]:max-h-[440px]">
                {visible.length === 0 ? (
                  <p className="px-5 py-8 text-sm text-[#6B7280]">
                    {sort === "saved"
                      ? "No saved jobs yet. Open a role and tap the bookmark to save it."
                      : "No published roles match this search."}
                  </p>
                ) : (
                  visible.map((job) => {
                    const active = selected?.key === job.key;
                    return (
                      <button
                        key={job.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedKey(job.key);
                          setExpanded(true);
                          setShareStatus("");
                          setMobileDetailsOpen(true);
                          window.scrollTo({top:0,behavior:"smooth"});
                        }}
                        className={`block min-h-[136px] w-full border-b border-l border-[#F3F4F6] px-5 py-5 text-left ${
                          active ? "border-l-[color:var(--brand-primary,#BC8B41)] bg-white" : "border-l-transparent hover:bg-[#FAFAFA]"
                        }`}
                      >
                        <p className="text-sm font-semibold leading-[18px] text-[#012352]">{job.title}</p>
                        <p className="mt-0.5 text-[11px] leading-[13px] text-[#6B7280]">{companyName}</p>
                        <p className="mt-3 text-[11px] leading-[13px] text-[#6B7280]">{job.location}</p>
                        {job.postedLabel ? (
                          <p className="mt-1.5 text-[11px] leading-[13px] text-[#6B7280]">{job.postedLabel}</p>
                        ) : null}
                        {job.payLabel ? <p className="mt-1.5 text-[11px] leading-[13px] text-black">{job.payLabel}</p> : null}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                className={`${CANDIDATE_BTN_OUTLINE} h-[30px] px-2.5 text-[10px]`}
                disabled={safePage === 0}
                onClick={() => setPage((current) => Math.max(0, current - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className={`${CANDIDATE_BTN_NAVY} h-[30px] px-2.5 text-[10px]`}
                disabled={safePage >= pageCount - 1}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </div>
          </div>

          <article className={`candidate-job-detail min-w-0 rounded-xl border border-[#E5E7EB] bg-white ${mobileDetailsOpen ? "" : "hidden min-[1200px]:block"}`}>
            <button type="button" className="m-4 text-xs font-semibold text-[#012352] min-[1200px]:hidden" onClick={() => setMobileDetailsOpen(false)}>← Back to jobs</button>
            {selected ? (
              <>
                <div className="grid items-center gap-4 border-b border-[#F3F4F6] px-5 py-3.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <p className="text-xs text-[#6B7280]">{companyName}</p>
                    <h2 className="mt-1 text-xl font-semibold leading-7 text-black">{selected.title}</h2>
                    <p className="text-sm text-[#6B7280]">{selected.location}</p>
                    <p className="mt-2 text-xs text-[#6B7280]">
                      {[selected.locationType, selected.employmentType].filter(Boolean).join(" · ")}
                      {selected.payLabel ? `  |  Pay Rate: ${selected.payLabel}` : ""}
                      {selected.postedLabel ? `  |  ${selected.postedLabel}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <div className="flex items-center">
                      <button
                        type="button"
                        aria-label={
                          savedJobs.has(selected.token) || savedJobs.has(selected.key)
                            ? "Unsave job"
                            : "Save job"
                        }
                        aria-pressed={savedJobs.has(selected.token) || savedJobs.has(selected.key)}
                        title="Save job"
                        disabled={Boolean(savingJobToken) || !onToggleSave}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-[#F3F4F6] disabled:opacity-60 ${
                          savedJobs.has(selected.token) || savedJobs.has(selected.key)
                            ? "text-[color:var(--brand-primary)]"
                            : "text-[#323232]"
                        }`}
                        onClick={() => {
                          const currentlySaved =
                            savedJobs.has(selected.token) || savedJobs.has(selected.key);
                          void onToggleSave?.(selected.token, currentlySaved);
                        }}
                      >
                        <SaveJobBookmarkIcon
                          saved={savedJobs.has(selected.token) || savedJobs.has(selected.key)}
                        />
                      </button>
                      <button
                        type="button"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[#F3F4F6]"
                        aria-label="Share job"
                        onClick={() => void shareJob(selected)}
                      >
                        <Image src="/icons/candidate-portal/share.svg" alt="" width={18} height={18} />
                      </button>
                    </div>
                    <button
                      type="button"
                      className={CANDIDATE_BTN_NAVY}
                      disabled={selected.applied}
                      onClick={() => onApply(selected.token)}
                    >
                      {selected.applied ? "Applied" : "Apply now"}
                    </button>
                    <a
                      href={applicationPath(`/jobs/${selected.token}`, tenant)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#012352] text-[#012352]"
                      aria-label="Open public job"
                    >
                      <Image src="/icons/candidate-portal/external-link.svg" alt="" width={14} height={14} />
                    </a>
                  </div>
                </div>
                {applySuccessMessage ? (
                  <p
                    role="status"
                    className="mx-5 mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
                  >
                    {applySuccessMessage}
                  </p>
                ) : null}
                <p role="status" className="px-5 text-xs text-[#6B7280]">{shareStatus}</p>
                <div className="space-y-1 px-5 py-5">
                  <DetailLine label="Job title" value={selected.title} />
                  <DetailLine label="Location" value={selected.locationType || selected.location} />
                  <DetailLine label="Employment type" value={selected.employmentType} />
                  <div id="candidate-job-description" className={`mt-5 border-t border-[#E5E7EB] pt-5 ${expanded ? "" : "max-h-40 overflow-hidden"}`}>
                    <h3 className="text-sm font-semibold text-black">Overview</h3>
                    <JobDescriptionHtml
                      html={selected.descriptionHtml}
                      className="mt-2 text-sm leading-6 text-[#374151]"
                      emptyLabel="No description has been published for this role."
                    />
                    {selected.qualifications ? (
                      <>
                        <h3 className="mt-4 text-sm font-semibold text-black">Qualifications</h3>
                        <JobDescriptionHtml html={selected.qualifications} className="mt-2 text-sm leading-6 text-[#374151]" />
                      </>
                    ) : null}
                    {selected.responsibilities ? (
                      <>
                        <h3 className="mt-4 text-sm font-semibold text-black">Responsibilities</h3>
                        <JobDescriptionHtml html={selected.responsibilities} className="mt-2 text-sm leading-6 text-[#374151]" />
                      </>
                    ) : null}
                    {selected.benefits ? (
                      <>
                        <h3 className="mt-4 text-sm font-semibold text-black">Benefits</h3>
                        <JobDescriptionHtml html={selected.benefits} className="mt-2 text-sm leading-6 text-[#374151]" />
                      </>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="mx-auto flex items-center justify-center gap-2 py-3 text-xs font-semibold text-[#012352]"
                    aria-expanded={expanded}
                    aria-controls="candidate-job-description"
                    onClick={() => setExpanded((value) => !value)}
                  >
                    {expanded ? "Show Less" : "Show More"}
                    <span className={expanded ? "" : "rotate-180"}><Image src="/icons/candidate-portal/collapse.svg" alt="" width={14} height={14} /></span>
                  </button>
                </div>
              </>
            ) : (
              <p className="px-5 py-10 text-sm text-[#6B7280]">Select a role to see the description.</p>
            )}
          </article>
        </div>
      ) : null}
    </div>
  );
}
