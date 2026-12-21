// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import ScheduleMoreMenu, { placeMoreMenu } from "./ScheduleMoreMenu";

function rect(partial: Partial<DOMRect>): DOMRect {
  return {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: 0,
    right: 0,
    width: 0,
    height: 0,
    toJSON: () => ({}),
    ...partial,
  } as DOMRect;
}

describe("placeMoreMenu", () => {
  it("keeps the menu inside the viewport when the trigger sits on the right edge", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    const trigger = document.createElement("button");
    trigger.getBoundingClientRect = () => rect({ top: 72, bottom: 108, left: 1236, right: 1272, width: 36, height: 36 });

    const pos = placeMoreMenu(trigger, null);

    expect(pos.width).toBeLessThanOrEqual(1280 - 16);
    expect(pos.left).toBeGreaterThanOrEqual(8);
    expect(pos.left + pos.width).toBeLessThanOrEqual(1280 - 8);
    expect(pos.top).toBeGreaterThanOrEqual(8);
  });

  it("shrinks the menu instead of overflowing a narrow viewport", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 640 });
    const trigger = document.createElement("button");
    trigger.getBoundingClientRect = () => rect({ top: 48, bottom: 84, left: 276, right: 312, width: 36, height: 36 });

    const pos = placeMoreMenu(trigger, null);

    expect(pos.width).toBe(304);
    expect(pos.left).toBe(8);
    expect(pos.left + pos.width).toBe(312);
  });
});

describe("ScheduleMoreMenu", () => {
  it("renders the open menu with an explicit width that stays on screen", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1100 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 760 });
    render(
      <ScheduleMoreMenu
        openShiftsCount={2}
        isSmb={false}
        groupByDepartment={false}
        showCosts={false}
        selectMode={false}
        onAction={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
    const menu = screen.getByRole("menu", { name: "More schedule actions" });
    const left = Number.parseFloat(menu.style.left);
    const width = Number.parseFloat(menu.style.width);

    expect(width).toBeGreaterThan(0);
    expect(width).toBeLessThanOrEqual(1100 - 16);
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + width).toBeLessThanOrEqual(1100 - 8);
    expect(menu.style.width).not.toContain("100vw");
  });
});
