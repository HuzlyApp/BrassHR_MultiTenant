// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import OnboardingConfigProvider from "./OnboardingConfigProvider";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), fetch: vi.fn(), query: "", pathname: "/application/add-resume" }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname, useSearchParams: () => new URLSearchParams(mocks.query) }));
vi.mock("@/lib/onboarding/applicant-auth-headers", () => ({ applicantAuthHeaders: mocks.auth }));
vi.mock("@/lib/api/safe-fetch-json", () => ({ safeFetchJson: mocks.fetch }));
vi.mock("@/lib/tenant/client-onboarding-slug", () => ({ resolveClientOnboardingTenantSlug: () => "zippycorp" }));
vi.mock("@/lib/tenant/with-tenant", () => ({ currentApplicationJobToken: () => null, rememberApplicationJobToken: vi.fn() }));
vi.mock("@/lib/onboarding/onboarding-preview-storage", () => ({ readOnboardingPreview: () => null }));
vi.mock("@/lib/onboarding/applicant-session-context", () => ({ useApplicantSession: () => ({ sessionReady: false, sessionLoading: true }) }));

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear();
  mocks.query = "tenant=zippycorp&applicationId=owned-application&job_token=11111111-1111-4111-8111-111111111111";
  mocks.auth.mockResolvedValue({ applicantId: "signed-in-candidate", headers: { Authorization: "Bearer applicant-token" } });
  mocks.fetch.mockResolvedValue({ ok: false, status: 404, error: "Unavailable", data: { error: "Unavailable" } });
});
afterEach(cleanup);
const mount = () => render(<OnboardingConfigProvider><span>Onboarding</span></OnboardingConfigProvider>);

describe("BUG-348 applicant workflow configuration authentication", () => {
  it("uses the signed-in candidate instead of a stale anonymous local ID", async () => {
    localStorage.setItem("applicantId", "stale-anonymous-id");
    mount();
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
    const [href, init] = mocks.fetch.mock.calls[0];
    const query = new URL(href, "https://qa.invalid").searchParams;
    expect(query.get("applicantId")).toBe("signed-in-candidate");
    expect(query.get("applicationId")).toBe("owned-application");
    expect(query.get("job_token")).toBe("11111111-1111-4111-8111-111111111111");
    expect(init.headers).toEqual({ Authorization: "Bearer applicant-token" });
  });
  it("waits for the applicant cookie refresh before loading a job workflow", async () => {
    let finish!: (value: { applicantId: string; headers: Record<string, string> }) => void;
    mocks.auth.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    mount();
    await waitFor(() => expect(mocks.auth).toHaveBeenCalled());
    expect(mocks.fetch).not.toHaveBeenCalled();
    finish({ applicantId: "owner", headers: { Authorization: "Bearer owner-token" } });
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
  });
  it("keeps new public applications accessible without an applicant identity", async () => {
    mocks.auth.mockResolvedValue({ applicantId: null, headers: {} });
    mount();
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
    const query = new URL(mocks.fetch.mock.calls[0][0], "https://qa.invalid").searchParams;
    expect(query.has("applicantId")).toBe(false);
    expect(query.has("job_token")).toBe(true);
  });
  it("does not borrow a live applicant session for a draft preview", async () => {
    mocks.query = "tenant=zippycorp&preview=draft";
    mount();
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
    expect(mocks.fetch.mock.calls[0][0]).toContain("/api/onboarding/preview-config?");
    expect(mocks.auth).not.toHaveBeenCalled();
  });
});
