// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ApplicationMatchStatusBadge } from "./ApplicationMatchStatusBadge";
it("distinguishes unassessed, preliminary low fit, and Deep Match results", () => {
  const view = render(<ApplicationMatchStatusBadge band={null} deep={false} />);
  expect(screen.getByText("Not assessed")).toBeInTheDocument();
  view.rerender(<ApplicationMatchStatusBadge band="low" deep={false} />);
  expect(screen.getByText("LOW MATCH")).toBeInTheDocument();
  expect(screen.getByText("Preliminary")).toBeInTheDocument();
  expect(screen.getByTitle(/Deep Match has not been run/)).toBeInTheDocument();
  view.rerender(<ApplicationMatchStatusBadge band="strong" deep />);
  expect(screen.getByText("Deep Match")).toBeInTheDocument();
});
