// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderListCell } from "./render-list-cell";
import type { CandidateRow } from "./types";
it("formats an unformatted candidate phone consistently with the profile", () => {
  render(<>{renderListCell("contact", { id: "candidate", name: "QA", email: "", phone: "5125550114" } as CandidateRow, () => "")}</>);
  expect(screen.getByText("(512) 555-0114")).toBeInTheDocument();
});
