"use client";

import { useEffect, useMemo, useState } from "react";
import { useApplicantPortal } from "./ApplicantPortalProvider";
import { applicantPortalApiPath } from "@/lib/applicant-portal/client-tenant";
import type { CandidateHiringJourney } from "@/lib/applicant-portal/hiring-journey";
import { setScopedApplicantId } from "@/lib/tenant/scoped-storage";
import { Check, Play, Square } from "lucide-react";
import {
  ListPaginationControls,
  ListPaginationShowLabel,
} from "@/app/admin_recruiter/components/ListPaginationControls";
import {
  WORKER_PORTAL_PAGE_PAD_CLASS,
  WORKER_SCHEDULE_CARD_CLASS,
  WORKER_SCHEDULE_SUBTITLE_CLASS,
  WORKER_SCHEDULE_SUBTITLE_STYLE,
  WORKER_SCHEDULE_TITLE_CLASS,
  WORKER_SCHEDULE_TITLE_STYLE,
} from "./worker-schedule-typography";

type TaskStatus = "pending" | "in_progress" | "completed";

type WorkerTask = {
  id: string;
  code: string;
  title: string;
  dueLabel: string;
  assignedBy: {
    name: string;
    department: string;
    initials: string;
    avatarTone: string;
  };
  status: TaskStatus;
  href?: string | null;
};

const STATUS_FILTERS = [
  { id: "all", label: "All Tasks" },
  { id: "pending", label: "Pending" },
  { id: "in_progress", label: "In Progress" },
  { id: "completed", label: "Completed" },
] as const;

type StatusFilterId = (typeof STATUS_FILTERS)[number]["id"];

const STATUS_BADGE: Record<TaskStatus, { label: string; className: string }> = {
  in_progress: {
    label: "In Progress",
    className: "bg-[#DBEAFE] text-[#1D4ED8]",
  },
  pending: {
    label: "Pending",
    className: "bg-[#FFEDD5] text-[#C2410C]",
  },
  completed: {
    label: "Completed",
    className: "bg-[#DCFCE7] text-[#15803D]",
  },
};

const PAGE_SIZE_OPTIONS = [4, 10, 25];

export function WorkerTaskboardClient() {
  const { sessionReady, authHeaders } = useApplicantPortal();
  const [tasks, setTasks] = useState<WorkerTask[]>([]);
  const [journey, setJourney] = useState<CandidateHiringJourney | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!sessionReady) return;
    let current = true;
    async function load() {
      try {
        const headers = await authHeaders();
        if (!headers) throw new Error("Please sign in again.");
        const response = await fetch(applicantPortalApiPath("/api/applicant-portal/taskboard"), { headers, cache: "no-store" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not load assigned tasks.");
        if (!current) return;
        const assigned = payload.journey as CandidateHiringJourney | null;
        setJourney(assigned);
        setTasks((assigned?.steps ?? []).map((step, index) => ({
          id: step.id, code: `T${String(index + 1).padStart(2, "0")}`, title: step.title, dueLabel: "—",
          assignedBy: { name: "Hiring team", department: assigned?.workflowName || "", initials: "HT", avatarTone: "bg-[#DBEAFE] text-[#1D4ED8]" },
          status: step.complete ? "completed" : step.status === "in_progress" ? "in_progress" : "pending", href: step.href,
        })));
      } catch (error) { if (current) setError(error instanceof Error ? error.message : "Could not load assigned tasks."); }
      finally { if (current) setLoading(false); }
    }
    void load();
    return () => { current = false; };
  }, [sessionReady, authHeaders]);
  const [filter, setFilter] = useState<StatusFilterId>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(4);

  const counts = useMemo(() => {
    const pending = tasks.filter((t) => t.status === "pending").length;
    const inProgress = tasks.filter((t) => t.status === "in_progress").length;
    const completed = tasks.filter((t) => t.status === "completed").length;
    return {
      all: tasks.length,
      pending,
      in_progress: inProgress,
      completed,
    };
  }, [tasks]);

  const filtered = useMemo(() => {
    if (filter === "all") return tasks;
    return tasks.filter((task) => task.status === filter);
  }, [filter, tasks]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = filtered.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const pageEnd = Math.min(safePage * pageSize, filtered.length);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className={`${WORKER_PORTAL_PAGE_PAD_CLASS} pb-8`}>
      <div className={`${WORKER_SCHEDULE_CARD_CLASS} p-3 sm:p-6`}>
        <div className="mb-5">
          <h1 className={WORKER_SCHEDULE_TITLE_CLASS} style={WORKER_SCHEDULE_TITLE_STYLE}>
            Taskboard
          </h1>
          <p className={WORKER_SCHEDULE_SUBTITLE_CLASS} style={WORKER_SCHEDULE_SUBTITLE_STYLE}>
            Your assigned tasks and required actions.
          </p>
        </div>

        {loading ? <p role="status" className="mb-4 text-sm">Loading assigned tasks…</p> : null}
        {error ? <p role="alert" className="mb-4 text-sm text-red-700">{error}</p> : null}
        {journey?.workflowProgress ? <p className="mb-4 text-sm">Onboarding Workflow Progress: {journey.workflowProgress.percent}% complete ({journey.workflowProgress.complete} of {journey.workflowProgress.total} steps). The tasks below are assigned to you.</p> : null}

        {!loading && !error && (
          <>
            <div className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {STATUS_FILTERS.map((item) => {
                const active = filter === item.id;
                const count = counts[item.id];
                return (
                  <button
                    key={item.id}
                    aria-pressed={active}
                    type="button"
                    onClick={() => {
                      setFilter(item.id);
                      setPage(1);
                    }}
                    className={`inline-flex min-h-11 flex-wrap items-center justify-center gap-x-1 rounded-xl px-1 py-1 text-xs sm:min-h-9 sm:rounded-full sm:px-4 sm:text-sm font-semibold transition ${
                      active
                        ? "bg-[#012352] text-white"
                        : "border border-[#E5E7EB] bg-[#F3F4F6] text-[#374151] hover:bg-[#E5E7EB]"
                    }`}
                  >
                    <span>{item.label}</span> <span>({count})</span>
                  </button>
                );
              })}
            </div>

            <div className="overflow-hidden rounded-[12px] border border-[#E5E7EB]">
              <div className="overflow-x-auto">
                <table className="worker-tasks min-w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-[12px] font-semibold uppercase tracking-wide text-[#6B7280]">
                      <th className="whitespace-nowrap px-4 py-3">#</th>
                      <th className="min-w-[220px] px-4 py-3">Tasks</th>
                      <th className="whitespace-nowrap px-4 py-3">Due</th>
                      <th className="min-w-[200px] px-4 py-3">Assigned by</th>
                      <th className="whitespace-nowrap px-4 py-3">Status</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-sm text-[#6B7280]">
                          No tasks in this filter.
                        </td>
                      </tr>
                    ) : (
                      pageRows.map((task) => {
                        const badge = STATUS_BADGE[task.status];
                        const isCompleted = task.status === "completed";
                        const isInProgress = task.status === "in_progress";
                        return (
                          <tr key={task.id} className="border-b border-[#E5E7EB] last:border-b-0">
                            <td className="whitespace-nowrap px-4 py-4 text-sm font-medium text-[#0F172A]">
                              {task.code}
                            </td>
                            <td className="px-4 py-4 text-sm font-medium text-[#0F172A]">{task.title}</td>
                            <td className="whitespace-nowrap px-4 py-4 text-sm text-[#374151]">
                              <span className="worker-task-caption hidden">Due </span>{task.dueLabel}
                            </td>
                            <td className="px-4 py-4">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span
                                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${task.assignedBy.avatarTone}`}
                                  aria-hidden
                                >
                                  {task.assignedBy.initials}
                                </span>
                                <p className="min-w-0 truncate text-sm text-[#0F172A]">
                                  <span className="worker-task-caption hidden">Assigned by </span><span className="font-medium">{task.assignedBy.name}</span>
                                  <span className="text-[#6B7280]"> • {task.assignedBy.department}</span>
                                </p>
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4">
                              <span
                                className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-right">
                              <button
                                type="button"
                                disabled={isCompleted || !task.href}
                                onClick={() => {
                                  if (!task.href) return;
                                  if (journey?.applicantId) setScopedApplicantId(journey.applicantId);
                                  window.location.assign(task.href);
                                }}
                                className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                                  isCompleted
                                    ? "cursor-not-allowed bg-[#E5E7EB] text-[#9CA3AF]"
                                    : "bg-[#012352] text-white hover:brightness-110"
                                }`}
                              >
                                {isCompleted ? (
                                  <Check className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden />
                                ) : isInProgress ? (
                                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden />
                                ) : (
                                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
                                )}
                                {isCompleted ? "Completed" : !task.href ? "Awaiting review" : isInProgress ? "Continue task" : "Start Task"}
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {filtered.length > 0 && (
                <div className="flex flex-wrap gap-3 border-t border-[#E5E7EB] bg-white px-2 py-3 items-center justify-center sm:justify-between sm:px-4">
                  <p className="text-sm text-[#64748B]">
                    Showing{" "}
                    <span className="font-semibold text-[#0F172A]">
                      {`${pageStart}-${pageEnd}`}
                    </span>{" "}
                    of <span className="font-semibold text-[#0F172A]">{filtered.length}</span> results
                  </p>
                  <div className="flex min-w-0 flex-wrap items-center justify-center gap-3">
                    <div className="flex items-center gap-2 text-sm text-[#64748B]">
                      <ListPaginationShowLabel
                        pageSize={pageSize}
                        options={PAGE_SIZE_OPTIONS}
                        onPageSizeChange={(size) => {
                          setPageSize(size);
                          setPage(1);
                        }}
                      />
                    </div>
                    <ListPaginationControls
                      className="max-w-full overflow-x-auto"
                      currentPage={safePage}
                      totalPages={totalPages}
                      onPageChange={setPage}
                      activeStyle={{ backgroundColor: "#012352", borderColor: "#012352" }}
                    />
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
