import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { staffCanEditCandidateDocuments } from "./route";

function client(rows: Array<{ can_edit?: boolean }> | null, error: { message: string } | null = null) {
  const query = {
    select: () => query,
    eq: () => query,
    in: async () => ({ data: rows, error }),
  };
  return { from: () => query } as unknown as SupabaseClient;
}

describe("candidate document edit permission", () => {
  it("allows administrators and roles with Hiring or People edit", async () => {
    expect(await staffCanEditCandidateDocuments(client([]), "tenant", "admin", false)).toBe(true);
    expect(await staffCanEditCandidateDocuments(client([]), "tenant", "recruiter", true)).toBe(true);
    expect(
      await staffCanEditCandidateDocuments(client([{ can_edit: true }]), "tenant", "recruiter", false)
    ).toBe(true);
  });

  it("denies a recruiter whose Hiring and People edit grants are off", async () => {
    expect(
      await staffCanEditCandidateDocuments(client([{ can_edit: false }]), "tenant", "recruiter", false)
    ).toBe(false);
    expect(await staffCanEditCandidateDocuments(client(null, { message: "unavailable" }), "tenant", "recruiter", false)).toBe(false);
  });
});
