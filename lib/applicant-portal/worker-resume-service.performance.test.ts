import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listWorkerResumesForApplicant } from "./worker-resume-service";
describe("resume metadata concurrency", () => {
  it("loads uploader metadata while job-title enrichment is pending and retains both results", async () => {
    let releaseTitles!: (value: unknown) => void;
    const titles = new Promise((resolve) => { releaseTitles = resolve; });
    const filters: Array<[string, string, unknown]> = [];
    const from = vi.fn((table: string) => {
      const query: Record<string, unknown> = {};
      query.select = () => query;
      query.is = () => query;
      query.eq = (column: string, value: unknown) => {
        filters.push([table, column, value]);
        return query;
      };
      query.in = () => Promise.resolve({ data: [{ id: "staff-1", first_name: "Alex", last_name: "Smith" }], error: null });
      query.order = () => table === "job_applications" ? titles : Promise.resolve({
        data: [{ id: "resume-1", original_file_name: "original.pdf", uploaded_at: "2026-12-14T00:00:00Z",
          job_application_id: "app-1", uploaded_by_user_id: "staff-1" }], error: null,
      });
      query.maybeSingle = async () => ({ data: { user_id: "user-1", first_name: "Jane", last_name: "Doe" }, error: null });
      return query;
    });
    const loading = listWorkerResumesForApplicant({ from } as unknown as SupabaseClient,
      "worker-1", "tenant-1", { includeUploaderPhotos: false });
    try {
      await vi.waitFor(() => expect(from).toHaveBeenCalledWith("users"));
    } finally {
      releaseTitles({ data: [{ id: "app-1", created_at: "2026-12-01T00:00:00Z",
        job_requisitions: { public_title: "Registered Nurse" } }], error: null });
    }
    const resumes = await loading;
    expect(resumes[0]).toMatchObject({ id: "resume-1", originalFileName: "original.pdf",
      jobTitle: "Registered Nurse", uploadedByName: "Alex Smith", uploadedByRoleLabel: "Admin",
      uploadedByPhotoUrl: null, jobApplicationId: "app-1" });
    for (const table of ["worker_resumes", "job_applications", "worker", "users"]) {
      expect(filters).toContainEqual([table, "tenant_id", "tenant-1"]);
    }
  });

});
