"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Lock } from "lucide-react";
import {
  CANDIDATES_PAGE_TITLE_CLASS,
  CANDIDATES_PAGE_TITLE_STYLE,
} from "@/app/admin_recruiter/candidates/candidates-typography";
import {
  CANDIDATE_STATUS_LABEL,
  CLIENT_REQUEST_STATUS,
  CLIENT_REQUEST_TABS,
  MOCK_CLIENT_REQUESTS,
  MOCK_CLIENT_REQUEST_CANDIDATES,
  OPEN_CANDIDATE_STATUSES,
  WORKABLE_REQUEST_STATUSES,
  candidatesForRequest,
  formatDateRange,
  formatLongDate,
  groupRequestsByClientLocation,
  openCandidateCount,
  requestMatchesTab,
  statusSummary,
  weeksBetween,
  type ClientRequestCandidate,
  type ClientRequestRecord,
  type ClientRequestTab,
  type ClientRequestView,
  type StatusTone,
} from "@/lib/client-requests/mock-data";

const VIEW_STORAGE_KEY = "brass.creq.view";

const TONE_CLASS: Record<StatusTone, string> = {
  gold: "bg-[#FDF6E7] text-[#7A5719]",
  amber: "bg-[#FFF7ED] text-[#C2410C]",
  red: "bg-[#FEF2F2] text-[#B91C1C]",
  blue: "bg-[#EFF6FF] text-[#155DFC]",
  green: "bg-[#ECFDF5] text-[#047857]",
  muted: "bg-[#F1F5F9] text-[#475569]",
};

function StatusBadge({ label, tone }: { label: string; tone: StatusTone }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE_CLASS[tone]}`}>
      {label}
    </span>
  );
}

function RequestStatus({ request }: { request: ClientRequestRecord }) {
  const status = CLIENT_REQUEST_STATUS[request.status];
  return <StatusBadge label={status.label} tone={status.tone} />;
}

function CandidateBadge({ count }: { count: number }) {
  if (!count) return <span className="text-sm text-[#94A3B8]">–</span>;
  return <StatusBadge label={`${count} with client`} tone="gold" />;
}

function CountPill({ value }: { value: number }) {
  return (
    <span className="ml-auto inline-flex h-6 min-w-6 items-center justify-center rounded-full border border-[#E2E8F0] bg-white px-2 text-xs font-semibold tabular-nums text-[#334155]">
      {value}
    </span>
  );
}

export default function ClientRequestsPageClient() {
  const [tab, setTab] = useState<ClientRequestTab>("all");
  const [view, setView] = useState<ClientRequestView>("grouped");
  const [openId, setOpenId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [requests] = useState(MOCK_CLIENT_REQUESTS);
  const [candidates, setCandidates] = useState(MOCK_CLIENT_REQUEST_CANDIDATES);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(VIEW_STORAGE_KEY);
      if (stored === "grouped" || stored === "flat") setView(stored);
    } catch {
      /* ignore unavailable storage */
    }
  }, []);

  const visibleRequests = useMemo(
    () => requests.filter((request) => request.status !== "draft"),
    [requests]
  );
  const tabCounts = useMemo(
    () =>
      Object.fromEntries(
        CLIENT_REQUEST_TABS.map((item) => [
          item.key,
          visibleRequests.filter((request) => requestMatchesTab(request, item.key)).length,
        ])
      ) as Record<ClientRequestTab, number>,
    [visibleRequests]
  );
  const tabRows = useMemo(
    () => visibleRequests.filter((request) => requestMatchesTab(request, tab)),
    [tab, visibleRequests]
  );
  const flatRows = useMemo(
    () => [...tabRows].sort((a, b) => a.id.localeCompare(b.id)),
    [tabRows]
  );
  const groupedRows = useMemo(() => groupRequestsByClientLocation(tabRows), [tabRows]);
  const openRequest = openId ? requests.find((request) => request.id === openId) ?? null : null;

  const changeView = (next: ClientRequestView) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      /* ignore unavailable storage */
    }
  };

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (openRequest) {
    return (
      <ClientRequestDetail
        request={openRequest}
        candidates={candidatesForRequest(candidates, openRequest.id)}
        onBack={() => setOpenId(null)}
        onSubmitCandidate={(candidate) => setCandidates((current) => [...current, candidate])}
      />
    );
  }

  return (
    <div className="min-w-0 overflow-x-hidden px-4 pb-10 pt-5 sm:px-6 sm:pt-6 lg:px-8">
      <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#64748B]">Clients ›</p>
          <h1 className={`mt-1 ${CANDIDATES_PAGE_TITLE_CLASS}`} style={CANDIDATES_PAGE_TITLE_STYLE}>
            Client requests
          </h1>
        </div>
        <div className="inline-flex self-start rounded-lg border border-[#E2E8F0] bg-white p-0.5" role="group" aria-label="View">
          {([
            ["grouped", "Grouped"],
            ["flat", "Flat"],
          ] as const).map(([option, label]) => {
            const active = view === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => changeView(option)}
                className={`h-8 rounded-md px-3 text-xs font-semibold transition ${
                  active ? "bg-[#F1F5F9] text-[#0F172A]" : "text-[#64748B] hover:text-[#0F172A]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-x-5 gap-y-1 border-b border-[#E2E8F0]" role="tablist" aria-label="Request status">
        {CLIENT_REQUEST_TABS.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.key)}
              className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-0.5 pb-2.5 text-sm transition ${
                active
                  ? "border-[color:var(--brand-primary)] font-semibold text-[#0F172A]"
                  : "border-transparent font-medium text-[#64748B] hover:text-[#0F172A]"
              }`}
            >
              {item.label}
              <span className={`tabular-nums ${active ? "text-[color:var(--brand-primary)]" : "text-[#94A3B8]"}`}>
                {tabCounts[item.key]}
              </span>
            </button>
          );
        })}
      </div>

      {tab === "wait" ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm text-[#334155]">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#64748B]" />
          <span>Requests are not visible for sourcing until the client approves them. Nothing here can be worked yet.</span>
        </div>
      ) : null}

      {view === "flat" ? (
        <FlatRequestTable
          rows={flatRows}
          candidates={candidates}
          onOpen={setOpenId}
        />
      ) : groupedRows.length === 0 ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-6 py-12 text-center text-sm text-[#64748B]">
          Nothing here.
        </div>
      ) : (
        <div className="space-y-4">
          {groupedRows.map((clientGroup) => {
            const clientKey = `c:${clientGroup.clientId}`;
            const clientCollapsed = Boolean(collapsed[clientKey]);
            return (
              <section key={clientGroup.clientId} className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xs">
                <button
                  type="button"
                  aria-expanded={!clientCollapsed}
                  onClick={() => toggleGroup(clientKey)}
                  className="flex w-full items-center gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5 text-left transition hover:bg-[#F1F5F9]"
                >
                  <ChevronDown className={`h-4 w-4 shrink-0 text-[#64748B] transition ${clientCollapsed ? "-rotate-90" : ""}`} />
                  <span className="text-sm font-semibold text-[#0F172A]">{clientGroup.clientName}</span>
                  <span className="min-w-0 truncate text-xs text-[#64748B]">
                    {clientGroup.locations.length} {clientGroup.locations.length === 1 ? "Location" : "Locations"}
                    {statusSummary(clientGroup.requests) ? ` · ${statusSummary(clientGroup.requests)}` : ""}
                  </span>
                  <CountPill value={clientGroup.requests.length} />
                </button>
                {clientCollapsed
                  ? null
                  : clientGroup.locations.map((locationGroup) => {
                      const locationKey = `l:${clientGroup.clientId}:${locationGroup.locationId}`;
                      const locationCollapsed = Boolean(collapsed[locationKey]);
                      return (
                        <div key={locationGroup.locationId} className="border-b border-[#E2E8F0] last:border-b-0">
                          <button
                            type="button"
                            aria-expanded={!locationCollapsed}
                            onClick={() => toggleGroup(locationKey)}
                            className="flex w-full items-center gap-2.5 bg-white px-5 py-3 pl-8 text-left transition hover:bg-[#F8FAFC]"
                          >
                            <ChevronDown className={`h-4 w-4 shrink-0 text-[#64748B] transition ${locationCollapsed ? "-rotate-90" : ""}`} />
                            <span className="text-sm font-semibold text-[#1E293B]">{locationGroup.locationName}</span>
                            <span className="min-w-0 truncate text-xs text-[#64748B]">
                              {statusSummary(locationGroup.requests)}
                            </span>
                            <CountPill value={locationGroup.requests.length} />
                          </button>
                          {locationCollapsed ? null : (
                            <GroupedRequestTable
                              rows={locationGroup.requests}
                              candidates={candidates}
                              onOpen={setOpenId}
                            />
                          )}
                        </div>
                      );
                    })}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FlatRequestTable({
  rows,
  candidates,
  onOpen,
}: {
  rows: ClientRequestRecord[];
  candidates: ClientRequestCandidate[];
  onOpen: (id: string) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white shadow-xs">
      <table className="min-w-[980px] w-full border-collapse">
        <thead>
          <tr className="border-b border-[#E2E8F0] bg-[#FAFCFE] text-left text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B]">
            <th className="px-5 py-3">Request</th>
            <th className="px-4 py-3">Client</th>
            <th className="px-4 py-3">Position</th>
            <th className="px-4 py-3">Location · Department</th>
            <th className="px-4 py-3">Dates</th>
            <th className="px-4 py-3">Filled</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-5 py-3">Candidates</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F1F5F9]">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={8} className="px-5 py-10 text-center text-sm text-[#64748B]">
                Nothing to show yet.
              </td>
            </tr>
          ) : (
            rows.map((request) => (
              <tr
                key={request.id}
                className="cursor-pointer transition hover:bg-[#F8FAFC]"
                onClick={() => onOpen(request.id)}
              >
                <td className="px-5 py-3.5 align-top">
                  <RequestIdentity request={request} />
                </td>
                <td className="px-4 py-3.5 align-top text-sm text-[#0F172A]">{request.clientName}</td>
                <td className="px-4 py-3.5 align-top text-sm text-[#0F172A]">
                  {request.headcount} × {request.classification}
                </td>
                <td className="px-4 py-3.5 align-top">
                  <div className="text-sm text-[#0F172A]">{request.locationName}</div>
                  <div className="text-xs text-[#64748B]">{request.department}</div>
                </td>
                <td className="px-4 py-3.5 align-top text-sm text-[#0F172A]">{formatDateRange(request.start, request.end)}</td>
                <td className="px-4 py-3.5 align-top text-sm text-[#0F172A]">
                  {request.filled} of {request.headcount}
                </td>
                <td className="px-4 py-3.5 align-top">
                  <RequestStatus request={request} />
                </td>
                <td className="px-5 py-3.5 align-top">
                  <CandidateBadge count={openCandidateCount(candidates, request.id)} />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function GroupedRequestTable({
  rows,
  candidates,
  onOpen,
}: {
  rows: ClientRequestRecord[];
  candidates: ClientRequestCandidate[];
  onOpen: (id: string) => void;
}) {
  return (
    <div className="overflow-x-auto border-t border-[#F1F5F9]">
      <table className="min-w-[860px] w-full border-collapse">
        <thead>
          <tr className="border-b border-[#E2E8F0] bg-[#FAFCFE] text-left text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B]">
            <th className="py-2.5 pl-8 pr-4">Request</th>
            <th className="px-4 py-2.5">Position</th>
            <th className="px-4 py-2.5">Department</th>
            <th className="px-4 py-2.5">Dates</th>
            <th className="px-4 py-2.5">Filled</th>
            <th className="px-4 py-2.5">Status</th>
            <th className="px-5 py-2.5">Candidates</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F1F5F9]">
          {rows.map((request) => (
            <tr key={request.id} className="cursor-pointer transition hover:bg-[#F8FAFC]" onClick={() => onOpen(request.id)}>
              <td className="py-3.5 pl-8 pr-4 align-top">
                <RequestIdentity request={request} />
              </td>
              <td className="px-4 py-3.5 align-top text-sm text-[#0F172A]">
                {request.headcount} × {request.classification}
              </td>
              <td className="px-4 py-3.5 align-top text-sm text-[#0F172A]">{request.department}</td>
              <td className="px-4 py-3.5 align-top text-sm text-[#0F172A]">{formatDateRange(request.start, request.end)}</td>
              <td className="px-4 py-3.5 align-top text-sm text-[#0F172A]">
                {request.filled} of {request.headcount}
              </td>
              <td className="px-4 py-3.5 align-top">
                <RequestStatus request={request} />
              </td>
              <td className="px-5 py-3.5 align-top">
                <CandidateBadge count={openCandidateCount(candidates, request.id)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RequestIdentity({ request }: { request: ClientRequestRecord }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-sm font-semibold text-[#0F172A]">{request.id}</span>
        {request.urgent ? <StatusBadge label="Urgent" tone="red" /> : null}
      </div>
      <div className="mt-0.5 text-xs text-[#64748B]">
        {request.submittedOn} · {request.submittedBy}
      </div>
    </div>
  );
}

function ClientRequestDetail({
  request,
  candidates,
  onBack,
  onSubmitCandidate,
}: {
  request: ClientRequestRecord;
  candidates: ClientRequestCandidate[];
  onBack: () => void;
  onSubmitCandidate: (candidate: ClientRequestCandidate) => void;
}) {
  const workable = WORKABLE_REQUEST_STATUSES.includes(request.status);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [experience, setExperience] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const submitCandidate = () => {
    if (name.trim().length < 3) {
      setFormError("Enter the candidate’s name");
      return;
    }
    if (experience.trim().length < 5) {
      setFormError("Add a short experience summary");
      return;
    }
    onSubmitCandidate({
      id: `K-${40 + candidates.length}`,
      requestId: request.id,
      name: name.trim(),
      classification: request.classification,
      experience: experience.trim(),
      qualifications: ["Credentials to follow"],
      submittedOn: "Dec 10",
      status: "submitted",
      screening: { bg: "In progress", drug: "In progress", cred: "In progress" },
      feedback: [],
    });
    setName("");
    setExperience("");
    setFormError(null);
    setFormOpen(false);
  };
  const approvedBy = request.standingAuth
    ? `Standing authorization ${request.standingAuth}`
    : request.status === "pending"
      ? "Not yet approved"
      : "Client Admin";

  const details: Array<[string, string]> = [
    ["Client", request.clientName],
    ["Location · Department", `${request.locationName} · ${request.department}`],
    ["Dates", `${formatLongDate(request.start)} to ${formatLongDate(request.end)} (${weeksBetween(request.start, request.end)} weeks)`],
    ["Hours per week", String(request.hoursPerWeek)],
    ["Shift pattern", request.shifts || "Not specified"],
    ["Why", `${request.category}: ${request.why || "Not specified"}`],
    ["Approved by", approvedBy],
    ["Requested by", `${request.submittedBy} · ${request.submittedOn}`],
  ];

  return (
    <div className="min-w-0 overflow-x-hidden px-4 pb-10 pt-5 sm:px-6 sm:pt-6 lg:px-8">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <button type="button" onClick={onBack} className="text-xs font-medium text-[#64748B] hover:text-[#0F172A]">
            Client requests ›
          </button>
          <h1 className={`mt-1 ${CANDIDATES_PAGE_TITLE_CLASS}`} style={CANDIDATES_PAGE_TITLE_STYLE}>
            {request.id} · {request.headcount} × {request.classification}
          </h1>
        </div>
        <RequestStatus request={request} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-4">
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-[#0F172A]">Request</h2>
            <dl className="mt-4 grid gap-3 sm:grid-cols-2">
              {details.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs font-medium text-[#64748B]">{label}</dt>
                  <dd className="mt-0.5 text-sm text-[#0F172A]">{value}</dd>
                </div>
              ))}
            </dl>
            {request.urgent && request.urgentReason ? (
              <p className="mt-4 text-sm text-[#B91C1C]">Urgent: {request.urgentReason}</p>
            ) : null}
            {request.returnedReason ? (
              <p className="mt-4 text-sm text-[#C2410C]">Returned: {request.returnedReason}</p>
            ) : null}
            {request.decisionNote ? (
              <p className="mt-4 text-sm text-[#B91C1C]">{request.decisionNote}</p>
            ) : null}
          </section>

          <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xs">
            <div className="flex flex-wrap items-center gap-2 border-b border-[#E2E8F0] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">Candidates</h2>
                <p className="text-xs text-[#64748B]">
                  {request.filled} of {request.headcount} filled
                </p>
              </div>
              {workable ? (
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen((open) => !open);
                    setFormError(null);
                  }}
                  className="ml-auto inline-flex h-8 items-center rounded-lg bg-[color:var(--brand-primary)] px-3 text-xs font-semibold text-white"
                >
                  Submit a candidate
                </button>
              ) : null}
            </div>
            {formOpen && workable ? (
              <form
                className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitCandidate();
                }}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-[#64748B]">
                    Full name
                    <input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                    />
                  </label>
                  <label className="text-xs font-medium text-[#64748B]">
                    Experience summary
                    <input
                      value={experience}
                      onChange={(event) => setExperience(event.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                    />
                  </label>
                </div>
                {formError ? <p className="mt-2 text-xs text-[#B91C1C]">{formError}</p> : null}
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="h-8 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334155]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-8 rounded-lg bg-[color:var(--brand-primary)] px-3 text-xs font-semibold text-white"
                  >
                    Submit candidate
                  </button>
                </div>
              </form>
            ) : null}
            <div className="overflow-x-auto">
              <table className="min-w-[720px] w-full border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#FAFCFE] text-left text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B]">
                    <th className="px-5 py-2.5">Candidate</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Screening</th>
                    <th className="px-5 py-2.5">Client</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {candidates.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-8 text-center text-sm text-[#64748B]">
                        No candidates submitted yet.
                      </td>
                    </tr>
                  ) : (
                    candidates.map((candidate) => (
                      <tr key={candidate.id}>
                        <td className="px-5 py-3.5 align-top">
                          <div className="text-sm font-semibold text-[#0F172A]">{candidate.name}</div>
                          <div className="text-xs text-[#64748B]">
                            {candidate.experience} · submitted {candidate.submittedOn}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-sm text-[#0F172A]">{candidate.classification}</td>
                        <td className="px-4 py-3.5 align-top text-xs text-[#64748B]">
                          BG {candidate.screening.bg} · Drug {candidate.screening.drug} · Cred {candidate.screening.cred}
                        </td>
                        <td className="px-5 py-3.5 align-top">
                          <StatusBadge
                            label={CANDIDATE_STATUS_LABEL[candidate.status]}
                            tone={
                              candidate.status === "approved"
                                ? "green"
                                : candidate.status === "declined"
                                  ? "red"
                                  : OPEN_CANDIDATE_STATUSES.includes(candidate.status)
                                    ? "gold"
                                    : "muted"
                            }
                          />
                          {candidate.declinedReason ? (
                            <div className="mt-1 text-xs text-[#64748B]">{candidate.declinedReason}</div>
                          ) : null}
                          {candidate.feedback.length ? (
                            <div className="mt-1 text-xs text-[#64748B]">{candidate.feedback.join(", ")}</div>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <aside className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <h2 className="text-sm font-semibold text-[#0F172A]">History</h2>
          <ol className="mt-4 space-y-3">
            {[...request.history].reverse().map((item) => (
              <li key={`${item.on}-${item.action}`} className="border-l-2 border-[#E2E8F0] pl-3">
                <div className="text-sm font-medium text-[#0F172A]">{item.action}</div>
                <div className="text-xs text-[#64748B]">
                  {item.on} · {item.who}
                </div>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}
