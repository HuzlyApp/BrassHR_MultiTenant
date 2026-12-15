import { describe, expect, it, vi } from "vitest";
import {
  assertSmbApprovedForLocationSchedule,
  SmbLocationScheduleGateError,
} from "@/lib/scheduling/smb-location-gate";

function mockSupabase(params: {
  byWorkerId?: Array<{ id: string; candidate_id: string | null }>;
  byCandidateId?: Array<{ id: string; candidate_id: string | null }>;
}) {
  return {
    from: vi.fn((table: string) => {
      if (table !== "workers") throw new Error(`Unexpected table ${table}`);
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              is: () => ({
                in: (col: string) =>
                  Promise.resolve({
                    data:
                      col === "id"
                        ? (params.byWorkerId ?? [])
                        : (params.byCandidateId ?? []),
                    error: null,
                  }),
              }),
            }),
          }),
        }),
      };
    }),
  } as never;
}

describe("assertSmbApprovedForLocationSchedule", () => {
  it("allows unapproved candidates in Staffing tenants without querying workers", async () => {
    const sb = mockSupabase({});
    await expect(
      assertSmbApprovedForLocationSchedule(sb, "tenant-staffing", ["cand-1"], {
        knownSmb: false,
      })
    ).resolves.toBeUndefined();
    expect((sb as { from: ReturnType<typeof vi.fn> }).from).not.toHaveBeenCalled();
  });

  it("blocks unapproved candidates in SMB tenants with SmbLocationScheduleGateError (409)", async () => {
    const sb = mockSupabase({ byWorkerId: [], byCandidateId: [] });
    await expect(
      assertSmbApprovedForLocationSchedule(sb, "tenant-smb", ["cand-unapproved"], {
        knownSmb: true,
      })
    ).rejects.toBeInstanceOf(SmbLocationScheduleGateError);
  });

  it("allows converted active employees matched by worker id or candidate id in SMB", async () => {
    const sb = mockSupabase({
      byWorkerId: [{ id: "emp-1", candidate_id: "cand-1" }],
      byCandidateId: [],
    });
    await expect(
      assertSmbApprovedForLocationSchedule(sb, "tenant-smb", ["emp-1", "cand-1"], {
        knownSmb: true,
      })
    ).resolves.toBeUndefined();
  });
});
