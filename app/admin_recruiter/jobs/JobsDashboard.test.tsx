// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { JobsDashboard } from "./JobsDashboard";
vi.mock("./JobsGridView", () => ({ JobsGridView: () => null, JOBS_GRID_INFINITE_PAGE_SIZE: 50 }));
vi.mock("./JobsAdvancedSearchBar", () => ({ JobsAdvancedSearchBar: () => null }));
vi.mock("@/app/components/BrandedSvgIcon", () => ({ default: () => null }));
vi.mock("@/app/admin_recruiter/components/MobileCollapsibleMetrics", () => ({ MobileCollapsibleMetrics: ({children}: {children: ReactNode}) => <div>{children}</div> }));
beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => Response.json({statuses:[]}))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const mount = (totalCandidateCount: number | null) => render(<JobsDashboard
  jobs={[{id:"job-a",status:"open",job_applications:[{count:99}]},{id:"job-b",status:"open",job_applications:[{count:99}]}] as never}
  loading={false} tenantSlug="zippycorp" hotJobIds={new Set()} selectedIds={new Set()}
  totalCandidateCount={totalCandidateCount} selectedPublishedCount={0} selectedArchivableCount={0}
  onToggleSelect={vi.fn()} onSelectAll={vi.fn()} onClearSelection={vi.fn()}
  onBulkUnpublish={vi.fn()} onBulkArchive={vi.fn()} onBulkDelete={vi.fn()}
  onExportCsv={vi.fn()} onExportXls={vi.fn()} onImportFromMsp={vi.fn()}
  onAddCandidate={vi.fn()} onImportCandidates={vi.fn()} onDelete={vi.fn()} onArchive={vi.fn()} onUnarchive={vi.fn()}
/>);
describe("BUG-050 dashboard applicant totals", () => {
  it("uses the shared Applicants list total rather than summing per-job application counts", () => {
    mount(33);
    expect(screen.getByRole("link",{name:"Total Applicants: 33"})).toHaveAttribute("href","/admin_recruiter/applications");
    expect(screen.queryByRole("link",{name:"Total Applicants: 198"})).not.toBeInTheDocument();
  });
  it("keeps a valid zero instead of substituting the job application sum", () => {
    mount(0);
    expect(screen.getByRole("link",{name:"Total Applicants: 0"})).toBeInTheDocument();
  });
  it.each([null,Number.NaN,-1])("does not present an unavailable count as a different population: %s", count => {
    mount(count);
    expect(screen.getByRole("link",{name:"Total Applicants: —"})).toBeInTheDocument();
  });
});
