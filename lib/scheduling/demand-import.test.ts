import { describe, expect, it, vi } from "vitest";
import {
  applyDemandImport,
  computeDemandNeededHeadcount,
  parseDemandCsv,
} from "@/lib/scheduling/demand-import";
import { SchedulingError } from "@/lib/scheduling/v1-contract";

describe("parseDemandCsv & computeDemandNeededHeadcount", () => {
  it("computes headcount using ceiling of census / unitsPerPerson", () => {
    expect(computeDemandNeededHeadcount(48, 15)).toBe(4);
    expect(computeDemandNeededHeadcount(60, 15)).toBe(4);
    expect(computeDemandNeededHeadcount(75, 15)).toBe(5);
    expect(computeDemandNeededHeadcount(5, 1)).toBe(5);
  });

  it("parses header + valid rows + optional position and collects line errors", () => {
    const res = parseDemandCsv(
      [
        "date,location,count,position",
        "2026-12-14,Raleigh Memorial,60,RN",
        "2026-12-15,\"Raleigh, North\",45",
        "bad-date,Raleigh Memorial,30",
        "2026-12-16,Raleigh Memorial,0",
      ].join("\n"),
    );

    expect(res.rows).toEqual([
      { lineNumber: 2, workDate: "2026-12-14", locationQuery: "Raleigh Memorial", count: 60, positionTitle: "RN" },
      { lineNumber: 3, workDate: "2026-12-15", locationQuery: "Raleigh, North", count: 45, positionTitle: null },
    ]);
    expect(res.errors).toHaveLength(2);
    expect(res.errors[0].lineNumber).toBe(4);
    expect(res.errors[1].lineNumber).toBe(5);
  });
});

function createDemandSupabaseStub(options?: {
  facilities?: Array<{ id: string; name: string }>;
  existing?: Array<{ id: string; facility_id: string; department_id: string | null; work_date: string; title: string }>;
}) {
  const inserted: Array<Record<string, unknown>> = [];
  const facilities = options?.facilities ?? [{ id: "fac-1", name: "Raleigh Memorial" }];
  const existing = options?.existing ?? [];
  let seq = 0;

  const client = {
    from(table: string) {
      if (table === "facility") {
        return {
          select: () => ({
            eq: () => ({
              then: undefined,
              eq: () => ({
                maybeSingle: async () => ({ data: { id: "fac-1", name: "Raleigh Memorial", timezone: "America/New_York" }, error: null }),
              }),
              // list query awaits after single .eq("tenant_id", ...)
              [Symbol.toStringTag]: "Promise",
            }),
          }),
        };
      }
      return {};
    },
  };
  void client;

  const makeResult = <T,>(data: T) => ({ data, error: null });

  const db = {
    inserted,
    from(table: string) {
      if (table === "facility") {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: (_col: string, val: string) => {
            if (_col === "id") {
              const found = facilities.find((f) => f.id === val) ?? null;
              return {
                maybeSingle: async () => makeResult(found ? { ...found, timezone: "America/New_York" } : null),
              };
            }
            return chain;
          },
          then: (resolve: (val: unknown) => void) => resolve(makeResult(facilities)),
        };
        return chain;
      }
      if (table === "facility_departments") {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          then: (resolve: (val: unknown) => void) =>
            resolve(
              makeResult([
                { id: "fd-1", facility_id: "fac-1", department_id: "dep-1", positions: ["RN", "CNA"] },
              ]),
            ),
        };
        return chain;
      }
      if (table === "departments") {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => makeResult({ id: "dep-1", name: "ICU" }),
          then: (resolve: (val: unknown) => void) => resolve(makeResult([{ id: "dep-1", name: "ICU" }])),
        };
        return chain;
      }
      if (table === "employee_schedule_shifts") {
        return {
          select: () => {
            const chain: Record<string, unknown> = {
              eq: () => chain,
              gte: () => chain,
              lte: () => chain,
              is: () => chain,
              then: (resolve: (val: unknown) => void) => resolve(makeResult(existing)),
            };
            return chain;
          },
          insert: (row: Record<string, unknown>) => {
            seq += 1;
            const created = {
              ...row,
              id: `shift-${seq}`,
              tags: row.tags ?? [],
              tasks: row.tasks ?? [],
              repeat_days: row.repeat_days ?? [],
            };
            inserted.push(created);
            return {
              select: () => ({
                single: async () => makeResult(created),
              }),
            };
          },
        };
      }
      if (table === "schedule_changes") {
        return {
          insert: vi.fn().mockResolvedValue({ error: null }),
        };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => makeResult(null) }) }),
      };
    },
  };
  return db;
}

describe("applyDemandImport", () => {
  it("creates only the shortfall open shifts when existing shifts partially cover demand", async () => {
    const db = createDemandSupabaseStub({
      existing: [
        { id: "e1", facility_id: "fac-1", department_id: "dep-1", work_date: "2026-12-14", title: "RN" },
        { id: "e2", facility_id: "fac-1", department_id: "dep-1", work_date: "2026-12-14", title: "RN" },
      ],
    });

    const result = await applyDemandImport(db as never, "tenant-1", "user-1", {
      csv: "2026-12-14,Raleigh Memorial,60",
      unitsPerPerson: 15,
    });

    expect(result.createdCount).toBe(2); // 60/15 = 4 needed, 2 existing -> 2 created
    expect(result.createdShiftIds).toEqual(["shift-1", "shift-2"]);
    expect(result.lines[0]).toMatchObject({
      workDate: "2026-12-14",
      facilityName: "Raleigh Memorial",
      positionTitle: "RN",
      needed: 4,
      existing: 2,
      added: 2,
    });
    expect(db.inserted).toHaveLength(2);
    expect(db.inserted[0].worker_id).toBeNull();
    expect(db.inserted[0].status).toBe("open");
  });

  it("rejects out-of-scope facilities for scoped managers", async () => {
    const db = createDemandSupabaseStub({
      facilities: [{ id: "fac-2", name: "Other Campus" }],
    });

    await expect(
      applyDemandImport(
        db as never,
        "tenant-1",
        "user-1",
        { csv: "2026-12-14,Other Campus,30", unitsPerPerson: 15 },
        { isScoped: true, facilityIds: ["fac-1"], clientIds: [], facilityNames: [] },
      ),
    ).rejects.toThrow(SchedulingError);
  });
});
