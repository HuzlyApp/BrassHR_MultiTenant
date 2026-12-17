// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { WorkersMetricsCards } from "./WorkersMetricsCards";
it("lists configured SMB departments even when no workers are assigned", () => {
  render(<WorkersMetricsCards isSmb counts={{ departments: 3, departmentBreakdown: [{ name: "Operations", count: 0 }, { name: "Finance", count: 0 }, { name: "Support", count: 0 }] }} />);
  expect(screen.getByRole("list", { name: "Workers by department" })).toBeInTheDocument();
  for (const name of ["Operations", "Finance", "Support"]) expect(screen.getByText(name + ": 0")).toBeInTheDocument();
  expect(screen.queryByText("No departments set yet")).not.toBeInTheDocument();
});
