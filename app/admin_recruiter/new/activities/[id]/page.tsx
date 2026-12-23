"use client";

import { withScreenCache } from "@/lib/caching/screen-cache";

import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCandidateDetailChromeActive } from "../../../components/CandidateDetailChrome";
import DetailedCandidateHeader from "../../../components/DetailedCandidateHeader";
import DetailedTabs from "../../../components/DetailedTabs";
import CandidateDetailLoader from "../../../components/CandidateDetailLoader";
import {
  fetchStaffDetailJson,
  workerProfileApiUrl,
} from "@/lib/admin/staff-detail-fetch-cache";
import CandidateCommunicationHistory, {
  InboxChannelTabButtons,
  type InboxChannel,
} from "../../../components/CandidateCommunicationHistory";
import AddCallLogModal from "../../../components/AddCallLogModal";
import BrandedHistoryIcon from "../../../components/BrandedHistoryIcon";
import BrandedPhoneIcon from "../../../components/BrandedPhoneIcon";
import InterviewsPageClient from "../../../calendar/components/InterviewsPageClient";
import { useTenantBranding } from "@/app/components/tenant/TenantBrandingContext";
import {
  CANDIDATE_PIPELINE_REFRESH_EVENT,
  dispatchCandidatePipelineRefresh,
  type CandidatePipelineRefreshDetail,
} from "@/lib/admin/candidate-pipeline-events";
import { activityNoteSnippet } from "@/lib/admin/load-worker-activity";
import {
  callLogOutcomeLabel,
  formatCallDuration,
  ordinalCallAttempt,
  type WorkerCallLog,
} from "@/lib/admin/worker-call-logs";
import { humanizeActivityAction, collapseRepeatedProfileViews, formatActivityDetailSummary } from "@/lib/admin/humanize-activity-action";
import {
  Briefcase,
  Calendar,
  LogOut,
  Menu,
  Phone,
  Plus,
  RefreshCw,
  Settings,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from "lucide-react";
type WorkerProfile = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email?: string | null;
  job_role: string | null;
  status_label?: string;
  profile_photo_url?: string | null;
};

type WorkerProfileResponse = {
  worker: WorkerProfile;
  activity: {
    source: string;
    created_at: string | null;
    updated_at: string | null;
  };
  activity_history?: Array<{
    id: string | null;
    action: string | null;
    details?: Record<string, unknown> | null;
    actor_name?: string | null;
    created_at: string | null;
  }>;
};

type ActivityTab = "Calls" | "Inbox" | "Interview";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "NA";
  const first = parts[0]?.[0] ?? "";
  const last = parts[parts.length - 1]?.[0] ?? "";
  return (first + last).toUpperCase();
}

  function NewApplicantActivitiesPage() {
  return <Suspense fallback={<CandidateDetailLoader />}><ApplicantActivitiesContent /></Suspense>;
}

function ApplicantActivitiesContent() {
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const active: ActivityTab = requestedTab === "inbox" ? "Inbox" : requestedTab === "interview" ? "Interview" : "Calls";
  function setActive(tab: ActivityTab) {
    const query = new URLSearchParams(searchParams.toString());
    query.set("tab", tab.toLowerCase());
    window.history.replaceState(null, "", `?${query}`);
  }
  const pathname = usePathname();
  const params = useParams<{ id: string }>();
  const applicantId = params?.id;
  const chromeActive = useCandidateDetailChromeActive();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [leftNav, setLeftNav] = useState<"Recent Logs" | "History">("Recent Logs");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profile, setProfile] = useState<WorkerProfileResponse | null>(null);
  const [commRefreshKey, setCommRefreshKey] = useState(0);
  const [inboxChannel, setInboxChannel] = useState<InboxChannel>("sms");
  const [inboxRefreshing, setInboxRefreshing] = useState(false);
  const [callLogs, setCallLogs] = useState<WorkerCallLog[]>([]);
  const [callLogsLoading, setCallLogsLoading] = useState(false);
  const [callLogsError, setCallLogsError] = useState<string | null>(null);
  const [relativeNow, setRelativeNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setRelativeNow(Date.now()), 60_000); return () => clearInterval(timer); }, []);
  const [showAddCallLogModal, setShowAddCallLogModal] = useState(false);

  const branding = useTenantBranding();
  const companyName = branding.companyName?.trim() || "Company";

  const needsHistory = active === "Calls" && leftNav === "History";
  const profileRequests = useRef(0);
  const reloadProfile = useCallback(async (options?: { silent?: boolean; bust?: boolean }) => {
    const generation = ++profileRequests.current;
    if (!applicantId) return;
    if (!options?.silent) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      const result = await fetchStaffDetailJson<WorkerProfileResponse & { error?: string }>(
        workerProfileApiUrl(applicantId, null, needsHistory ? undefined : "header"),
        options?.bust ? { bust: true } : undefined
      );
      if (generation !== profileRequests.current) return;
      if (!result.ok) {
        throw new Error(result.payload.error || `Failed to load profile (${result.status})`);
      }
      setProfile(result.payload);
    } catch (e) {
      if (generation !== profileRequests.current) return;
      const msg = e instanceof Error ? e.message : String(e);
      console.error("Failed to fetch applicant for activities:", msg, e);
      if (!options?.silent) {
        setLoadError(msg);
        setProfile(null);
      }
    } finally {
      if (!options?.silent && generation === profileRequests.current) setLoading(false);
    }
  }, [applicantId, needsHistory]);

  useEffect(() => {
    const requests = profileRequests;
    void reloadProfile();
    return () => { ++requests.current; };
  }, [reloadProfile]);

  useEffect(() => {
    if (!applicantId) return;
    function handlePipelineRefresh(event: Event) {
      const detail = (event as CustomEvent<CandidatePipelineRefreshDetail>).detail;
      if (detail?.workerId !== applicantId) return;
      void reloadProfile({ silent: true, bust: true });
    }
    window.addEventListener(CANDIDATE_PIPELINE_REFRESH_EVENT, handlePipelineRefresh);
    return () => {
      window.removeEventListener(CANDIDATE_PIPELINE_REFRESH_EVENT, handlePipelineRefresh);
    };
  }, [applicantId, reloadProfile]);

  const applicant = profile?.worker ?? null;

  const candidateName = useMemo(() => {
    const n = `${applicant?.first_name ?? ""} ${applicant?.last_name ?? ""}`.trim();
    return n || "Applicant";
  }, [applicant]);

  const candidateRole = applicant?.job_role || "N/A";
  const statusLabel = applicant?.status_label?.trim() || "New Applicant";

  const callRequests = useRef(0);
  const reloadCallLogs = useCallback(async (bust = false) => {
    const generation = ++callRequests.current;
    if (!applicantId) return;
    setCallLogsLoading(true);
    setCallLogsError(null);
    try {
      const result = await fetchStaffDetailJson<{ callLogs?: WorkerCallLog[]; error?: string }>(
        `/api/admin/worker-call-logs?workerId=${encodeURIComponent(applicantId)}`, bust ? { bust: true } : undefined
      );
      if (generation !== callRequests.current) return;
      const json = result.payload;
      if (!result.ok) throw new Error(json.error || "Failed to load call logs");
      setCallLogs(json.callLogs ?? []);
    } catch (e) {
      if (generation !== callRequests.current) return;
      setCallLogs([]);
      setCallLogsError(e instanceof Error ? e.message : "Failed to load call logs.");
    } finally {
      if (generation === callRequests.current) setCallLogsLoading(false);
    }
  }, [applicantId]);

  useEffect(() => {
    const requests = callRequests;
    if (active !== "Calls" || leftNav !== "Recent Logs") return;
    void reloadCallLogs();
    return () => { ++requests.current; };
  }, [reloadCallLogs, active, leftNav]);

  const activityHistory = useMemo(() => collapseRepeatedProfileViews(profile?.activity_history ?? []), [profile?.activity_history]);
  const historyCount = activityHistory.length;

  const sortedCallLogs = useMemo(
    () =>
      [...callLogs].sort(
        (a, b) => new Date(b.call_at).getTime() - new Date(a.call_at).getTime()
      ),
    [callLogs]
  );

  function relativeTimeLabel(iso: string): string {
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) return "—";
    const diffMs = relativeNow - t;
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  function activityTabClass(isActive: boolean): string {
    return `shrink-0 px-1 py-3 text-sm font-medium leading-5 whitespace-nowrap transition-colors ${
      isActive
        ? "-mb-px border-b-2 border-(--brand-primary) text-(--brand-primary)"
        : "border-b-2 border-transparent text-[#2B3D51] hover:text-(--brand-primary)"
    }`;
  }

  return (
    <div className="flex min-h-screen bg-zinc-50 overflow-hidden">
      {/* Sidebar */}
      <div
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-[#0A1F1C] text-white transform transition-transform lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-full flex-col">
          <div className="px-6 py-8 flex items-center gap-3 border-b border-white/10">
            <div className="w-10 h-10 bg-white rounded-2xl flex items-center justify-center">
              <span className="text-[#0A1F1C] font-bold text-3xl">N</span>
            </div>
            <div>
              <div className="font-semibold text-2xl tracking-tight">Nexus</div>
              <div className="text-xs text-teal-400 -mt-1">MedPro Staffing</div>
            </div>
          </div>

          <nav className="flex-1 px-3 py-8 space-y-1">
            <div className="px-4 text-xs uppercase tracking-widest text-teal-400/70 mb-4">
              PERSONAL SETTINGS
            </div>
            <a
              href="#"
              className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-white/10 rounded-2xl"
            >
              Profile
            </a>
            <a
              href="#"
              className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-white/10 rounded-2xl"
            >
              Account
            </a>

            <div className="px-4 pt-8 text-xs uppercase tracking-widest text-teal-400/70 mb-4">
              TEAM MANAGEMENT
            </div>

            {[
              { label: "Candidates", href: "/admin_recruiter/candidates", icon: Users },
              { label: "New", href: "/admin_recruiter/new", icon: UserPlus },
              { label: "Pending", href: "/admin_recruiter/pending", icon: UserCheck },
              { label: "Approved", href: "/admin_recruiter/approved", icon: UserCheck },
              { label: "Disapproved", href: "/admin_recruiter/disapproved", icon: UserX },
              { label: "Workers", href: "/admin_recruiter/workers", icon: Briefcase },
              { label: "Schedule", href: "/admin_recruiter/schedule", icon: Calendar },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={`${item.href}-${item.label}`}
                  href={item.href}
                  className={`flex items-center gap-3 px-4 py-3 text-sm rounded-2xl transition-all ${
                    isActive ? "bg-white/10 text-white" : "text-white/80 hover:bg-white/10"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {item.label}
                </Link>
              );
            })}

            <div className="px-4 pt-10">
              <a
                href="#"
                className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-white/10 rounded-2xl"
              >
                <Settings className="w-5 h-5" /> Settings
              </a>
            </div>
          </nav>

          <div className="p-6 border-t border-white/10">
            <button className="flex w-full items-center gap-3 px-4 py-3 text-sm text-red-400 hover:bg-white/10 rounded-2xl">
              <LogOut className="w-5 h-5" /> Sign out
            </button>
          </div>
        </div>
      </div>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden lg:pl-72">
        <header className="h-16 border-b bg-white flex items-center px-6 justify-between">
          <div className="flex items-center gap-4">
            <button onClick={() => setSidebarOpen((v) => !v)} className="lg:hidden text-gray-600">
              {sidebarOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
            <div className="font-semibold text-2xl">New Applicant</div>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2 bg-emerald-100 text-emerald-700 px-4 py-1 rounded-full text-sm">
              <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
              Online
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="font-medium text-sm">Sean Smith</div>
                <div className="text-xs text-gray-600">Manager</div>
              </div>
              <img
                src="https://i.pravatar.cc/128?u=sean"
                alt="Sean Smith"
                className="w-9 h-9 rounded-full object-cover"
              />
            </div>
          </div>
        </header>

        <div className="flex-1 w-full min-w-0 overflow-auto admin-recruiter-page-pad">
          <div className="admin-recruiter-content-width">
            {loadError ? (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                {loadError}
              </div>
            ) : null}

            {loading && !chromeActive ? (
              <CandidateDetailLoader label="Loading activities..." />
            ) : (
              <>
            {!chromeActive ? (
              <>
            <DetailedCandidateHeader
              name={candidateName}
              role={candidateRole}
              profilePhotoUrl={applicant?.profile_photo_url}
              workerId={applicantId}
              candidateEmail={applicant?.email ?? null}
            />
            <DetailedTabs applicantId={applicantId} activeTab="Activities" />
              </>
            ) : null}

            {loading ? (
              <CandidateDetailLoader label="Loading activities..." />
            ) : (
              <>
            <nav
              className="mb-3 w-full overflow-x-auto border-b border-[#E5E7EB]"
              aria-label="Activity sections"
            >
              <div className="mx-auto flex w-max min-w-full items-center justify-center gap-x-5 px-2">
                {(["Calls", "Inbox", "Interview"] as const).map((t) => {
                  const isActive = active === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setActive(t)}
                      className={activityTabClass(isActive)}
                      aria-current={isActive ? "page" : undefined}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </nav>

            {active === "Inbox" ? (
              <nav
                className="mb-3 flex w-full items-center justify-center gap-x-5"
                aria-label="Inbox channels"
              >
                <InboxChannelTabButtons
                  active={inboxChannel}
                  onChange={setInboxChannel}
                />
              </nav>
            ) : null}

            <div className="w-full min-w-0 overflow-hidden rounded-md border border-[#D1D5DB] bg-white">
            {active === "Inbox" ? (
              <div className="flex justify-end border-b border-[#E5E7EB] px-5 py-2">
                <button
                  type="button"
                  onClick={() => setCommRefreshKey((key) => key + 1)}
                  disabled={inboxRefreshing}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-(--brand-primary) bg-white px-3 text-xs font-semibold text-(--brand-primary) transition hover:bg-[color-mix(in_srgb,var(--brand-primary)_8%,white)] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${inboxRefreshing ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </div>
            ) : null}

              {active === "Inbox" ? (
                <CandidateCommunicationHistory
                  workerId={applicantId ?? ""}
                  refreshKey={commRefreshKey}
                  embedded
                  hideSubTabs
                  inboxNav={inboxChannel}
                  onInboxNavChange={setInboxChannel}
                  onLoadingChange={setInboxRefreshing}
                  candidateName={candidateName}
                />
              ) : active === "Interview" ? (
                <InterviewsPageClient
                  embedded
                  workerId={applicantId ?? ""}
                  candidateName={candidateName}
                  candidateStatus={statusLabel}
                />
              ) : (
                <div className="grid grid-cols-12">
                  <aside className="hidden border-b border-[#E5E7EB] bg-[#FAFBFC] md:col-span-3 md:block md:border-b-0 md:border-r">
                    <div className="space-y-2 p-4">
                      <button
                        type="button"
                        onClick={() => setLeftNav("Recent Logs")}
                        className={`flex w-full items-center justify-between rounded-md border px-3 py-2.5 text-left text-xs transition ${
                          leftNav === "Recent Logs"
                            ? "border-(--brand-primary) bg-[color-mix(in_srgb,var(--brand-primary)_8%,white)] text-(--brand-primary)"
                            : "border-transparent text-[#6B7280] hover:bg-white"
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 font-medium">
                          <BrandedPhoneIcon className="h-3.5 w-3.5" />
                          Recent Logs
                        </span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#6B7280] ring-1 ring-[#E5E7EB]">
                          {sortedCallLogs.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeftNav("History")}
                        className={`flex w-full items-center justify-between rounded-md border px-3 py-2.5 text-left text-xs transition ${
                          leftNav === "History"
                            ? "border-(--brand-primary) bg-[color-mix(in_srgb,var(--brand-primary)_8%,white)] text-(--brand-primary)"
                            : "border-transparent text-[#6B7280] hover:bg-white"
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 font-medium">
                          <BrandedHistoryIcon className="h-3.5 w-3.5" />
                          History
                        </span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#6B7280] ring-1 ring-[#E5E7EB]">
                          {historyCount}
                        </span>
                      </button>
                    </div>
                  </aside>

                  <main className="col-span-12 min-w-0 md:col-span-9">
                    <div className="border-b border-[#E5E7EB] bg-[#FAFBFC] p-3 md:hidden">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setLeftNav("Recent Logs")}
                          className={`flex min-h-11 items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition ${
                            leftNav === "Recent Logs"
                              ? "border-(--brand-primary) bg-[color-mix(in_srgb,var(--brand-primary)_8%,white)] text-(--brand-primary)"
                              : "border-[#E5E7EB] bg-white text-[#374151]"
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 font-medium">
                            <BrandedPhoneIcon className="h-3.5 w-3.5" />
                            Recent
                          </span>
                          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#6B7280] ring-1 ring-[#E5E7EB]">
                            {sortedCallLogs.length}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setLeftNav("History")}
                          className={`flex min-h-11 items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition ${
                            leftNav === "History"
                              ? "border-(--brand-primary) bg-[color-mix(in_srgb,var(--brand-primary)_8%,white)] text-(--brand-primary)"
                              : "border-[#E5E7EB] bg-white text-[#374151]"
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 font-medium">
                            <BrandedHistoryIcon className="h-3.5 w-3.5" />
                            History
                          </span>
                          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#6B7280] ring-1 ring-[#E5E7EB]">
                            {historyCount}
                          </span>
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2 border-b border-[#E5E7EB] px-4 py-3 md:px-5">
                      <button
                        type="button"
                        onClick={() => setShowAddCallLogModal(true)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-(--brand-primary) bg-white px-4 text-xs font-semibold text-(--brand-primary) transition hover:bg-[color-mix(in_srgb,var(--brand-primary)_8%,white)]"
                      >
                        + Add a call log
                      </button>
                      <button
                        type="button"
                        disabled
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] px-4 text-xs font-semibold text-[#9CA3AF]"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        Call
                      </button>
                    </div>

                    <div className="px-4 py-4 md:px-5">
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div className="inline-flex items-center gap-2 text-[20px] font-semibold leading-7 text-[#1F2937]">
                          <BrandedPhoneIcon className="h-5 w-5" />
                          {leftNav === "Recent Logs" ? "Call History" : "Activity History"}
                        </div>
                        <div className="text-xs text-[#6B7280]">
                          Actions taken{" "}
                          <span className="font-semibold text-[#111827]">
                            {leftNav === "Recent Logs" ? sortedCallLogs.length : historyCount}
                          </span>
                        </div>
                      </div>

                      {leftNav === "History" ? (
                        activityHistory.length === 0 ? (
                          <div className="rounded-md border border-dashed border-[#D1D5DB] py-10 text-center text-sm text-[#6B7280]">
                            No history entries yet.
                          </div>
                        ) : (
                          <div className="space-y-0">
                            {activityHistory.map((entry, idx) => {
                              const noteSnippet = activityNoteSnippet(entry.details);
                              return (
                              <div
                                key={entry.id ?? `history-${idx}`}
                                className={`flex items-start gap-3 py-3 ${
                                  idx < activityHistory.length - 1 ? "border-b border-[#F1F5F9]" : ""
                                }`}
                              >
                                <BrandedHistoryIcon className="mt-0.5 h-5 w-5 shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-(--brand-primary)">
                                    {humanizeActivityAction(entry.action)}
                                  </p>
                                  {entry.actor_name ? <p className="text-xs text-[#475569]">By {entry.actor_name}</p> : null}
                                  {formatActivityDetailSummary(entry.action, entry.details) ? (
                                    <p className="text-xs text-[#475569]">{formatActivityDetailSummary(entry.action, entry.details)}</p>
                                  ) : null}
                                  {noteSnippet ? (
                                    <p className="mt-0.5 text-xs text-[#334155]">{noteSnippet}</p>
                                  ) : null}
                                  <p className="text-xs text-[#6B7280]">
                                    {entry.created_at
                                      ? new Date(entry.created_at).toLocaleString("en-US", { timeZone: "America/New_York" })
                                      : "—"}
                                  </p>
                                </div>
                              </div>
                              );
                            })}
                          </div>
                        )
                      ) : callLogsLoading ? (
                        <div className="py-10 text-sm text-[#6B7280]">Loading call logs...</div>
                      ) : callLogsError ? (
                        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                          {callLogsError}
                          <button type="button" className="ml-3 font-semibold underline" onClick={() => void reloadCallLogs(true)}>Retry call logs</button>
                        </div>
                      ) : sortedCallLogs.length === 0 ? (
                        <div className="rounded-md border border-dashed border-[#D1D5DB] py-10 text-center text-sm text-[#6B7280]">
                          No call logs for <span className="font-medium text-[#374151]">{candidateName}</span> yet.
                        </div>
                      ) : (
                        <div className="space-y-0">
                          {sortedCallLogs.map((row, idx) => {
                            const outcome = callLogOutcomeLabel(row.outcome);
                            const badge =
                              outcome === "Answered"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800";
                            const attemptNumber = sortedCallLogs.length - idx;
                            return (
                              <div
                                key={row.id}
                                className={`grid grid-cols-12 items-center gap-3 py-4 ${
                                  idx < sortedCallLogs.length - 1 ? "border-b border-[#F1F5F9]" : ""
                                }`}
                              >
                                <div className="col-span-12 flex items-start gap-3 lg:col-span-5">
                                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--brand-primary)_10%,white)]">
                                    <BrandedPhoneIcon className="h-4 w-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="truncate text-xs text-[#374151]">
                                      {companyName} Called{" "}
                                      <span className="font-semibold text-(--brand-primary)">{candidateName}</span>
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-[#6B7280]">
                                      {relativeTimeLabel(row.call_at)} •{" "}
                                      {new Date(row.call_at).toLocaleDateString("en-US", { timeZone: "America/New_York", 
                                        month: "2-digit",
                                        day: "2-digit",
                                        year: "numeric",
                                      })}{" "}
                                      •{" "}
                                      {new Date(row.call_at).toLocaleTimeString("en-US", { timeZone: "America/New_York", 
                                        hour: "numeric",
                                        minute: "2-digit",
                                      })}
                                    </div>
                                    {row.notes ? (
                                      <div className="mt-1 text-[11px] text-[#6B7280]">{row.notes}</div>
                                    ) : null}
                                  </div>
                                </div>

                                <div className="col-span-6 text-[11px] text-[#6B7280] md:col-span-4 lg:col-span-2">
                                  Duration: {formatCallDuration(row.duration_seconds)}
                                </div>

                                <div className="col-span-6 md:col-span-4 lg:col-span-2">
                                  <span className={`rounded-full px-3 py-1 text-[11px] font-medium ${badge}`}>
                                    {outcome}
                                  </span>
                                </div>

                                <div className="col-span-12 text-right text-[11px] text-[#6B7280] md:col-span-4 lg:col-span-3">
                                  {ordinalCallAttempt(attemptNumber)}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </main>
                </div>
              )}
            </div>
            {applicantId ? (
              <AddCallLogModal
                open={showAddCallLogModal}
                workerId={applicantId}
                onClose={() => setShowAddCallLogModal(false)}
                onAdded={async () => {
                  await reloadCallLogs(true);
                  dispatchCandidatePipelineRefresh(applicantId);
                }}
              />
            ) : null}
              </>
            )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}


export default withScreenCache("candidates", NewApplicantActivitiesPage, null);
