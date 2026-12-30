import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const TENANT = "10000000-0000-4000-8000-000000000001";
const USER = "10000000-0000-4000-8000-000000000002";
const OTHER_USER = "10000000-0000-4000-8000-000000000099";
const CLIENT_A = "20000000-0000-4000-8000-000000000001";
const CLIENT_B = "20000000-0000-4000-8000-000000000002";
const FAC_A1 = "30000000-0000-4000-8000-000000000001";
const FAC_B1 = "30000000-0000-4000-8000-000000000003";
const WORKER_IN = "40000000-0000-4000-8000-000000000001";
const CAND_IN = "40000000-0000-4000-8000-000000000011";
const WORKER_OUT = "40000000-0000-4000-8000-000000000002";
const CAND_OUT = "40000000-0000-4000-8000-000000000012";
const SHIFT_IN = "50000000-0000-4000-8000-000000000001";
const SHIFT_OUT = "50000000-0000-4000-8000-000000000002";
const ID_1 = "60000000-0000-4000-8000-000000000001";
const ID_2 = "60000000-0000-4000-8000-000000000002";
const ID_3 = "60000000-0000-4000-8000-000000000003";

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  auth: { userId: "10000000-0000-4000-8000-000000000002", role: "manager", godAdmin: false, authUser: { id: "10000000-0000-4000-8000-000000000002" } },
  managerScope: {
    isScoped: true,
    facilityIds: ["30000000-0000-4000-8000-000000000001"],
    clientIds: ["20000000-0000-4000-8000-000000000001"],
    facilityNames: ["Raleigh Main Campus"],
  },
  tables: {} as Record<string, Row[]>,
}));

function makeFakeSupabase() {
  return {
    from: (table: string) => {
      const filters: Array<(row: Row) => boolean> = [];
      let mode: "many" | "single" | "maybeSingle" = "many";
      let isDelete = false;
      let isUpdate = false;
      let insertData: Row | null = null;

      const applyFilters = () =>
        (state.tables[table] ?? []).filter((row) => filters.every((fn) => fn(row)));

      const execute = () => {
        if (insertData) {
          const created = { id: insertData.id ?? ID_3, created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z", ...insertData };
          return { data: mode === "many" ? [created] : created, error: null };
        }
        const matched = applyFilters();
        if (isDelete || isUpdate) {
          return {
            data: mode === "many" ? matched : matched[0] ?? null,
            error: null,
          };
        }
        if (mode === "maybeSingle" || mode === "single") {
          return { data: matched[0] ?? null, error: null };
        }
        return { data: matched, error: null };
      };

      const chain: Record<string, unknown> = {
        select: () => chain,
        insert: (payload: Row) => {
          insertData = Array.isArray(payload) ? payload[0] : payload;
          return chain;
        },
        update: () => {
          isUpdate = true;
          return chain;
        },
        delete: () => {
          isDelete = true;
          return chain;
        },
        eq: (col: string, val: unknown) => {
          filters.push((row) => row[col] === val);
          return chain;
        },
        neq: (col: string, val: unknown) => {
          filters.push((row) => row[col] !== val);
          return chain;
        },
        in: (col: string, vals: unknown[]) => {
          const set = new Set(vals);
          filters.push((row) => set.has(row[col]));
          return chain;
        },
        not: (col: string, op: string, val: unknown) => {
          if (op === "is" && val === null) {
            filters.push((row) => row[col] !== null && row[col] !== undefined);
          }
          return chain;
        },
        or: (expr: string) => {
          if (expr.includes("facility_id.eq.")) {
            const fid = expr.split("facility_id.eq.")[1];
            filters.push((row) => row.facility_id === null || row.facility_id === fid);
          } else if (expr.includes("id.eq.") && expr.includes("candidate_id.eq.")) {
            const idPart = expr.match(/id\.eq\.([^,]+)/)?.[1];
            const candPart = expr.match(/candidate_id\.eq\.([^,]+)/)?.[1];
            filters.push((row) => row.id === idPart || row.candidate_id === candPart);
          }
          return chain;
        },
        ilike: (col: string, val: string) => {
          filters.push((row) => String(row[col] ?? "").toLowerCase() === val.toLowerCase());
          return chain;
        },
        gte: () => chain,
        lte: () => chain,
        is: (col: string, val: unknown) => {
          filters.push((row) => row[col] === val);
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        single: () => {
          mode = "single";
          return Promise.resolve(execute());
        },
        maybeSingle: () => {
          mode = "maybeSingle";
          return Promise.resolve(execute());
        },
        then: (resolve: (val: unknown) => unknown) => Promise.resolve(execute()).then(resolve),
      };
      return chain;
    },
  };
}

vi.mock("@/lib/auth/api-session", () => ({
  requireStaffApiSession: async () => state.auth,
}));

vi.mock("@/lib/auth/staff-tenant-scope", () => ({
  resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: TENANT }),
}));

vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => makeFakeSupabase(),
}));

vi.mock("@/lib/scheduling/schedule-manager-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/scheduling/schedule-manager-scope")>();
  return {
    ...actual,
    resolveScheduleManagerScope: async () => state.managerScope,
  };
});

vi.mock("@/lib/scheduling/schedule-notifications", () => ({
  notifyWorkersMultiChannel: vi.fn(async () => {}),
  WORKER_SCHEDULE_PORTAL_LINK: "/application/applicant-dashboard/schedule",
  WORKER_DOCUMENTS_PORTAL_LINK: "/application/applicant-dashboard/documents",
}));

import { GET as claimsGET } from "./claims/route";
import { GET as swapDropGET, PATCH as swapDropPATCH } from "./swap-drop/route";
import { GET as templatesGET, POST as templatesPOST, DELETE as templatesDELETE } from "./templates/route";
import { GET as dayNotesGET, POST as dayNotesPOST, DELETE as dayNotesDELETE } from "./day-notes/route";
import { GET as qualificationsGET, PUT as qualificationsPUT, DELETE as qualificationsDELETE } from "./qualifications/route";
import { GET as credsConfigGET, POST as credsConfigPOST, DELETE as credsConfigDELETE } from "./credentials-config/route";
import { GET as timeOffGET, POST as timeOffPOST } from "./time-off/route";
import { GET as availabilityGET, PUT as availabilityPUT, POST as availabilityPOST } from "./availability/route";
import { GET as savedViewsGET, POST as savedViewsPOST } from "./saved-views/route";
import { GET as credReviewsGET, POST as credReviewsPOST } from "./credential-reviews/route";

describe("secondary scheduling APIs enforce manager location scope", () => {
  beforeEach(() => {
    state.managerScope = {
      isScoped: true,
      facilityIds: [FAC_A1],
      clientIds: [CLIENT_A],
      facilityNames: ["Raleigh Main Campus"],
    };
    state.tables = {
      employee_schedule_shifts: [
        { id: SHIFT_IN, tenant_id: TENANT, facility_id: FAC_A1, worker_id: WORKER_IN, work_date: "2026-12-30", start_time: "07:00", end_time: "15:00", title: "RN", status: "confirmed" },
        { id: SHIFT_OUT, tenant_id: TENANT, facility_id: FAC_B1, worker_id: WORKER_OUT, work_date: "2026-12-30", start_time: "07:00", end_time: "15:00", title: "RN", status: "confirmed" },
      ],
      workers: [
        { id: WORKER_IN, tenant_id: TENANT, candidate_id: CAND_IN, first_name: "Ada", last_name: "InScope", job_role: "RN", max_hours_per_week: 40 },
        { id: WORKER_OUT, tenant_id: TENANT, candidate_id: CAND_OUT, first_name: "Bob", last_name: "OutScope", job_role: "RN", max_hours_per_week: 40 },
      ],
      worker: [
        { id: CAND_IN, tenant_id: TENANT, first_name: "Ada", last_name: "InScope", job_role: "RN" },
        { id: CAND_OUT, tenant_id: TENANT, first_name: "Bob", last_name: "OutScope", job_role: "RN" },
      ],
      facility: [
        { id: FAC_A1, tenant_id: TENANT, name: "Raleigh Main Campus", client_id: CLIENT_A, archived_at: null },
        { id: FAC_B1, tenant_id: TENANT, name: "Durham Rehab", client_id: CLIENT_B, archived_at: null },
      ],
      facility_people: [],
      worker_shift_assignments: [],
      worker_qualifications: [
        { id: ID_1, tenant_id: TENANT, worker_id: WORKER_IN, client_id: CLIENT_A, facility_id: FAC_A1, status: "cleared", cleared_at: null, notes: null },
        { id: ID_2, tenant_id: TENANT, worker_id: WORKER_OUT, client_id: CLIENT_B, facility_id: FAC_B1, status: "cleared", cleared_at: null, notes: null },
      ],
      position_required_credentials: [
        { id: ID_1, tenant_id: TENANT, facility_id: FAC_A1, position_title: "RN", credential_name: "BLS", is_mandatory: true },
        { id: ID_2, tenant_id: TENANT, facility_id: FAC_B1, position_title: "RN", credential_name: "ACLS", is_mandatory: true },
        { id: ID_3, tenant_id: TENANT, facility_id: null, position_title: "RN", credential_name: "RN License", is_mandatory: true },
      ],
      schedule_shift_claims: [
        { id: ID_1, tenant_id: TENANT, open_shift_id: null, shift_id: SHIFT_IN, worker_id: WORKER_IN, status: "pending", note: null, decision_note: null, decided_at: null, created_at: "2026-12-29T00:00:00Z" },
        { id: ID_2, tenant_id: TENANT, open_shift_id: null, shift_id: SHIFT_OUT, worker_id: WORKER_OUT, status: "pending", note: null, decision_note: null, decided_at: null, created_at: "2026-12-29T00:00:00Z" },
      ],
      schedule_swap_requests: [
        { id: ID_1, tenant_id: TENANT, requester_worker_id: WORKER_IN, target_worker_id: WORKER_IN, requester_shift_id: SHIFT_IN, target_shift_id: SHIFT_IN, reason: "ok", status: "pending", created_at: "2026-12-29T00:00:00Z" },
        { id: ID_2, tenant_id: TENANT, requester_worker_id: WORKER_IN, target_worker_id: WORKER_OUT, requester_shift_id: SHIFT_IN, target_shift_id: SHIFT_OUT, reason: "cross", status: "pending", created_at: "2026-12-29T00:00:00Z" },
      ],
      schedule_drop_requests: [
        { id: ID_1, tenant_id: TENANT, worker_id: WORKER_IN, shift_id: SHIFT_IN, reason: "ok", status: "pending", created_at: "2026-12-29T00:00:00Z" },
        { id: ID_2, tenant_id: TENANT, worker_id: WORKER_OUT, shift_id: SHIFT_OUT, reason: "other", status: "pending", created_at: "2026-12-29T00:00:00Z" },
      ],
      schedule_templates: [
        { id: ID_1, tenant_id: TENANT, name: "In scope", description: null, scope_weeks: 1, keep_workers: false, facility_ids: [FAC_A1], department_id: null, last_used_at: null, created_at: "2026-12-29T00:00:00Z" },
        { id: ID_2, tenant_id: TENANT, name: "Out of scope", description: null, scope_weeks: 1, keep_workers: false, facility_ids: [FAC_B1], department_id: null, last_used_at: null, created_at: "2026-12-29T00:00:00Z" },
      ],
      schedule_template_shifts: [
        { template_id: ID_1, tenant_id: TENANT, day_offset: 0, facility_id: FAC_A1, department_id: null, title: "RN", start_time: "07:00", end_time: "15:00", unpaid_break_minutes: 0, tags: [], worker_id: null },
        { template_id: ID_2, tenant_id: TENANT, day_offset: 0, facility_id: FAC_B1, department_id: null, title: "RN", start_time: "07:00", end_time: "15:00", unpaid_break_minutes: 0, tags: [], worker_id: null },
      ],
      schedule_day_notes: [
        { id: ID_1, tenant_id: TENANT, note_date: "2026-12-30", facility_id: FAC_A1, note_text: "In scope note", created_by: USER, created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z" },
        { id: ID_2, tenant_id: TENANT, note_date: "2026-12-30", facility_id: FAC_B1, note_text: "Out scope note", created_by: OTHER_USER, created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z" },
        { id: ID_3, tenant_id: TENANT, note_date: "2026-12-30", facility_id: null, note_text: "Global admin note", created_by: OTHER_USER, created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z" },
      ],
      analytics_audit_logs: [
        { tenant_id: TENANT, action: "availability.keep_assigned", resource_id: SHIFT_IN, metadata: { workerId: WORKER_IN, workDate: "2026-12-30", startTime: "07:00", endTime: "15:00" } },
        { tenant_id: TENANT, action: "availability.keep_assigned", resource_id: SHIFT_OUT, metadata: { workerId: WORKER_OUT, workDate: "2026-12-30", startTime: "07:00", endTime: "15:00" } },
      ],
      schedule_saved_views: [
        { id: ID_1, tenant_id: TENANT, user_id: USER, name: "Saved", filters: { clients: [CLIENT_A, CLIENT_B], locations: [FAC_A1, FAC_B1], departments: [], positions: [], tags: [] }, gaps: false, range_mode: "week" },
      ],
      worker_credentials: [
        { id: ID_1, tenant_id: TENANT, worker_id: CAND_IN, license_name: "BLS", issuing_organization: null, issued_date: null, expiry_date: null, document_url: null, original_file_name: null, status: "uploaded", review_notes: null, created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z" },
        { id: ID_2, tenant_id: TENANT, worker_id: CAND_OUT, license_name: "ACLS", issuing_organization: null, issued_date: null, expiry_date: null, document_url: null, original_file_name: null, status: "uploaded", review_notes: null, created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z" },
      ],
    };
  });

  it("filters pending claims by manager scope", async () => {
    const res = await claimsGET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.claims.map((c: { id: string }) => c.id)).toEqual([ID_1]);
  });

  it("filters swap-drop GET and rejects out-of-scope PATCH with 403", async () => {
    const getRes = await swapDropGET();
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    expect(getBody.swaps.map((s: { id: string }) => s.id)).toEqual([ID_1]);
    expect(getBody.drops.map((d: { id: string }) => d.id)).toEqual([ID_1]);

    const patchSwap = await swapDropPATCH(
      new NextRequest("http://localhost/api/admin/scheduling/swap-drop", {
        method: "PATCH",
        body: JSON.stringify({ id: ID_2, kind: "swap", decision: "approved" }),
      }),
    );
    expect(patchSwap.status).toBe(403);

    const patchDrop = await swapDropPATCH(
      new NextRequest("http://localhost/api/admin/scheduling/swap-drop", {
        method: "PATCH",
        body: JSON.stringify({ id: ID_2, kind: "drop", decision: "approved" }),
      }),
    );
    expect(patchDrop.status).toBe(403);
  });

  it("scopes templates on GET, save, apply, and DELETE", async () => {
    const getRes = await templatesGET();
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).templates.map((t: { id: string }) => t.id)).toEqual([ID_1]);

    const saveBad = await templatesPOST(
      new NextRequest("http://localhost/api/admin/scheduling/templates", {
        method: "POST",
        body: JSON.stringify({ name: "X", start: "2026-12-28", end: "2027-01-03", facilityIds: [FAC_B1] }),
      }),
    );
    expect(saveBad.status).toBe(403);

    const applyBad = await templatesPOST(
      new NextRequest("http://localhost/api/admin/scheduling/templates", {
        method: "POST",
        body: JSON.stringify({ action: "apply", templateId: ID_2, start: "2027-01-04" }),
      }),
    );
    expect(applyBad.status).toBe(403);

    const delBad = await templatesDELETE(
      new NextRequest("http://localhost/api/admin/scheduling/templates", {
        method: "DELETE",
        body: JSON.stringify({ id: ID_2 }),
      }),
    );
    expect(delBad.status).toBe(403);
  });

  it("scopes day-notes on GET, POST, and DELETE", async () => {
    const getBad = await dayNotesGET(
      new NextRequest(`http://localhost/api/admin/scheduling/day-notes?start=2026-12-28&end=2027-01-03&facilityId=${FAC_B1}`),
    );
    expect(getBad.status).toBe(403);

    const getOk = await dayNotesGET(
      new NextRequest("http://localhost/api/admin/scheduling/day-notes?start=2026-12-28&end=2027-01-03"),
    );
    expect(getOk.status).toBe(200);
    expect((await getOk.json()).notes.map((n: { id: string }) => n.id)).toEqual([ID_1, ID_3]);

    const postBad = await dayNotesPOST(
      new NextRequest("http://localhost/api/admin/scheduling/day-notes", {
        method: "POST",
        body: JSON.stringify({ noteDate: "2026-12-30", noteText: "Hi", facilityId: FAC_B1 }),
      }),
    );
    expect(postBad.status).toBe(403);

    const delBadFac = await dayNotesDELETE(
      new NextRequest("http://localhost/api/admin/scheduling/day-notes", {
        method: "DELETE",
        body: JSON.stringify({ id: ID_2 }),
      }),
    );
    expect(delBadFac.status).toBe(403);

    const delGlobalOther = await dayNotesDELETE(
      new NextRequest("http://localhost/api/admin/scheduling/day-notes", {
        method: "DELETE",
        body: JSON.stringify({ id: ID_3 }),
      }),
    );
    expect(delGlobalOther.status).toBe(403);
  });

  it("scopes qualifications GET, PUT, DELETE", async () => {
    const getRes = await qualificationsGET();
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).qualifications.map((q: { id: string }) => q.id)).toEqual([ID_1]);

    const putBad = await qualificationsPUT(
      new NextRequest("http://localhost/api/admin/scheduling/qualifications", {
        method: "PUT",
        body: JSON.stringify({ workerId: WORKER_IN, facilityId: FAC_B1, status: "cleared" }),
      }),
    );
    expect(putBad.status).toBe(403);

    const delBad = await qualificationsDELETE(
      new NextRequest(`http://localhost/api/admin/scheduling/qualifications?id=${ID_2}`, { method: "DELETE" }),
    );
    expect(delBad.status).toBe(403);
  });

  it("scopes credentials-config GET, POST, DELETE", async () => {
    const getRes = await credsConfigGET();
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).rules.map((r: { id: string }) => r.id)).toEqual([ID_1, ID_3]);

    const postGlobal = await credsConfigPOST(
      new NextRequest("http://localhost/api/admin/scheduling/credentials-config", {
        method: "POST",
        body: JSON.stringify({ positionTitle: "RN", credentialName: "PALS", facilityId: null }),
      }),
    );
    expect(postGlobal.status).toBe(403);

    const postBadFac = await credsConfigPOST(
      new NextRequest("http://localhost/api/admin/scheduling/credentials-config", {
        method: "POST",
        body: JSON.stringify({ positionTitle: "RN", credentialName: "PALS", facilityId: FAC_B1 }),
      }),
    );
    expect(postBadFac.status).toBe(403);

    const delGlobal = await credsConfigDELETE(
      new NextRequest(`http://localhost/api/admin/scheduling/credentials-config?id=${ID_3}`, { method: "DELETE" }),
    );
    expect(delGlobal.status).toBe(403);

    const delBadFac = await credsConfigDELETE(
      new NextRequest(`http://localhost/api/admin/scheduling/credentials-config?id=${ID_2}`, { method: "DELETE" }),
    );
    expect(delBadFac.status).toBe(403);
  });

  it("scopes time-off conflict preview and creation", async () => {
    const getBad = await timeOffGET(
      new NextRequest(
        `http://localhost/api/admin/scheduling/time-off?workerId=${WORKER_OUT}&startDate=2026-12-28&endDate=2026-12-31`,
      ),
    );
    expect(getBad.status).toBe(403);

    const postBadWorker = await timeOffPOST(
      new NextRequest("http://localhost/api/admin/scheduling/time-off", {
        method: "POST",
        body: JSON.stringify({ workerId: WORKER_OUT, offType: "Vacation", startDate: "2026-12-30", endDate: "2026-12-30", allDay: true }),
      }),
    );
    expect(postBadWorker.status).toBe(403);

    const postBadFac = await timeOffPOST(
      new NextRequest("http://localhost/api/admin/scheduling/time-off", {
        method: "POST",
        body: JSON.stringify({ workerId: WORKER_IN, offType: "Vacation", startDate: "2026-12-30", endDate: "2026-12-30", allDay: true, facilityId: FAC_B1 }),
      }),
    );
    expect(postBadFac.status).toBe(403);
  });

  it("scopes availability GET, PUT, and keep_assigned POST", async () => {
    const keepsRes = await availabilityGET(
      new NextRequest(`http://localhost/api/admin/scheduling/availability?keptShiftIds=${SHIFT_IN},${SHIFT_OUT}`),
    );
    expect(keepsRes.status).toBe(200);
    expect((await keepsRes.json()).keeps.map((k: { shiftId: string }) => k.shiftId)).toEqual([SHIFT_IN]);

    const getBadWorker = await availabilityGET(
      new NextRequest(`http://localhost/api/admin/scheduling/availability?workerId=${WORKER_OUT}`),
    );
    expect(getBadWorker.status).toBe(403);

    const putBadWorker = await availabilityPUT(
      new NextRequest("http://localhost/api/admin/scheduling/availability", {
        method: "PUT",
        body: JSON.stringify({ workerId: WORKER_OUT, maxHoursPerWeek: 40, days: [] }),
      }),
    );
    expect(putBadWorker.status).toBe(403);

    const keepBadShift = await availabilityPOST(
      new NextRequest("http://localhost/api/admin/scheduling/availability", {
        method: "POST",
        body: JSON.stringify({ action: "keep_assigned", shiftId: SHIFT_OUT }),
      }),
    );
    expect(keepBadShift.status).toBe(403);
  });

  it("scopes saved-views locations and clients on GET and POST", async () => {
    const getRes = await savedViewsGET();
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    expect(getBody.views[0].filters.locations).toEqual([FAC_A1]);
    expect(getBody.views[0].filters.clients).toEqual([CLIENT_A]);

    const postBad = await savedViewsPOST(
      new NextRequest("http://localhost/api/admin/scheduling/saved-views", {
        method: "POST",
        body: JSON.stringify({ name: "Other", filters: { locations: [FAC_B1] } }),
      }),
    );
    expect(postBad.status).toBe(403);
  });

  it("scopes credential-reviews GET and rejects out-of-scope POST decisions", async () => {
    const getRes = await credReviewsGET();
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).reviews.map((r: { id: string }) => r.id)).toEqual([ID_1]);

    const postBad = await credReviewsPOST(
      new NextRequest("http://localhost/api/admin/scheduling/credential-reviews", {
        method: "POST",
        body: JSON.stringify({ id: ID_2, decision: "approved" }),
      }),
    );
    expect(postBad.status).toBe(403);
  });

  it("fails closed on empty facilityIds when manager is scoped", async () => {
    state.managerScope = {
      isScoped: true,
      facilityIds: [],
      clientIds: [],
      facilityNames: [],
    };
    expect((await (await claimsGET()).json()).claims).toEqual([]);
    expect((await (await templatesGET()).json()).templates).toEqual([]);
    expect((await (await swapDropGET()).json())).toEqual({ swaps: [], drops: [] });
    expect((await (await credReviewsGET()).json()).reviews).toEqual([]);
    expect(
      (await timeOffPOST(
        new NextRequest("http://localhost/api/admin/scheduling/time-off", {
          method: "POST",
          body: JSON.stringify({ workerId: WORKER_IN, offType: "Vacation", startDate: "2026-12-30", endDate: "2026-12-30", allDay: true }),
        }),
      )).status,
    ).toBe(403);
  });
});
