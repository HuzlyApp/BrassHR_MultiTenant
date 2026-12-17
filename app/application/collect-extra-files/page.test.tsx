// @vitest-environment happy-dom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import Page from "./page";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), skip: vi.fn(), loading: false }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("tenant=acme") }));
vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({ useTenantBranding: () => ({ primaryColor: "#123456" }) }));
vi.mock("@/lib/tenant/tenant-branding", () => ({ brandingToCssVars: () => ({}), hexToRgba: () => "transparent" }));
vi.mock("@/app/components/OnboardingLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/app/components/OnboardingStepper", () => ({ default: () => null }));
vi.mock("@/app/components/BrandedSvgIcon", () => ({ default: () => null }));
vi.mock("@/app/components/BrandedUploadIcon", () => ({ default: () => null }));
vi.mock("@/app/components/onboarding/OnboardingConfigProvider", () => ({ useOnboardingConfigOptional: () => ({ loading: mocks.loading, config: { steps: [] } }) }));
vi.mock("@/lib/onboarding/use-onboarding-step-nav", () => ({ useOnboardingStepNav: () => ({ goNext: vi.fn() }) }));
vi.mock("@/lib/onboarding/upload-required-file-client", () => ({ resolveApplicantId: async () => "owned-applicant", uploadRequiredOnboardingFile: vi.fn() }));
vi.mock("@/lib/onboarding/use-mark-step-in-progress-if-pending", () => ({ useMarkStepInProgressIfPending: () => {}, persistStepProgress: vi.fn() }));
vi.mock("@/lib/onboarding/skip-onboarding-step", () => ({ skipOnboardingStep: mocks.skip }));
const response = (required = false) => ({ ok: true, json: async () => ({ files: [], checklist: { professionId: null, professionName: null, items: required ? [{ id: "license", name: "License", isRequired: true, documentKind: "license", files: [] }] : [], missingRequired: required ? ["License"] : [] } }) });
beforeEach(() => { vi.clearAllMocks(); mocks.loading = false; vi.stubGlobal("fetch", mocks.fetch); });
it("does not offer Skip while the required-document request is pending or after required documents arrive", async () => {
  let finish!: (value: unknown) => void;
  mocks.fetch.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(<Page />);
  await waitFor(() => expect(finish).toBeDefined());
  expect(screen.queryByRole("button", { name: /Skip for Now/ })).not.toBeInTheDocument();
  await act(async () => finish(response(true)));
  expect(screen.queryByRole("button", { name: /Skip for Now/ })).not.toBeInTheDocument();
  expect(mocks.skip).not.toHaveBeenCalled();
});
it("keeps Skip unavailable when the document list fails to load", async () => {
  mocks.fetch.mockResolvedValue({ ok: false });
  render(<Page />);
  await screen.findByText("Could not load the document list.");
  expect(screen.queryByRole("button", { name: /Skip for Now/ })).not.toBeInTheDocument();
});
it("allows Skip after a successful optional checklist load", async () => {
  mocks.fetch.mockResolvedValue(response());
  render(<Page />);
  fireEvent.click(await screen.findByRole("button", { name: /Skip for Now/ }));
  expect(mocks.skip).toHaveBeenCalledOnce();
});
it("does not offer Skip while the workflow configuration is still loading", async () => {
  mocks.loading = true;
  mocks.fetch.mockResolvedValue(response());
  render(<Page />);
  await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
  await act(async () => {});
  expect(screen.queryByRole("button", { name: /Skip for Now/ })).not.toBeInTheDocument();
});

it("does not treat a response missing its checklist as an optional step", async () => {
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ files: [] }) });
  render(<Page />);
  await screen.findByText("Could not load the document list.");
  expect(screen.queryByRole("button", { name: /Skip for Now/ })).not.toBeInTheDocument();
});
