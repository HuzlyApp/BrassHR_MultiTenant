import { beforeEach, describe, expect, it, vi } from "vitest";
import { prepareAdminCandidateUpload, readAdminCandidateUpload, CANDIDATE_RESUME_MAX_BYTES } from "./admin-candidate-upload";

const mocks = vi.hoisted(() => ({ signed: vi.fn(), size: vi.fn() }));
vi.mock("./signed-resume-upload", () => ({
  createResumeSignedUpload: mocks.signed, readResumeObjectSize: mocks.size,
}));
const file = { name: "resume.pdf", type: "application/pdf", size: CANDIDATE_RESUME_MAX_BYTES };
beforeEach(() => { vi.clearAllMocks(); });

describe("candidate resume direct upload", () => {
  it.each([4.9, 5])("accepts %s MB including the exact limit", async size => {
    mocks.signed.mockResolvedValue({ uploadUrl: "signed", objectPath: "path" });
    await expect(prepareAdminCandidateUpload({} as never, "tenant-a", "staff-a", { ...file, size: Math.floor(size * 1024 * 1024) })).resolves.toBeDefined();
    expect(mocks.signed).toHaveBeenCalledWith({}, expect.stringMatching(/^admin-candidate-uploads\/tenant-a\/staff-a\//));
  });
  it.each([CANDIDATE_RESUME_MAX_BYTES + 1, Math.floor(5.1 * 1024 * 1024), 0])("rejects invalid size %s before signing", async size => {
    await expect(prepareAdminCandidateUpload({} as never, "tenant-a", "staff-a", { ...file, size })).rejects.toThrow();
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it.each(["admin-candidate-uploads/tenant-b/staff-a/file.pdf", "admin-candidate-uploads/tenant-a/staff-b/file.pdf", "admin-candidate-uploads/tenant-a/staff-a/../file.pdf"])("rejects unowned or traversed paths: %s", async path => {
    await expect(readAdminCandidateUpload({} as never, "tenant-a", "staff-a", path)).rejects.toThrow("Invalid resume upload");
    expect(mocks.size).not.toHaveBeenCalled();
  });
  it("checks the stored size before downloading", async () => {
    mocks.size.mockResolvedValue(CANDIDATE_RESUME_MAX_BYTES + 1);
    await expect(readAdminCandidateUpload({} as never, "tenant-a", "staff-a", "admin-candidate-uploads/tenant-a/staff-a/file.pdf")).rejects.toThrow("5 MB");
  });
  it("reads an exactly 5 MB stored file for the existing parser", async () => {
    mocks.size.mockResolvedValue(CANDIDATE_RESUME_MAX_BYTES);
    const stored = new Uint8Array(CANDIDATE_RESUME_MAX_BYTES);
    stored.set(new TextEncoder().encode("%PDF-1.7"));
    const data = new Blob([stored]);
    const download = vi.fn().mockResolvedValue({ data, error: null });
    const db = { storage: { from: vi.fn(() => ({ download })) } };
    const result = await readAdminCandidateUpload(db as never, "tenant-a", "staff-a", "admin-candidate-uploads/tenant-a/staff-a/file.pdf");
    expect(result.size).toBe(CANDIDATE_RESUME_MAX_BYTES);
    expect(result.name).toBe("file.pdf");
  });
});
