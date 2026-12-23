import { describe, expect, it } from "vitest";
import type {
  EmployeeScheduleEmployee,
  EmployeeScheduleShift,
  PositionRequiredCredential,
} from "./employee-schedule";
import { evaluateWorkerEligibilityForShift } from "./eligibility-service";
import { rankWorkersForShift } from "./schedule-match";
import { buildCoverageGroups, computeScheduleAttentionItems } from "./schedule-coverage";
import {
  listSavedScheduleViews,
  normalizeScheduleFilterState,
  upsertSavedScheduleView,
} from "./saved-views-service";

function makeEmployee(overrides: Partial<EmployeeScheduleEmployee> = {}): EmployeeScheduleEmployee {
  return {
    id: "w-1",
    name: "Keisha Brooks",
    jobRole: "RN",
    jobId: null,
    reliabilityScore: 95,
    attendanceScore: 95,
    maxHoursPerWeek: 40,
    ...overrides,
  };
}

function makeShift(overrides: Partial<EmployeeScheduleShift> = {}): EmployeeScheduleShift {
  return {
    id: "shift-1",
    workerId: "",
    workDate: new Date().toISOString().slice(0, 10),
    startTime: "07:00:00",
    endTime: "15:00:00",
    title: "RN",
    facilityId: "fac-1",
    facility: "Garner Care Center",
    departmentId: "dept-1",
    department: "ICU",
    ratePerHour: 45,
    notes: null,
    status: "open",
    ...overrides,
  };
}

describe("scheduling eligibility: qualifications & required credentials", () => {
  const reqCreds: PositionRequiredCredential[] = [
    {
      id: "rule-1",
      facilityId: null,
      positionTitle: "RN",
      credentialName: "BLS Certification",
      isMandatory: true,
    },
    {
      id: "rule-2",
      facilityId: "fac-1",
      positionTitle: "RN",
      credentialName: "RN License",
      isMandatory: true,
    },
  ];

  it("marks Staffing client-cleared + credentialed workers eligible while blocking missing credentials", () => {
    const shift = makeShift();
    const clearedAndVerified = makeEmployee({
      id: "w-cleared",
      name: "Keisha Brooks",
      qualifications: {
        clearedClientIds: ["client-1"],
        pendingClientIds: [],
        revokedClientIds: [],
        clearedFacilityIds: [],
        pendingFacilityIds: [],
        revokedFacilityIds: [],
      },
      credentials: {
        approvedNames: ["BLS Certification", "RN License"],
        pendingNames: [],
        expiredNames: [],
      },
    });
    const missingCreds = makeEmployee({
      id: "w-nocred",
      name: "Devon Brooks",
      qualifications: {
        clearedClientIds: ["client-1"],
        pendingClientIds: [],
        revokedClientIds: [],
        clearedFacilityIds: [],
        pendingFacilityIds: [],
        revokedFacilityIds: [],
      },
      credentials: {
        approvedNames: ["BLS Certification"],
        pendingNames: [],
        expiredNames: ["RN License"],
      },
    });
    const notCleared = makeEmployee({
      id: "w-notcleared",
      name: "Tom Whitaker",
      qualifications: {
        clearedClientIds: [],
        pendingClientIds: [],
        revokedClientIds: [],
        clearedFacilityIds: [],
        pendingFacilityIds: [],
        revokedFacilityIds: [],
      },
      credentials: {
        approvedNames: ["BLS Certification", "RN License"],
        pendingNames: [],
        expiredNames: [],
      },
    });

    const ranked = rankWorkersForShift({
      shift,
      employees: [notCleared, missingCreds, clearedAndVerified],
      shifts: [shift],
      offRecords: [],
      isSmb: false,
      facilityClientId: "client-1",
      requiredCredentials: reqCreds,
    });

    expect(ranked[0].employee.id).toBe("w-cleared");
    expect(ranked[0].eligibleToNotify).toBe(true);
    expect(ranked[0].credentialOk).toBe(true);
    expect(ranked[0].qualificationOk).toBe(true);

    const noCredMatch = ranked.find((r) => r.employee.id === "w-nocred")!;
    expect(noCredMatch.credentialOk).toBe(false);
    expect(noCredMatch.expiredCredentials).toContain("RN License");
    expect(noCredMatch.requiresOverride).toBe(true);
    expect(noCredMatch.eligibleToNotify).toBe(false);

    const notClearedMatch = ranked.find((r) => r.employee.id === "w-notcleared")!;
    expect(notClearedMatch.qualificationStatus).toBe("missing");
    expect(notClearedMatch.qualificationOk).toBe(false);
    expect(notClearedMatch.requiresOverride).toBe(true);
  });

  it("checks SMB location training against facilityId", () => {
    const evalTrained = evaluateWorkerEligibilityForShift({
      employee: makeEmployee({
        qualifications: {
          clearedClientIds: [],
          pendingClientIds: [],
          revokedClientIds: [],
          clearedFacilityIds: ["fac-1"],
          pendingFacilityIds: [],
          revokedFacilityIds: [],
        },
      }),
      shift: makeShift({ facilityId: "fac-1" }),
      isSmb: true,
      configuredTargetHasClearances: true,
    });
    expect(evalTrained.qualificationStatus).toBe("cleared");
    expect(evalTrained.qualificationOk).toBe(true);

    const evalRevoked = evaluateWorkerEligibilityForShift({
      employee: makeEmployee({
        qualifications: {
          clearedClientIds: [],
          pendingClientIds: [],
          revokedClientIds: [],
          clearedFacilityIds: [],
          pendingFacilityIds: [],
          revokedFacilityIds: ["fac-1"],
        },
      }),
      shift: makeShift({ facilityId: "fac-1" }),
      isSmb: true,
      configuredTargetHasClearances: true,
    });
    expect(evalRevoked.qualificationStatus).toBe("revoked");
    expect(evalRevoked.qualificationOk).toBe(false);
  });
});

describe("schedule coverage & attention with claims and facility_departments", () => {
  it("adds unpopulated configured facility_departments position rows into coverage groups", () => {
    const groups = buildCoverageGroups({
      shifts: [],
      facilities: [{ id: "fac-1", name: "Garner Care Center", clientId: null }],
      clients: [],
      groupByClient: false,
      groupByDepartment: true,
      facilityDepartments: [
        {
          id: "fd-1",
          facilityId: "fac-1",
          departmentId: "dept-1",
          departmentName: "ICU",
          positions: ["RN", "CNA"],
        },
      ],
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].locations[0].departments[0].name).toBe("ICU");
    expect(groups[0].locations[0].departments[0].rows.map((r) => r.position)).toEqual(["CNA", "RN"]);
  });

  it("emits claim attention items when an open shift has pending worker claims", () => {
    const shift = makeShift({
      pendingClaims: [
        {
          id: "claim-1",
          openShiftId: "os-1",
          shiftId: "shift-1",
          workerId: "w-1",
          workerName: "Keisha Brooks",
          status: "pending",
          note: "Available all day",
          decisionNote: null,
          decidedAt: null,
          createdAt: new Date().toISOString(),
        },
      ],
    });
    const items = computeScheduleAttentionItems({
      shifts: [shift],
      employees: [makeEmployee()],
    });
    const claimItem = items.find((i) => i.category === "claim");
    expect(claimItem).toBeDefined();
    expect(claimItem?.primaryAction).toBe("approve");
    expect(claimItem?.workerName).toBe("Keisha Brooks");
  });
});

describe("saved-views-service", () => {
  it("normalizes filters safely and falls back gracefully when table is missing", async () => {
    expect(
      normalizeScheduleFilterState({
        clients: ["c-1", "c-1", "  "],
        locations: 42,
        tags: ["Night differential"],
      }),
    ).toEqual({
      clients: ["c-1"],
      locations: [],
      departments: [],
      positions: [],
      tags: ["Night differential"],
    });

    const missingClient = {
      from: () => {
        const proxy = new Proxy(
          {},
          {
            get: (_, prop) => {
              if (prop === "then") {
                return (resolve: (val: unknown) => unknown) =>
                  Promise.resolve({
                    data: null,
                    error: { code: "PGRST205", message: "Could not find the table 'public.schedule_saved_views'" },
                  }).then(resolve);
              }
              return () => proxy;
            },
          },
        );
        return proxy;
      },
    } as never;

    const listResult = await listSavedScheduleViews(missingClient, "tenant-a", "user-1");
    expect(listResult).toEqual({ views: [], persisted: false });

    const saveResult = await upsertSavedScheduleView(missingClient, "tenant-a", "user-1", {
      name: "Night ICU",
      filters: { clients: [], locations: [], departments: [], positions: [], tags: ["Night differential"] },
      gaps: true,
      range: "week",
    });
    expect(saveResult).toEqual({ view: null, persisted: false });
  });
});
