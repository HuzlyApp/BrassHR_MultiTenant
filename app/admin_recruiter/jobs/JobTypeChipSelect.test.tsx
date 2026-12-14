// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useSeededTenantEdition: () => "smb" }));
import { JobTypeChipSelect } from "./JobTypeChipSelect";
it("offers SMB employment schedules without travel or local contract types", () => {
  render(<JobTypeChipSelect value="Full-time" onChange={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Full-time" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Fixed term" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Travel Contract" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Local Contract" })).not.toBeInTheDocument();
});
