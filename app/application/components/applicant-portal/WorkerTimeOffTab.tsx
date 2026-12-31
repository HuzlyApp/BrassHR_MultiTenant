"use client";

import { CalendarOff, Plus } from "lucide-react";

export type WorkerTimeOffRequestRow = {
  id: string;
  off_type: string | null;
  start_date: string;
  end_date: string;
  all_day?: boolean | null;
  start_time?: string | null;
  end_time?: string | null;
  reason?: string | null;
  notes?: string | null;
  status: "pending" | "approved" | "rejected";
  review_notes?: string | null;
  created_at?: string;
};

export type WorkerApprovedTimeOffRow = {
  id: string;
  off_type: string;
  start_date: string;
  end_date: string;
  all_day?: boolean | null;
  start_time?: string | null;
  end_time?: string | null;
  notes?: string | null;
  days?: number | null;
  source_request_id?: string | null;
};

function fmtDateRange(startDate: string, endDate: string): string {
  const fmt = (d: string) => {
    const [y, m, day] = d.slice(0, 10).split("-").map(Number);
    if (!y || !m || !day) return d;
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, day, 12)));
  };
  const s = fmt(startDate);
  const e = fmt(endDate);
  return s === e ? s : `${s} – ${e}`;
}

export function WorkerTimeOffTab({
  requests,
  approvedTimeOff,
  loading,
  onOpenRequestModal,
}: {
  requests: WorkerTimeOffRequestRow[];
  approvedTimeOff: WorkerApprovedTimeOffRow[];
  loading: boolean;
  onOpenRequestModal: () => void;
}) {
  const pendingOrRejected = requests.filter((r) => r.status !== "approved");
  const requestIdsApproved = new Set(approvedTimeOff.map((a) => a.source_request_id).filter(Boolean));
  const mergedApproved = [
    ...approvedTimeOff.map((row) => ({
      id: `to-${row.id}`,
      offType: row.off_type,
      startDate: row.start_date,
      endDate: row.end_date,
      allDay: row.all_day ?? true,
      startTime: row.start_time ?? null,
      endTime: row.end_time ?? null,
      notes: row.notes ?? null,
      status: "approved" as const,
      reviewNotes: null as string | null,
    })),
    ...requests
      .filter((r) => r.status === "approved" && !requestIdsApproved.has(r.id))
      .map((row) => ({
        id: `req-${row.id}`,
        offType: row.off_type ?? "Time off",
        startDate: row.start_date,
        endDate: row.end_date,
        allDay: row.all_day ?? true,
        startTime: row.start_time ?? null,
        endTime: row.end_time ?? null,
        notes: row.notes || row.reason || null,
        status: "approved" as const,
        reviewNotes: row.review_notes ?? null,
      })),
  ].sort((a, b) => b.startDate.localeCompare(a.startDate));

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E5E7EB] bg-white p-4">
        <div>
          <h2 className="text-[15px] font-bold text-[#012352]">Time off &amp; leave requests</h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Request full or partial days off. Approved requests block new shifts and release conflicting ones.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenRequestModal}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--brand-secondary)] px-4 text-xs font-semibold text-white hover:brightness-110"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Request time off
        </button>
      </div>

      {loading ? (
        <div className="rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-10 text-center text-sm text-[#64748B]">
          Loading time-off history…
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-4">
            <h3 className="text-sm font-bold text-[#012352]">
              Pending &amp; declined requests ({pendingOrRejected.length})
            </h3>
            <div className="mt-3 space-y-2">
              {pendingOrRejected.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#E2E8F0] p-4 text-center text-xs text-[#64748B]">
                  No pending or declined requests.
                </p>
              ) : (
                pendingOrRejected.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#E2E8F0] p-3"
                  >
                    <div className="min-w-0 flex-1 basis-40 break-words">
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="text-xs text-[#0F172A]">{req.off_type || "Time off"}</b>
                        <span className="text-xs text-[#475569]">
                          {fmtDateRange(req.start_date, req.end_date)}
                        </span>
                        {req.all_day === false && req.start_time && req.end_time ? (
                          <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-[#475569]">
                            {req.start_time.slice(0, 5)}–{req.end_time.slice(0, 5)}
                          </span>
                        ) : null}
                      </div>
                      {req.notes || req.reason ? (
                        <p className="mt-1 text-xs text-[#64748B]">{req.notes || req.reason}</p>
                      ) : null}
                      {req.review_notes ? (
                        <p className="mt-1 text-[11px] font-medium text-[#B91C1C]">
                          Reviewer note: {req.review_notes}
                        </p>
                      ) : null}
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                        req.status === "rejected"
                          ? "bg-[#FEF2F2] text-[#B91C1C]"
                          : "bg-[#FEF3C7] text-[#92400E]"
                      }`}
                    >
                      {req.status === "rejected" ? "Declined" : "Pending"}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#012352]">
              <CalendarOff className="h-4 w-4 text-[#047857]" aria-hidden />
              Approved time off ({mergedApproved.length})
            </h3>
            <div className="mt-3 space-y-2">
              {mergedApproved.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#E2E8F0] p-4 text-center text-xs text-[#64748B]">
                  No approved time off recorded yet.
                </p>
              ) : (
                mergedApproved.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#D1FAE5] bg-[#ECFDF5]/40 p-3"
                  >
                    <div className="min-w-0 flex-1 basis-40 break-words">
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="text-xs text-[#0F172A]">{item.offType}</b>
                        <span className="text-xs text-[#334155]">
                          {fmtDateRange(item.startDate, item.endDate)}
                        </span>
                        <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#047857]">
                          {item.allDay === false && item.startTime && item.endTime
                            ? `${item.startTime.slice(0, 5)}–${item.endTime.slice(0, 5)}`
                            : "All day"}
                        </span>
                      </div>
                      {item.notes ? <p className="mt-1 text-xs text-[#475569]">{item.notes}</p> : null}
                    </div>
                    <span className="shrink-0 rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857]">
                      Approved
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
