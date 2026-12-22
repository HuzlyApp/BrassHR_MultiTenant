// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DetailedTabs from "./DetailedTabs";
const detail = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin/staff-detail-fetch-cache", () => ({ fetchStaffDetailJson: detail, workerProfileApiUrl: (id: string) => id }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("renders applicant navigation without fetching hidden pipeline, checklist or workflow data", () => {
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  render(<DetailedTabs applicantId="candidate-a" activeTab="Resume" />);
  expect(screen.getByRole("navigation", { name: "Applicant sections" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Resume" })).toHaveAttribute("href", "/admin_recruiter/new/profile/resume/candidate-a");
  expect(fetcher).not.toHaveBeenCalled();
  expect(detail).not.toHaveBeenCalled();
});
