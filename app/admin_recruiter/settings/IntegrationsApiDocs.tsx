"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import toast from "react-hot-toast";
import { BookOpen, ChevronDown, Copy, Eye, X } from "lucide-react";

const SAMPLE_CREATE_JOB_MSP = `{
  "source_type": "MSP",
  "placement_type": "Recruit_and_Release",
  "employment_type": "W2",
  "shift_type": "Full-time",
  "compensation_type": "Hourly",
  "industry_key": "healthcare",
  "title": "Registered Nurse - ICU",
  "source_job_title": "RN ICU",
  "profession": "Nursing",
  "external_req_id": "REQ-12345",
  "location": "Dallas, TX",
  "status": "open",
  "msp_name": "Example MSP",
  "msp_client_name": "Example Hospital",
  "facility_name": "Main Campus",
  "pay_rate": 55,
  "bill_rate": 75,
  "rate_unit": "hourly",
  "number_of_positions": 2,
  "job_duration": "13 weeks",
  "target_start_date": "2026-12-01",
  "expected_hours": 36,
  "description": "<p>Provide <strong>ICU</strong> nursing care for adult patients.</p><p><strong>Required Qualifications</strong></p><ul><li>Active RN license</li><li>2+ years ICU experience</li></ul>",
  "specialty": "ICU"
}`;

const SAMPLE_CREATE_JOB_MSP_MINIMAL = `{
  "placement_type": "Recruit_and_Release",
  "employment_type": "W2",
  "title": "Registered Nurse - ICU",
  "profession": "Nursing",
  "external_req_id": "REQ-12345",
  "location": "Dallas, TX"
}`;

const SAMPLE_CREATE_JOB_MSP_OPEN = `{
  "placement_type": "Recruit_and_Release",
  "employment_type": "W2",
  "title": "Registered Nurse - ICU",
  "profession": "Nursing",
  "external_req_id": "REQ-12345",
  "location": "Dallas, TX",
  "status": "open",
  "industry_key": "healthcare",
  "shift_type": "Full-time",
  "compensation_type": "Hourly",
  "pay_rate": 55,
  "rate_unit": "hourly",
  "description": "<p>Provide <strong>ICU</strong> nursing care.</p>"
}`;

const SAMPLE_CREATE_JOB_INTERNAL = `{
  "source_type": "Internal",
  "employment_type": "W2",
  "title": "Staff Accountant",
  "status": "open",
  "location": "Dallas, TX",
  "profession": "Accounting",
  "industry_key": "professional",
  "shift_type": "Full-time",
  "compensation_type": "Hourly",
  "pay_rate": 35,
  "rate_unit": "hourly",
  "description": "<p>Full-time <strong>accounting</strong> role.</p>"
}`;

const SAMPLE_CREATE_JOB_RESPONSE_DRAFT = `{
  "id": "8f3c2a1b-....-....-....-............",
  "external_req_id": "REQ-12345",
  "title": "Registered Nurse - ICU",
  "status": "draft",
  "created": true
}`;

const SAMPLE_CREATE_JOB_RESPONSE = `{
  "id": "8f3c2a1b-....-....-....-............",
  "external_req_id": "REQ-12345",
  "title": "Registered Nurse - ICU",
  "status": "open",
  "created": true
}`;

const SAMPLE_SEARCH_JOB_RESPONSE = `{
  "found": true,
  "id": "8f3c2a1b-....-....-....-............",
  "external_req_id": "REQ-12345",
  "title": "Registered Nurse - ICU",
  "status": "open",
  "created_at": "2026-11-10T01:00:00.000Z"
}`;

const SAMPLE_CREATE_CANDIDATE_FIELDS = `{
  "file": "<resume.pdf | .docx | .txt — required>",
  "job_id": "<optional BrassHR job UUID>",
  "external_req_id": "REQ-12345",
  "source": "iLabor",
  "work_city": "Dallas",
  "work_state": "TX",
  "will_relocate": "true"
}`;

const SAMPLE_CREATE_CANDIDATE_CURL = `curl -X POST "https://YOUR_DOMAIN/api/v1/applicants/resume" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -F "file=@./resume.pdf" \\
  -F "external_req_id=REQ-12345" \\
  -F "source=iLabor" \\
  -F "work_city=Dallas" \\
  -F "work_state=TX" \\
  -F "will_relocate=true"`;

const SAMPLE_CREATE_CANDIDATE_RESPONSE = `{
  "applicant_id": "....",
  "email": "jane.doe@example.com",
  "phone": "+15551234567",
  "full_name": "Jane Doe",
  "resume_document_id": "....",
  "linked_job_id": "8f3c2a1b-....",
  "application_id": "....",
  "created": true
}`;

const SAMPLE_SEARCH_APPLICANT_RESPONSE = `{
  "found": true,
  "applicant_id": "....",
  "email": "jane.doe@example.com",
  "phone": "+15551234567",
  "full_name": "Jane Doe",
  "created_at": "2026-11-10T01:00:00.000Z"
}`;

const SAMPLE_CREATE_JOB_CURL = `curl -X POST "https://YOUR_DOMAIN/api/v1/jobs" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "employment_type": "W2",
    "placement_type": "Recruit_and_Release",
    "title": "Registered Nurse - ICU",
    "profession": "Nursing",
    "external_req_id": "REQ-12345",
    "location": "Dallas, TX",
    "status": "open",
    "industry_key": "healthcare",
    "shift_type": "Full-time",
    "compensation_type": "Hourly",
    "pay_rate": 55,
    "rate_unit": "hourly",
    "description": "<p>Provide <strong>ICU</strong> nursing care.</p>"
  }'`;

const SAMPLE_SEARCH_JOB_CURL = `curl "https://YOUR_DOMAIN/api/v1/jobs/search?external_req_id=REQ-12345" \\
  -H "Authorization: Bearer YOUR_API_KEY"`;

const SAMPLE_SEARCH_APPLICANT_CURL = `curl "https://YOUR_DOMAIN/api/v1/applicants/search?email=jane.doe%40example.com" \\
  -H "Authorization: Bearer YOUR_API_KEY"`;

type ApiEndpointId = "create-job" | "search-job" | "create-candidate" | "search-applicant";

const API_ENDPOINTS: Array<{
  id: ApiEndpointId;
  method: "GET" | "POST";
  path: string;
  title: string;
  summary: string;
  copyValue: string;
}> = [
  {
    id: "create-job",
    method: "POST",
    path: "/api/v1/jobs",
    title: "Create a job",
    summary: "Create a job requisition. Idempotent on external_req_id.",
    copyValue: SAMPLE_CREATE_JOB_CURL,
  },
  {
    id: "search-job",
    method: "GET",
    path: "/api/v1/jobs/search",
    title: "Search a job",
    summary: "Find one job by id, external_req_id, or title.",
    copyValue: SAMPLE_SEARCH_JOB_CURL,
  },
  {
    id: "create-candidate",
    method: "POST",
    path: "/api/v1/applicants/resume",
    title: "Create a candidate",
    summary: "Upload a resume to create or update a candidate.",
    copyValue: SAMPLE_CREATE_CANDIDATE_CURL,
  },
  {
    id: "search-applicant",
    method: "GET",
    path: "/api/v1/applicants/search",
    title: "Search an applicant",
    summary: "Find one applicant by email or phone.",
    copyValue: SAMPLE_SEARCH_APPLICANT_CURL,
  },
];

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success("Copied to clipboard");
  } catch {
    toast.error("Could not copy");
  }
}

function CodeBlock({ title, code }: { title: string; code: string }) {
  return (
    <div className="overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#F8FAFC]">
      <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] bg-white px-3 py-2">
        <p className="text-[11px] font-medium text-[#374151]">{title}</p>
        <button
          type="button"
          onClick={() => void copyText(code)}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2 text-[11px] text-[#111827]"
        >
          <Copy className="h-3 w-3" aria-hidden />
          Copy
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-[11px] leading-5 text-[#111827]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function DocSection({
  id,
  title,
  children,
  defaultOpen = false,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-[#E5E7EB] last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-3 py-3 text-left"
      >
        <span className="text-sm font-medium text-[#111827]">{title}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#6B7280] transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>
      {open ? (
        <div id={id} className="space-y-3 pb-4 text-xs leading-5 text-[#4B5563]">
          {children}
        </div>
      ) : null}
    </div>
  );
}

function FullApiModal({
  endpoint,
  onClose,
  children,
}: {
  endpoint: (typeof API_ENDPOINTS)[number] | null;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={Boolean(endpoint)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[200] bg-black/40" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-[201] flex max-h-[min(92dvh,100dvh)] w-full flex-col overflow-hidden rounded-t-2xl border border-[#E5E7EB] bg-white shadow-xl outline-none min-[700px]:inset-x-auto min-[700px]:bottom-auto min-[700px]:left-1/2 min-[700px]:top-1/2 min-[700px]:max-h-[92dvh] min-[700px]:w-[min(760px,calc(100vw-48px))] min-[700px]:-translate-x-1/2 min-[700px]:-translate-y-1/2 min-[700px]:rounded-2xl">
          <div className="relative flex items-start gap-3 px-5 pb-3 pt-5 pr-14">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#012352]">
              <BookOpen className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-sm font-semibold text-[#111827]">
                {endpoint ? `View full API — ${endpoint.title}` : "View full API"}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs leading-5 text-[#64748B]">
                {endpoint
                  ? `${endpoint.method} ${endpoint.path}. Replace YOUR_DOMAIN and YOUR_API_KEY before calling this endpoint.`
                  : "Full documentation for this BrassHR API."}
              </Dialog.Description>
            </div>
            <Dialog.Close
              type="button"
              className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#1D2739] text-white transition hover:opacity-90"
              aria-label="Close"
            >
              <X className="h-4 w-4" strokeWidth={2.5} />
            </Dialog.Close>
          </div>

          {endpoint ? (
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-4 text-xs leading-5 text-[#4B5563]">
              <div className="flex flex-col gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 sm:flex-row sm:items-center sm:justify-between">
                <code className="break-all text-xs font-medium text-[#111827]">
                  {endpoint.method} {endpoint.path}
                </code>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText(`${endpoint.method} ${endpoint.path}`)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-[11px] text-[#111827]"
                  >
                    <Copy className="h-3 w-3" aria-hidden />
                    Copy path
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText(endpoint.copyValue)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-[11px] text-[#111827]"
                  >
                    <Copy className="h-3 w-3" aria-hidden />
                    Copy curl
                  </button>
                </div>
              </div>
              {children}
            </div>
          ) : null}

          <div className="flex justify-end border-t border-[#F1F5F9] px-5 py-4">
            <Dialog.Close
              type="button"
              className="inline-flex h-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white px-4 text-sm font-medium text-[#111827]"
            >
              Close
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function FieldTable({
  rows,
}: {
  rows: Array<{ field: string; required: string; notes: string }>;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-[#E5E7EB]">
      <table className="min-w-full text-left text-[11px]">
        <thead className="bg-[#F9FAFB] text-[#6B7280]">
          <tr>
            <th className="px-3 py-2 font-medium">Field</th>
            <th className="px-3 py-2 font-medium">Required</th>
            <th className="px-3 py-2 font-medium">Notes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E5E7EB] bg-white text-[#111827]">
          {rows.map((row) => (
            <tr key={row.field}>
              <td className="px-3 py-2 align-top">
                <code className="rounded bg-[#F3F4F6] px-1 py-0.5">{row.field}</code>
              </td>
              <td className="px-3 py-2 align-top whitespace-nowrap">{row.required}</td>
              <td className="px-3 py-2 align-top text-[#4B5563]">{row.notes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EndpointDocs({ id }: { id: ApiEndpointId }) {
  if (id === "create-job") {
    return (
      <>
        <p>
          Content-Type: <code className="rounded bg-[#F3F4F6] px-1 py-0.5">application/json</code>.
          Default <code className="rounded bg-[#F3F4F6] px-1 py-0.5">source_type</code> is{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">MSP</code>. If the same{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">external_req_id</code> already exists,
          the API returns the existing job with <code className="rounded bg-[#F3F4F6] px-1 py-0.5">created: false</code>{" "}
          and HTTP 200. New jobs return HTTP 201.
        </p>

        <p className="font-medium text-[#111827]">Status for third-party jobs</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Pass <code className="rounded bg-[#F3F4F6] px-1 py-0.5">status</code> on{" "}
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5">POST /api/v1/jobs</code>. Allowed
            values: <code className="rounded bg-[#F3F4F6] px-1 py-0.5">draft</code>,{" "}
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5">open</code>, or{" "}
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5">published</code> (saved as open).
          </li>
          <li>
            Omit <code className="rounded bg-[#F3F4F6] px-1 py-0.5">status</code> or send{" "}
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5">{'"status": "draft"'}</code> to create a{" "}
            <strong className="font-medium text-[#111827]">draft</strong> with the minimal fields.
          </li>
          <li>
            To create the job as <strong className="font-medium text-[#111827]">open</strong>, send{" "}
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5">{'"status": "open"'}</code> plus the
            publish fields below.
          </li>
          <li>
            To open a job that was already created as a draft, POST again with the same{" "}
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5">external_req_id</code> and{" "}
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5">{'"status": "open"'}</code>. BrassHR
            reuses the stored draft fields and applies any publish fields sent on that call.
          </li>
          <li>
            Resume uploads attach to <strong className="font-medium text-[#111827]">draft</strong> or{" "}
            <strong className="font-medium text-[#111827]">open</strong> jobs. Public apply still
            requires an open job. Closed, paused, filled, and archived jobs still reject uploads.
          </li>
        </ul>

        <p className="font-medium text-[#111827]">Required fields</p>
        <FieldTable
          rows={[
            {
              field: "employment_type",
              required: "Always",
              notes: "W2 | 1099 | Contract",
            },
            {
              field: "title / public_title / source_job_title",
              required: "Always",
              notes: "At least one title field; plain text, at most 200 characters. MSP also accepts source_job_title alone.",
            },
            {
              field: "profession",
              required: "MSP",
              notes: "Required when source_type is MSP (default).",
            },
            {
              field: "external_req_id",
              required: "MSP",
              notes: "Or external_requisition_id. Used for idempotent create + search.",
            },
            {
              field: "location",
              required: "MSP",
              notes: "Work location string, e.g. Dallas, TX",
            },
            {
              field: "placement_type",
              required: "MSP",
              notes: "Recruit_and_Release | Recruit_and_EOR for MSP; required, with no default. Internal jobs use Internal.",
            },
            {
              field: "source_type",
              required: "Optional",
              notes: "MSP (default) | Internal",
            },
            {
              field: "status",
              required: "Optional",
              notes:
                "draft (default when omitted) | open | published (maps to open). Send open when the third-party job should be published. Opening a draft reuses stored fields.",
            },
          ]}
        />

        <p className="font-medium text-[#111827]">Job description format (HTML)</p>
        <p>
          Send{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">description</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">public_description</code>, or{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">source_description</code> as an HTML
          string so formatting like bold/italic/lists renders in BrassHR. Allowed tags:{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">p</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">br</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">strong</code> /{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">b</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">em</code> /{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">i</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">ul</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">ol</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">li</code>. Other tags and attributes
          are stripped. Plain text is accepted and converted to paragraphs.
        </p>
        <CodeBlock
          title="Description HTML example"
          code={`"description": "<p>Provide <strong>ICU</strong> nursing care.</p><ul><li>BLS required</li></ul>"`}
        />

        <p className="font-medium text-[#111827]">Fields required to publish (status open)</p>
        <p>
          When <code className="rounded bg-[#F3F4F6] px-1 py-0.5">status</code> is{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">open</code> or{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">published</code>, also send:{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">description</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">profession</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">industry_key</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">shift_type</code> (for example Full-time),{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">compensation_type</code> or{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">rate_unit</code> (for example hourly), and
          a non-negative <code className="rounded bg-[#F3F4F6] px-1 py-0.5">pay_rate</code>. The
          tenant must have a matching published workflow and an enabled work location. Remote jobs
          use <code className="rounded bg-[#F3F4F6] px-1 py-0.5">location_type</code> Remote and{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">remote_allowed_states</code> (an array of
          state codes). Without these, create returns 400 validation instead of publishing.
        </p>

        <p className="font-medium text-[#111827]">Common optional fields</p>
        <p>
          pay_rate and bill_rate accept finite, non-negative numbers. pay_rate is the
          agreed rate; pay_min and pay_max are not supported for setting it.
        </p>
        <p>
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">description</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">public_description</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">source_description</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">internal_requisition_number</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">job_source_code</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">specialty</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">msp_name</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">msp_client_name</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">facility_name</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">location_type</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">pay_rate</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">bill_rate</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">rate_unit</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">number_of_positions</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">source_job_url</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">years_of_experience</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">job_duration</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">target_start_date</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">expected_hours</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">benefits</code>,{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">internal_notes</code>
        </p>

        <CodeBlock title="Test payload — MSP draft (minimal)" code={SAMPLE_CREATE_JOB_MSP_MINIMAL} />
        <CodeBlock title="Test payload — MSP open / publish" code={SAMPLE_CREATE_JOB_MSP_OPEN} />
        <CodeBlock title="Test payload — MSP full (open)" code={SAMPLE_CREATE_JOB_MSP} />
        <CodeBlock title="Test payload — Internal (open)" code={SAMPLE_CREATE_JOB_INTERNAL} />
        <CodeBlock title="curl example — create open job" code={SAMPLE_CREATE_JOB_CURL} />
        <CodeBlock title="Example success response — draft" code={SAMPLE_CREATE_JOB_RESPONSE_DRAFT} />
        <CodeBlock title="Example success response — open" code={SAMPLE_CREATE_JOB_RESPONSE} />
      </>
    );
  }

  if (id === "search-job") {
    return (
      <>
        <p>
          Provide <strong className="font-medium text-[#111827]">exactly one</strong> query
          parameter:
        </p>
        <FieldTable
          rows={[
            {
              field: "id",
              required: "One of these",
              notes: "BrassHR job UUID",
            },
            {
              field: "external_req_id",
              required: "One of these",
              notes: "MSP / external requisition ID",
            },
            {
              field: "title",
              required: "One of these",
              notes: "Exact match on public_title or title",
            },
          ]}
        />
        <CodeBlock title="curl example" code={SAMPLE_SEARCH_JOB_CURL} />
        <CodeBlock title="Example found response (200)" code={SAMPLE_SEARCH_JOB_RESPONSE} />
        <CodeBlock
          title="Example not found response (404)"
          code={`{\n  "found": false\n}`}
        />
        <p>
          A search by <code className="rounded bg-[#F3F4F6] px-1 py-0.5">external_req_id</code> is a
          literal match. Text that cannot be a stored requisition id, including injection-style
          values, returns 404 <code className="rounded bg-[#F3F4F6] px-1 py-0.5">found: false</code>.
        </p>
      </>
    );
  }

  if (id === "create-candidate") {
    return (
      <>
        <p>
          Content-Type:{" "}
          <code className="rounded bg-[#F3F4F6] px-1 py-0.5">multipart/form-data</code> (not JSON).
          Name, email, and phone are parsed from the resume file. Maximum file size is 5 MB (5,242,880 bytes, inclusive).
        </p>
        <FieldTable
          rows={[
            {
              field: "file",
              required: "Yes",
              notes: "Resume file (.pdf, .docx, .txt, etc.)",
            },
            {
              field: "job_id",
              required: "No",
              notes: "Link application to BrassHR job UUID",
            },
            {
              field: "external_req_id",
              required: "No",
              notes: "Link application via external/MSP req ID",
            },
            {
              field: "source",
              required: "No",
              notes: "Source label, e.g. iLabor",
            },
            {
              field: "work_city",
              required: "No",
              notes: "Preferred when linking to a job",
            },
            {
              field: "work_state",
              required: "No",
              notes: "Preferred when linking to a job",
            },
            {
              field: "will_relocate",
              required: "No",
              notes: "true or 1",
            },
          ]}
        />
        <p>
          Parsing must yield a usable name and an email. Resumes without a parseable email are
          rejected (422) and the file is stored for manual review. Phone alone is not enough. If you
          pass a job link, BrassHR creates or reuses an application for that candidate.
        </p>
        <CodeBlock title="Form fields (JSON representation)" code={SAMPLE_CREATE_CANDIDATE_FIELDS} />
        <CodeBlock title="curl test example" code={SAMPLE_CREATE_CANDIDATE_CURL} />
        <CodeBlock title="Example success response" code={SAMPLE_CREATE_CANDIDATE_RESPONSE} />
      </>
    );
  }

  return (
    <>
      <p>
        Provide <strong className="font-medium text-[#111827]">exactly one</strong> of{" "}
        <code className="rounded bg-[#F3F4F6] px-1 py-0.5">email</code> or{" "}
        <code className="rounded bg-[#F3F4F6] px-1 py-0.5">phone</code>.
      </p>
      <p>
        If multiple applicants share a phone number, the API returns 409 CONFLICT
        instead of choosing one. Search by the applicant’s email to identify the
        correct record. Phone matching ignores formatting and a leading US country code.
      </p>
      <CodeBlock title="curl example" code={SAMPLE_SEARCH_APPLICANT_CURL} />
      <CodeBlock title="Example found response" code={SAMPLE_SEARCH_APPLICANT_RESPONSE} />
    </>
  );
}

export default function IntegrationsApiDocs() {
  const [selectedApiId, setSelectedApiId] = useState<ApiEndpointId | null>(null);
  const selectedApi = API_ENDPOINTS.find((endpoint) => endpoint.id === selectedApiId) ?? null;

  return (
    <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
      <div className="mb-2 flex items-start gap-3">
        <div className="mt-0.5 rounded-lg bg-[#F3F4F6] p-2 text-[#012352]">
          <BookOpen className="h-4 w-4" aria-hidden />
        </div>
        <div>
          <h2 className="text-sm font-semibold text-[#111827]">Inbound API documentation</h2>
          <p className="mt-1 text-xs leading-5 text-[#6B7280]">
            Use these endpoints to create and look up jobs and candidates. Replace{" "}
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5 text-[11px]">YOUR_DOMAIN</code> with
            your BrassHR host and{" "}
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5 text-[11px]">YOUR_API_KEY</code> with a
            key created above.
          </p>
        </div>
      </div>

      <div className="mb-4 mt-4 overflow-hidden rounded-xl border border-[#E5E7EB]">
        <div className="border-b border-[#E5E7EB] bg-[#F8FAFC] px-4 py-3">
          <h3 className="text-sm font-semibold text-[#111827]">Available APIs</h3>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Open the full documentation for an endpoint, or copy its curl example.
          </p>
        </div>
        <ul className="divide-y divide-[#E5E7EB]">
          {API_ENDPOINTS.map((endpoint) => (
            <li
              key={endpoint.id}
              className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#111827]">
                  <span className="mr-2 rounded bg-[#EEF2FF] px-1.5 py-0.5 text-[11px] font-semibold text-[#012352]">
                    {endpoint.method}
                  </span>
                  {endpoint.path}
                </p>
                <p className="mt-1 text-xs text-[#6B7280]">{endpoint.summary}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedApiId(endpoint.id)}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827]"
                  aria-label={`View full API ${endpoint.method} ${endpoint.path}`}
                >
                  <Eye className="h-4 w-4" aria-hidden />
                  View full API
                </button>
                <button
                  type="button"
                  onClick={() => void copyText(endpoint.copyValue)}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827]"
                  aria-label={`Copy ${endpoint.method} ${endpoint.path}`}
                >
                  <Copy className="h-4 w-4" aria-hidden />
                  Copy
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <DocSection id="docs-auth" title="1. Authentication" defaultOpen>
        <p>
          Every request must include your inbound API key in one of these headers:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5">Authorization: Bearer YOUR_API_KEY</code>
          </li>
          <li>
            <code className="rounded bg-[#F3F4F6] px-1 py-0.5">X-API-Key: YOUR_API_KEY</code>
          </li>
        </ul>
        <p>
          Keys are tenant-scoped. Create a key above, copy it once, then store it in your MSP or
          ATS integration. Revoking a key immediately blocks further calls.
        </p>
      </DocSection>

      <DocSection id="docs-endpoints" title="2. Endpoints overview" defaultOpen>
        <FieldTable
          rows={[
            {
              field: "POST /api/v1/jobs",
              required: "JSON",
              notes: "Create a job requisition (idempotent on external_req_id).",
            },
            {
              field: "GET /api/v1/jobs/search",
              required: "Query",
              notes: "Find one job by id, external_req_id, or title. Listing all jobs is not supported.",
            },
            {
              field: "POST /api/v1/applicants/resume",
              required: "multipart",
              notes: "Upload a resume to create/update a candidate; optionally link to a job.",
            },
            {
              field: "GET /api/v1/applicants/search",
              required: "Query",
              notes: "Find one applicant by email or phone.",
            },
          ]}
        />
      </DocSection>

      <DocSection id="docs-create-job" title="3. Create a job — POST /api/v1/jobs" defaultOpen>
        <EndpointDocs id="create-job" />
      </DocSection>

      <DocSection id="docs-search-job" title="4. Search a job — GET /api/v1/jobs/search">
        <EndpointDocs id="search-job" />
      </DocSection>

      <DocSection id="docs-create-candidate" title="5. Create a candidate — POST /api/v1/applicants/resume" defaultOpen>
        <EndpointDocs id="create-candidate" />
      </DocSection>

      <DocSection id="docs-search-applicant" title="6. Search an applicant — GET /api/v1/applicants/search">
        <EndpointDocs id="search-applicant" />
      </DocSection>

      <DocSection id="docs-errors" title="7. Common errors">
        <FieldTable
          rows={[
            {
              field: "401",
              required: "Auth",
              notes: "Missing or invalid API key",
            },
            {
              field: "400 VALIDATION_ERROR",
              required: "Request",
              notes: "Missing required fields, wrong query shape, or invalid JSON/multipart",
            },
            {
              field: "404 NOT_FOUND",
              required: "Lookup",
              notes: "Job/applicant not found, or job_id / external_req_id does not resolve",
            },
            {
              field: "413 PAYLOAD_TOO_LARGE",
              required: "Resume",
              notes: "Resume exceeds the 5 MB limit",
            },
            {
              field: "422 UNPROCESSABLE",
              required: "Resume",
              notes: "Resume missing name or email (phone alone is not enough)",
            },
          ]}
        />
      </DocSection>

      <FullApiModal endpoint={selectedApi} onClose={() => setSelectedApiId(null)}>
        {selectedApi ? <EndpointDocs id={selectedApi.id} /> : null}
      </FullApiModal>
    </section>
  );
}
