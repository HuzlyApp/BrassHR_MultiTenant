import { afterEach, describe, expect, it, vi } from "vitest";
import { adminHeaderRefetchInterval, ADMIN_HEADER_POLL_MS, fetchAdminHeaderData } from "@/lib/admin/hooks/use-admin-header-data";
vi.mock("@/lib/staff-auth-headers", () => ({staffFetchInit: async () => ({credentials: "include"})}));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("ends a stalled role request instead of leaving the header loading indefinitely", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn((_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new DOMException("Timed out", "AbortError")));
  })));
  const result = expect(fetchAdminHeaderData()).rejects.toMatchObject({name: "AbortError"});
  await vi.advanceTimersByTimeAsync(8_000);
  await result;
  expect(vi.getTimerCount()).toBe(0);
});

it("cancels the role request when its query is cancelled", async () => {
  const controller = new AbortController();
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => { expect(init.signal.aborted).toBe(true); throw new DOMException("Cancelled", "AbortError"); }));
  controller.abort();
  await expect(fetchAdminHeaderData(controller.signal)).rejects.toMatchObject({name: "AbortError"});
});

describe("adminHeaderRefetchInterval", () => {
  it("polls every 30s while the tab is visible", () => {
    expect(adminHeaderRefetchInterval("visible")).toBe(ADMIN_HEADER_POLL_MS);
  });

  it("does not poll while the tab is hidden", () => {
    expect(adminHeaderRefetchInterval("hidden")).toBe(false);
  });
});
