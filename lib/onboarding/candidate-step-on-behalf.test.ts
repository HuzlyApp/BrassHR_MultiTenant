import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { stepRecordCompletedOnBehalf } from "./candidate-workflow-step-inspection";
import { workflowStepOwnershipCopy } from "./workflow-step-ownership-copy";

function fakeSupabase(rows: Array<Record<string, unknown>> | null, filters: Array<[string, unknown]> = []) {
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => {
      filters.push([column, value]);
      return chain;
    },
    order: () => chain,
    limit: async () => ({ data: rows, error: null }),
  };
  return { from: (table: string) => (table === "applicant_workflow_step_events" ? chain : null) } as unknown as SupabaseClient;
}

describe("stepRecordCompletedOnBehalf (BUG-444)", () => {
  it("treats an open step moved to completed by staff as completed on the candidate's behalf", async () => {
    const filters: Array<[string, unknown]> = [];
    await expect(
      stepRecordCompletedOnBehalf(fakeSupabase([{ from_status: "pending", to_status: "completed" }], filters), "tenant-a", "record-1")
    ).resolves.toBe(true);
    // Scoped to the tenant and the step record.
    expect(filters).toEqual(
      expect.arrayContaining([["tenant_id", "tenant-a"], ["step_record_id", "record-1"], ["action", "complete"]])
    );
  });

  it("keeps a recruiter verification of a submitted step as verified", async () => {
    await expect(
      stepRecordCompletedOnBehalf(fakeSupabase([{ from_status: "completed", to_status: "completed" }]), "tenant-a", "record-1")
    ).resolves.toBe(false);
  });

  it("is false when there is no staff completion event or the lookup fails", async () => {
    await expect(stepRecordCompletedOnBehalf(fakeSupabase([]), "tenant-a", "record-1")).resolves.toBe(false);
    const broken = { from: () => { throw new Error("offline"); } } as unknown as SupabaseClient;
    await expect(stepRecordCompletedOnBehalf(broken, "tenant-a", "record-1")).resolves.toBe(false);
  });

  it("then shows the on-behalf label instead of claiming a candidate submission", () => {
    const copy = workflowStepOwnershipCopy({ kind: "references", staffCanAct: false, candidateReview: "verified", completedOnBehalf: true });
    expect(copy.note).toBe("Completed by a recruiter on the candidate's behalf.");
  });
});
