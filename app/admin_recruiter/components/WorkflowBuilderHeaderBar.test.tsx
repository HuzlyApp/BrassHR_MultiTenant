// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { useWorkflowBuilderHeaderChrome } from "./WorkflowBuilderHeaderBar";
vi.mock("./WorkflowDashboardHeaderContext", () => ({
  useOptionalWorkflowDashboardHeader: () => ({
    headerConfig: { title: "Nursing workflow", employmentType: "W2", onEmploymentTypeChange: vi.fn() },
  }),
}));
function Header() { return useWorkflowBuilderHeaderChrome().center; }
it("explains the EOR placement and payroll mapping without inventing an EOR payroll type (BUG-377)", () => {
  render(<Header />);
  expect(screen.getByLabelText("Workflow employment type")).toHaveValue("W2");
  const help = screen.getByLabelText("Employment type help");
  expect(help.closest("details")).toHaveTextContent("EOR is selected as the job's placement model");
  expect(screen.queryByRole("option", { name: "EOR", exact: true })).toBeNull();
});
