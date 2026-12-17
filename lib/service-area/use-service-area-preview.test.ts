// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useServiceAreaPreview } from "./use-service-area-preview";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useServiceAreaPreview", () => {
  it("enters loading immediately and clears stale blocked messages before the debounce resolves", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          allowed: false,
          reasonCode: "STATE_NOT_ENABLED",
          messageKey: "location_not_enabled",
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          allowed: true,
          reasonCode: "OK",
          messageKey: "ok",
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const { result, rerender } = renderHook(
      ({ loc }) => useServiceAreaPreview(loc, "attach_candidate"),
      {
        initialProps: {
          loc: { city: "Birmingham", state: "AL", locationType: "onsite" as const },
        },
      }
    );

    // Immediately loading before debounce expires, with no premature blocked message
    expect(result.current.loading).toBe(true);
    expect(result.current.message).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.allowed).toBe(false);
    expect(result.current.message).toBeTruthy();

    // Switching to an allowed location immediately clears the stale message and marks loading
    rerender({
      loc: { city: "Austin", state: "TX", locationType: "onsite" as const },
    });
    expect(result.current.loading).toBe(true);
    expect(result.current.message).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.allowed).toBe(true);
    expect(result.current.message).toBeNull();
  });
});
