// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AssessmentSettingsPanel from "./AssessmentSettingsPanel";
import { createDefaultSkillAssessmentCatalog } from "@/lib/skill-assessment/defaults";
const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("./AssessmentPreviewModal", () => ({ default: () => null }));
beforeEach(() => {
  mocks.fetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ canManage: true, settings: { draft: createDefaultSkillAssessmentCatalog() }, professions: [] }) });
  vi.stubGlobal("fetch", mocks.fetch);
});
describe("passing score editing", () => {
  it("keeps a negative draft visible and blocks saving until corrected", async () => {
    const user = userEvent.setup();
    render(<AssessmentSettingsPanel />);
    const input = await screen.findByLabelText(/Passing score/);
    await user.clear(input);
    await user.type(input, "-5");
    expect(input).toHaveValue("-5");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: "Save Draft" })).toBeDisabled();
    fireEvent.blur(input);
    expect(input).toHaveValue("-5");
    expect(screen.getByRole("button", { name: "Save Draft" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "70" } });
    expect(screen.getByRole("button", { name: "Save Draft" })).toBeEnabled();
  });
  it("clears an invalid score draft when Cancel restores saved settings", async () => {
    render(<AssessmentSettingsPanel />);
    const input = await screen.findByLabelText(/Passing score/);
    const savedValue = (input as HTMLInputElement).value;
    fireEvent.change(input, { target: { value: "invalid" } });
    expect(screen.getByRole("button", { name: "Save Draft" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(input).toHaveValue(savedValue);
    expect(screen.getByRole("button", { name: "Save Draft" })).toBeEnabled();
  });

  it.each(["150", "abc", "2.5"])("keeps invalid passing score %s visible after blur", async (raw) => {
    render(<AssessmentSettingsPanel />);
    const input = await screen.findByLabelText(/Passing score/);
    fireEvent.change(input, { target: { value: raw } }); fireEvent.blur(input);
    expect(input).toHaveValue(raw);
    expect(screen.getByRole("button", { name: "Publish Changes" })).toBeDisabled();
  });
  it.each(["0", "2.5", "99999", "-3"])("blocks invalid points %s without silently coercing them", async (raw) => {
    render(<AssessmentSettingsPanel />);
    const input = await screen.findByLabelText(/Points per question/);
    fireEvent.change(input, { target: { value: raw } }); fireEvent.blur(input);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: "Save Draft" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Publish Changes" })).toBeDisabled();
  });
});
