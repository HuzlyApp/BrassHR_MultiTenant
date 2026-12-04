// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DraftPublishToggle, useWorkflowBuilderHeaderChrome } from "./WorkflowBuilderHeaderBar";
vi.mock("./WorkflowDashboardHeaderContext", () => ({
  useOptionalWorkflowDashboardHeader: () => ({
    headerConfig: { title: "Nursing workflow", employmentType: "W2", onEmploymentTypeChange: vi.fn() },
  }),
}));
function Header() { return useWorkflowBuilderHeaderChrome().center; }
it("does not offer publishing as a first-time action for a published workflow", () => {
  const view = render(<DraftPublishToggle isDraft={false} onPublish={vi.fn()} />);
  expect(screen.getByLabelText("Published workflow")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
  view.rerender(<DraftPublishToggle isDraft onPublish={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled();
});
it("explains the EOR placement and payroll mapping without inventing an EOR payroll type (BUG-377)", () => {
  render(<Header />);
  expect(screen.getByLabelText("Workflow employment type")).toHaveValue("W2");
  const help = screen.getByLabelText("Employment type help");
  expect(help.closest("details")).toHaveTextContent("EOR is selected as the job's placement model");
  expect(screen.queryByRole("option", { name: "EOR", exact: true })).toBeNull();
});
