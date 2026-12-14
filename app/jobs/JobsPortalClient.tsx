"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTenantBranding } from "@/app/components/tenant/TenantBrandingContext";
import { JobDetailPanel } from "@/app/jobs/JobDetailPanel";
import { JobResultCard } from "@/app/jobs/JobResultCard";
import { JobsBoardFilters } from "@/app/jobs/JobsBoardFilters";
import { JobsBoardSortMenu } from "@/app/jobs/JobsBoardSortMenu";
import { SERVICE_AREA_COPY } from "@/lib/service-area/copy";
import { NO_OPEN_POSITIONS_MESSAGE } from "@/lib/jobs/public-application-routing";
import {
  buildJobsBoardHref,
  buildPublicJobsApiSearchParams,
  hasActiveJobsBoardFilters,
  parseJobsBoardSearchParams,
  parsePublicJobsQueryTags,
  PUBLIC_JOBS_DESKTOP_MIN_WIDTH,
  PUBLIC_JOBS_PAGE_SIZE,
  resolveSelectedJobToken,
  serializePublicJobsQueryTags,
  sortPublicBoardJobs,
  type JobsBoardActiveChip,
  type JobsBoardUrlState,
  type PublicBoardJob,
} from "@/lib/jobs/public-jobs-board";
import { writeCachedTenantBranding } from "@/lib/tenant/client-branding-cache";
import { fetchTenantBranding } from "@/lib/tenant/fetch-tenant-branding";
import {
  isTenantApplicantPortalSlug,
  type TenantBranding,
} from "@/lib/tenant/tenant-branding";
import { resolveTenantSlugForClient } from "@/lib/tenant/resolve-tenant-context";

type Option = { id: string; name: string; profession_id?: string };

/** Fold legacy `location=` into advanced-search tags so one chip bar covers city/state too. */
function mergePublicJobsSearchTags(q: string, location: string): string[] {
  const tags = parsePublicJobsQueryTags(q);
  const loc = location.trim();
  if (!loc) return tags;
  if (tags.some((tag) => tag.toLowerCase() === loc.toLowerCase())) return tags;
  return parsePublicJobsQueryTags(serializePublicJobsQueryTags([...tags, loc]));
}

function resolveJobsBoardTenantSlug(
  search: string,
  path: string,
  brandingSlug: string | null | undefined
): string {
  const resolved = resolveTenantSlugForClient(search, { path });
  if (resolved.slug) return resolved.slug;
  const fromBranding = brandingSlug?.trim().toLowerCase() ?? "";
  return isTenantApplicantPortalSlug(fromBranding) ? fromBranding : "";
}

type BoardUrlPatch = Partial<
  Pick<
    JobsBoardUrlState,
    | "q"
    | "professionId"
    | "specialtyId"
    | "location"
    | "employmentType"
    | "locationType"
    | "sort"
    | "page"
    | "job"
    | "panel"
  >
>;

function useIsDesktopBoard() {
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(`(min-width: ${PUBLIC_JOBS_DESKTOP_MIN_WIDTH}px)`);
    const sync = () => setIsDesktop(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return isDesktop;
}

export default function JobsPortalClient() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const contextBranding = useTenantBranding();
  const [liveBranding, setLiveBranding] = useState<TenantBranding | null>(null);
  const branding = liveBranding ?? contextBranding;
  const isDesktop = useIsDesktopBoard();
  const boardState = useMemo(() => parseJobsBoardSearchParams(searchParams), [searchParams]);
  const landedWithJobRef = useRef(Boolean(boardState.job));
  const listScrollRef = useRef<HTMLDivElement>(null);
  const savedListScrollRef = useRef(0);
  const selectedCardRef = useRef<HTMLButtonElement | null>(null);
  const backButtonRef = useRef<HTMLButtonElement | null>(null);
  const selectedTokenRef = useRef<string | null>(boardState.job);

  const [tenant, setTenant] = useState(
    () => searchParams.get("tenant")?.trim().toLowerCase() ?? ""
  );
  const [tenantReady, setTenantReady] = useState(false);
  const [jobs, setJobs] = useState<PublicBoardJob[]>([]);
  const [professions, setProfessions] = useState<Option[]>([]);
  const [specialties, setSpecialties] = useState<Option[]>([]);
  const [tenantName, setTenantName] = useState("");
  const [queryTags, setQueryTags] = useState(() =>
    mergePublicJobsSearchTags(boardState.q, boardState.location)
  );
  const [selectedToken, setSelectedToken] = useState<string | null>(boardState.job);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(boardState.panel === "detail");
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    selectedTokenRef.current = selectedToken;
  }, [selectedToken]);

  useEffect(() => {
    const slug = resolveJobsBoardTenantSlug(
      window.location.search,
      window.location.pathname,
      contextBranding.slug
    );
    setTenant(slug);
    setTenantReady(true);
  }, [contextBranding.slug, searchParams]);

  // Re-fetch public branding by subdomain/slug so SSR fallback (Brass gold) cannot stick
  // when `?tenant=` is a subdomain label rather than tenants.slug.
  useEffect(() => {
    if (!tenantReady || !isTenantApplicantPortalSlug(tenant)) {
      setLiveBranding(null);
      return;
    }
    let cancelled = false;
    void fetchTenantBranding(
      `/api/tenant-branding?subdomain=${encodeURIComponent(tenant)}`
    )
      .then((payload) => {
        if (cancelled || !payload.branding?.id) return;
        setLiveBranding(payload.branding);
        writeCachedTenantBranding(payload.branding);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [tenant, tenantReady]);

  useEffect(() => {
    setQueryTags(mergePublicJobsSearchTags(boardState.q, boardState.location));
  }, [boardState.q, boardState.location]);

  const boardStateRef = useRef(boardState);
  useEffect(() => {
    boardStateRef.current = boardState;
  }, [boardState]);

  const lastHrefRef = useRef("");
  useEffect(() => {
    if (!tenant) return;
    lastHrefRef.current = buildJobsBoardHref({
      tenant,
      q: boardState.q,
      professionId: boardState.professionId,
      specialtyId: boardState.specialtyId,
      location: boardState.location,
      employmentType: boardState.employmentType,
      locationType: boardState.locationType,
      sort: boardState.sort,
      page: boardState.page,
      job: selectedToken ?? boardState.job,
      panel: mobileDetailOpen && !isDesktop ? "detail" : null,
    });
  }, [
    boardState,
    isDesktop,
    mobileDetailOpen,
    selectedToken,
    tenant,
  ]);

  const replaceBoardUrl = useCallback(
    (patch: BoardUrlPatch) => {
      if (!tenant) return;
      const current = boardStateRef.current;
      const href = buildJobsBoardHref({
        tenant,
        q: "q" in patch ? (patch.q ?? "") : current.q,
        professionId: "professionId" in patch ? (patch.professionId ?? "") : current.professionId,
        specialtyId: "specialtyId" in patch ? (patch.specialtyId ?? "") : current.specialtyId,
        location: "location" in patch ? (patch.location ?? "") : current.location,
        employmentType: "employmentType" in patch ? (patch.employmentType ?? "") : current.employmentType,
        locationType: "locationType" in patch ? (patch.locationType ?? "") : current.locationType,
        sort: "sort" in patch ? patch.sort! : current.sort,
        page: "page" in patch ? patch.page! : current.page,
        job: patch.job === undefined ? selectedToken ?? current.job : patch.job,
        panel:
          patch.panel === undefined
            ? mobileDetailOpen && !isDesktop
              ? "detail"
              : null
            : patch.panel,
      });
      if (href === lastHrefRef.current) return;
      lastHrefRef.current = href;
      router.replace(href, { scroll: false });
    },
    [isDesktop, mobileDetailOpen, router, selectedToken, tenant]
  );
  const replaceBoardUrlRef = useRef(replaceBoardUrl);
  useEffect(() => {
    replaceBoardUrlRef.current = replaceBoardUrl;
  }, [replaceBoardUrl]);

  useEffect(() => {
    if (!tenantReady) return;
    if (!tenant) {
      setError("Open this page from your employer's tenant job portal.");
      setLoading(false);
      setJobs([]);
      setTotal(0);
      return;
    }
    const params = buildPublicJobsApiSearchParams({
      tenant,
      q: boardState.q,
      professionId: boardState.professionId,
      specialtyId: boardState.specialtyId,
      location: boardState.location,
      employmentType: boardState.employmentType,
      locationType: boardState.locationType,
      page: boardState.page,
      pageSize: PUBLIC_JOBS_PAGE_SIZE,
    });
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetch(`/api/public/jobs?${params}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(payload.error || "Failed to load jobs");
        setJobs((payload.jobs ?? []) as PublicBoardJob[]);
        setTotal(payload.total ?? 0);
        setProfessions(payload.filters?.professions ?? []);
        setSpecialties(payload.filters?.specialties ?? []);
        setTenantName(payload.tenant?.name ?? "");
        setError("");
        listScrollRef.current?.scrollTo({ top: 0 });
      })
      .catch((loadError) => {
        if (controller.signal.aborted || (loadError instanceof DOMException && loadError.name === "AbortError")) return;
        const raw = loadError instanceof Error ? loadError.message : "Failed to load jobs";
        setError(
          /tenant not found/i.test(raw)
            ? "Tenant not found. Check the employer link or tenant name and try again."
            : raw
        );
        setJobs([]);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [
    boardState.employmentType,
    boardState.location,
    boardState.locationType,
    boardState.page,
    boardState.professionId,
    boardState.q,
    boardState.specialtyId,
    tenant,
    tenantReady,
  ]);

  useEffect(() => {
    if (loading) return;
    const urlJobInResults =
      boardState.job && jobs.some((job) => job.public_job_token === boardState.job)
        ? boardState.job
        : null;
    const preferred =
      urlJobInResults ??
      (selectedTokenRef.current &&
      jobs.some((job) => job.public_job_token === selectedTokenRef.current)
        ? selectedTokenRef.current
        : null);
    // Desktop split needs a selected job for the details pane; mobile waits for a tap.
    const resolved = resolveSelectedJobToken(jobs, preferred, {
      fallbackToFirst: isDesktop,
    });
    setSelectedToken(resolved);
    selectedTokenRef.current = resolved;
    if (resolved !== boardState.job) {
      // On mobile, never inject the first job into the URL until the user selects one.
      if (isDesktop || boardState.job || resolved === null) {
        replaceBoardUrlRef.current({ job: resolved });
      }
    }
    if (!jobs.length) setMobileDetailOpen(false);
  }, [boardState.job, isDesktop, jobs, loading]);

  useEffect(() => {
    if (boardState.employmentType === "Contract" && boardState.locationType) {
      replaceBoardUrlRef.current({ locationType: "", page: boardState.page });
    }
  }, [boardState.employmentType, boardState.locationType, boardState.page]);

  useEffect(() => {
    // Deep links / shared job URLs can open mobile detail once; first visits stay on the list.
    if (!isDesktop && landedWithJobRef.current && boardState.job) {
      setMobileDetailOpen(true);
    }
  }, [boardState.job, isDesktop]);

  useEffect(() => {
    if (mobileDetailOpen && !isDesktop) {
      backButtonRef.current?.focus();
    }
  }, [isDesktop, mobileDetailOpen, selectedToken]);

  const filteredSpecialties = useMemo(
    () => specialties.filter((item) => !boardState.professionId || item.profession_id === boardState.professionId),
    [boardState.professionId, specialties]
  );
  const visibleJobs = useMemo(
    () => sortPublicBoardJobs(jobs, boardState.sort, boardState.q, boardState.location),
    [boardState.location, boardState.q, boardState.sort, jobs]
  );
  const pageCount = Math.max(1, Math.ceil(total / PUBLIC_JOBS_PAGE_SIZE));
  const selectedJob = visibleJobs.find((job) => job.public_job_token === selectedToken) ?? null;
  const companyName = tenantName || branding.companyName;
  const hasActiveFilters = hasActiveJobsBoardFilters(boardState);
  const showMobileDetail = mobileDetailOpen && !isDesktop;
  const primaryHex = branding.primaryHex || "#0D9488";
  const tenantMissing =
    /tenant not found|no tenant|unknown tenant|open this page from your employer/i.test(error);
  const emptyDetailsMessage = error
    ? tenantMissing
      ? error
      : "Jobs could not be loaded. Try again in a moment."
    : boardState.location.trim()
      ? SERVICE_AREA_COPY.empty_city_search
    : hasActiveFilters
      ? "No matching jobs. Clear filters or try a different search."
      : "There are no open positions to display yet.";

  const selectJob = (token: string, openMobileDetail: boolean) => {
    if (openMobileDetail && listScrollRef.current) {
      savedListScrollRef.current = listScrollRef.current.scrollTop;
    }
    selectedTokenRef.current = token;
    setSelectedToken(token);
    if (openMobileDetail) setMobileDetailOpen(true);
    replaceBoardUrl({
      job: token,
      panel: openMobileDetail && !isDesktop ? "detail" : null,
    });
    window.requestAnimationFrame(() => {
      selectedCardRef.current?.scrollIntoView({ block: "nearest" });
    });
  };

  const closeMobileDetail = () => {
    setMobileDetailOpen(false);
    replaceBoardUrl({ panel: null, job: selectedToken });
    window.requestAnimationFrame(() => {
      if (listScrollRef.current) listScrollRef.current.scrollTop = savedListScrollRef.current;
      selectedCardRef.current?.focus();
    });
  };

  const applySearchTags = (tags: string[]) => {
    setLoading(true);
    const serialized = serializePublicJobsQueryTags(tags);
    const nextTags = parsePublicJobsQueryTags(serialized);
    setQueryTags(nextTags);
    boardStateRef.current = {
      ...boardStateRef.current,
      q: serialized,
      location: "",
      page: 1,
    };
    replaceBoardUrl({ q: serialized, location: "", page: 1 });
    return nextTags;
  };

  const resetSearch = () => {
    setLoading(true);
    setQueryTags([]);
    boardStateRef.current = {
      ...boardStateRef.current,
      q: "",
      location: "",
      page: 1,
    };
    replaceBoardUrl({ q: "", location: "", page: 1 });
  };

  const clearAllSearchAndFilters = () => {
    setLoading(true);
    setQueryTags([]);
    boardStateRef.current = {
      ...boardStateRef.current,
      q: "",
      location: "",
      professionId: "",
      specialtyId: "",
      employmentType: "",
      locationType: "",
      page: 1,
    };
    replaceBoardUrl({
      q: "",
      location: "",
      professionId: "",
      specialtyId: "",
      employmentType: "",
      locationType: "",
      page: 1,
    });
  };

  const removeChip = (key: JobsBoardActiveChip["key"]) => {
    const current = boardStateRef.current;
    if (key === "professionId") {
      boardStateRef.current = { ...current, professionId: "", specialtyId: "", page: 1 };
      replaceBoardUrl({ professionId: "", specialtyId: "", page: 1 });
    } else if (key === "specialtyId") {
      boardStateRef.current = { ...current, specialtyId: "", page: 1 };
      replaceBoardUrl({ specialtyId: "", page: 1 });
    } else if (key === "employmentType") {
      boardStateRef.current = { ...current, employmentType: "", page: 1 };
      replaceBoardUrl({ employmentType: "", page: 1 });
    } else {
      boardStateRef.current = { ...current, locationType: "", page: 1 };
      replaceBoardUrl({ locationType: "", page: 1 });
    }
  };

  return (
    <main
      className="flex h-dvh min-h-0 flex-col overflow-hidden bg-white text-slate-900"
      style={{ "--brand-primary": primaryHex } as React.CSSProperties}
    >
      <header className="shrink-0 border-b border-slate-200/80 bg-white">
        <div className="h-1 w-full" style={{ backgroundColor: primaryHex }} />
        <div className="w-full px-4 py-4 sm:px-5 lg:px-6">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--brand-primary)]">
              {companyName}
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Open Positions
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Find a published role that matches your background.
            </p>
          </div>
          <div id="jobs-board-filters" className="mt-4">
            <JobsBoardFilters
              queryTags={queryTags}
              professionId={boardState.professionId}
              specialtyId={boardState.specialtyId}
              employmentType={boardState.employmentType}
              locationType={boardState.locationType}
              professions={professions}
              specialties={filteredSpecialties}
              onEmploymentTypeChange={(value) =>
                replaceBoardUrl({
                  employmentType: value,
                  // Contract jobs don't use workplace type — drop it when Contract is selected.
                  ...(value === "Contract" ? { locationType: "" } : {}),
                  page: 1,
                })
              }
              onLocationTypeChange={(value) => replaceBoardUrl({ locationType: value, page: 1 })}
              onSearch={applySearchTags}
              onResetSearch={resetSearch}
              onClearSecondary={clearAllSearchAndFilters}
              onRemoveChip={removeChip}
            />
          </div>
        </div>
      </header>

      <div className="flex min-h-0 w-full flex-1 flex-col px-4 py-4 sm:px-5 lg:px-6">
        {error ? (
          <div
            role="alert"
            data-testid="jobs-error"
            className="mb-3 rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {error}
          </div>
        ) : null}

        <div
          data-testid="jobs-split-view"
          data-layout={isDesktop ? "split" : "stack"}
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden lg:flex-row lg:gap-5"
        >
          <section
            data-testid="jobs-results-panel"
            aria-label="Job results"
            className={`min-h-0 w-full flex-col lg:flex lg:w-[min(100%,24rem)] lg:max-w-[36%] lg:flex-none ${
              showMobileDetail ? "hidden" : "flex flex-1"
            }`}
          >
            <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <p className="text-sm font-medium text-slate-700" aria-live="polite">
                {loading ? "Loading jobs…" : `${total} ${total === 1 ? "Job" : "Jobs"}`}
              </p>
              <JobsBoardSortMenu
                value={boardState.sort}
                onChange={(sort) => replaceBoardUrl({ sort, page: 1 })}
              />
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <div
                ref={listScrollRef}
                className="jobs-board-scroll h-full min-h-0 overflow-y-auto"
              >
              {loading ? (
                <div data-testid="jobs-loading" className="space-y-2.5" aria-busy="true" aria-label="Loading jobs">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <div key={index} className="h-24 animate-pulse rounded-lg border border-slate-100 bg-slate-50 motion-reduce:animate-none" />
                  ))}
                </div>
              ) : null}
              {!loading && !error && jobs.length === 0 ? (
                <div
                  data-testid="jobs-empty"
                  className="rounded-lg border border-dashed border-slate-200 bg-white px-6 py-14 text-center"
                >
                  <p className="text-sm font-medium text-slate-800">
                    {boardState.location.trim()
                      ? SERVICE_AREA_COPY.empty_city_search
                      : hasActiveFilters
                        ? "No jobs matched your search."
                        : NO_OPEN_POSITIONS_MESSAGE}
                  </p>
                  {hasActiveFilters ? (
                    <>
                      <p className="mt-1 text-sm text-slate-500">
                        Try removing filters or changing the job title or location.
                      </p>
                      <button
                        type="button"
                        onClick={clearAllSearchAndFilters}
                        className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-[color:var(--brand-primary)] px-4 text-sm font-semibold text-white"
                      >
                        Clear filters
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
              {!loading && !error ? (
                <div className="space-y-2.5" role="listbox" aria-label="Open positions">
                  {visibleJobs.map((job) => {
                    const token = job.public_job_token;
                    const selected = token === selectedToken;
                    return (
                      <JobResultCard
                        key={token}
                        job={job}
                        companyName={companyName}
                        selected={selected}
                        buttonRef={selected ? (node) => { selectedCardRef.current = node; } : undefined}
                        onSelect={() => selectJob(token, !isDesktop)}
                      />
                    );
                  })}
                </div>
              ) : null}
              </div>
            </div>
            <div className="flex shrink-0 gap-2 pt-3 sm:justify-center">
              <button
                type="button"
                disabled={boardState.page <= 1 || loading}
                onClick={() => replaceBoardUrl({ page: Math.max(1, boardState.page - 1) })}
                className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg border border-slate-200 bg-[#EEF2F7] px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none sm:min-w-[7.5rem]"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={boardState.page >= pageCount || loading}
                onClick={() => replaceBoardUrl({ page: Math.min(pageCount, boardState.page + 1) })}
                className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg border border-slate-200 bg-[#EEF2F7] px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none sm:min-w-[7.5rem]"
              >
                Next
              </button>
            </div>
          </section>

          <section
            aria-label="Selected job details"
            className={`min-h-0 w-full flex-col bg-white lg:flex lg:min-h-0 lg:min-w-0 lg:flex-1 lg:overflow-hidden lg:rounded-lg lg:border lg:border-slate-200 ${
              showMobileDetail ? "fixed inset-0 z-40 flex lg:static lg:z-auto" : "hidden"
            }`}
          >
            <JobDetailPanel
              job={selectedJob}
              companyName={companyName}
              tenantSlug={tenant}
              stacked={!isDesktop}
              emptyMessage={
                !loading && jobs.length === 0 && !tenantMissing
                  ? emptyDetailsMessage
                  : undefined
              }
              onBack={closeMobileDetail}
              backButtonRef={(node) => {
                backButtonRef.current = node;
              }}
            />
          </section>
        </div>
      </div>
    </main>
  );
}
