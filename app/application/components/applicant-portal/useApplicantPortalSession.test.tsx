// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
const state = vi.hoisted(() => ({ pathname: "/application/home", router: { replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ usePathname: () => state.pathname, useRouter: () => state.router }));
vi.mock("@/lib/supabase-applicant-browser", () => ({ getPortalAuthAccessToken: async () => "applicant" }));
import { useApplicantPortalSession } from "./useApplicantPortalSession";
afterEach(() => vi.unstubAllGlobals());
it("keeps the verified portal session across navigation without refetching the session endpoint", async () => {
  const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ portalRole: "worker", applicant: { id: "person", tenantId: "tenant-a", name: "Jane" } }) }));
  vi.stubGlobal("fetch", fetcher);
  const { result, rerender } = renderHook(() => useApplicantPortalSession());
  await waitFor(() => expect(result.current.loading).toBe(false));
  state.pathname = "/application/home/schedule"; rerender();
  await waitFor(() => expect(result.current.session?.applicant.id).toBe("person"));
  expect(fetcher).toHaveBeenCalledTimes(1);
});
