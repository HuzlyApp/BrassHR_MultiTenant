// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkerResumeSubmittedSection } from "./WorkerResumeSubmittedSection";
const headers = vi.hoisted(() => vi.fn(async () => ({ Authorization: "Bearer test" })));
vi.mock("./ApplicantPortalProvider", () => ({ useApplicantPortal: () => ({ sessionReady: true, authHeaders: headers }) }));
vi.mock("@/app/admin_recruiter/components/BrandedFileTypeIcon", () => ({ default: () => null }));
vi.mock("@/app/components/BrandedSvgIcon", () => ({ default: () => null }));
afterEach(() => vi.unstubAllGlobals());
it.each([true, false])("keeps View but restricts mutation actions when the resume is read-only=%s", async readOnly => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ resumes: [{ id: "resume-a", originalFileName: "Resume.pdf", fileType: "pdf", fileSizeLabel: "1 KB", parsingStatus: "completed", uploadedAtLabel: "Recently", jobApplicationId: "application-a", jobTitle: "Nurse", uploadedByName: "QA", mutationUnavailableReason: readOnly ? "This application's resume is read-only because the position is closed." : null }], appliedJobs: [] }) })));
  render(<WorkerResumeSubmittedSection />);
  await screen.findByText("Nurse");
  expect(screen.getAllByRole("button", { name: /View/ }).length).toBeGreaterThan(0);
  if (readOnly) {
    expect(screen.getByText("Read only")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reupload/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
  } else {
    expect(screen.getAllByRole("button", { name: /Reupload/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: /Delete/ }).length).toBeGreaterThan(0);
  }
});
