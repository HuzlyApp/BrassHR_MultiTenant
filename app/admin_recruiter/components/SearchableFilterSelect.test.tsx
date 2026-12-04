/** @vitest-environment happy-dom */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SearchableFilterSelect } from "./SearchableFilterSelect";

describe("SearchableFilterSelect", () => {
  it("filters options by search and selects a match", () => {
    const onChange = vi.fn();
    render(
      <SearchableFilterSelect
        label="Jobs"
        value=""
        onChange={onChange}
        placeholder="All Jobs"
        searchPlaceholder="Search jobs…"
        options={[
          { value: "1", label: "Registered Nurse - ICU" },
          { value: "2", label: "AI Engineer - Clean" },
          { value: "3", label: "Cursor QA Nurse" },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Jobs" }));
    const search = screen.getByPlaceholderText("Search jobs…");
    fireEvent.change(search, { target: { value: "nurse" } });

    expect(screen.getByRole("option", { name: "Registered Nurse - ICU" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Cursor QA Nurse" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "AI Engineer - Clean" })).toBeNull();

    fireEvent.click(screen.getByRole("option", { name: "Cursor QA Nurse" }));
    expect(onChange).toHaveBeenCalledWith("3");
  });
});
