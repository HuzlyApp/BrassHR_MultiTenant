// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MatchProgressionStepper } from "./MatchProgressionStepper";

describe("MatchProgressionStepper (BUG-148)", () => {
  it("keeps the snap scroller below lg and the desktop track at lg+", () => {
    const { container } = render(
      <MatchProgressionStepper
        viewedIndex={0}
        unlockedIndex={0}
        canAdvance={false}
        onSelect={vi.fn()}
      />
    );

    expect(container.querySelector(".lg\\:hidden")).toBeTruthy();
    expect(container.querySelector(".hidden.lg\\:block")).toBeTruthy();
    expect(container.querySelector(".md\\:hidden")).toBeNull();
    expect(container.querySelector(".md\\:block")).toBeNull();
  });
});
