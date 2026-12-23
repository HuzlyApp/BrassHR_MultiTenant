// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ pathname: "/clients", record: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));
vi.mock("@/lib/caching/client-metrics", () => ({
  recordClientNavigation: mocks.record,
}));
import NavigationPerformance from "./NavigationPerformance";

afterEach(() => {
  vi.unstubAllGlobals();
  mocks.record.mockReset();
});

it("records a navigation after the destination commits, without storing the URL", () => {
  mocks.pathname = "/clients";
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  const view = render(
    <>
      <NavigationPerformance />
      <a href="/facilities" onClick={(event) => event.preventDefault()}>
        Facilities
      </a>
    </>,
  );
  fireEvent.click(view.getByText("Facilities"));
  expect(mocks.record).not.toHaveBeenCalled();
  mocks.pathname = "/facilities";
  view.rerender(<NavigationPerformance />);
  act(() => frames.forEach((callback) => callback(performance.now())));
  expect(mocks.record).toHaveBeenCalledWith(expect.any(Number));
});
