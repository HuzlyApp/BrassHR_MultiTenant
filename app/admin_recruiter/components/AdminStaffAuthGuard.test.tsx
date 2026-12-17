// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ session: vi.fn(), challenge: vi.fn(), factors: vi.fn(), enroll: vi.fn(), fetch: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({replace: mocks.replace}) }));
vi.mock("@/lib/auth/browser-session", () => ({ getBrowserSession: mocks.session, isAuthLockContentionError: () => false }));
vi.mock("@/lib/supabase-browser", () => ({ supabaseBrowser: {auth: {onAuthStateChange: () => ({data: {subscription: {unsubscribe: vi.fn()}}})}} }));
vi.mock("@/lib/auth/authenticator-mfa", () => ({ AUTHENTICATOR_ISSUER_FALLBACK: "QA", readAuthenticatorChallengeState: mocks.challenge, listAuthenticatorFactors: mocks.factors, enrollAuthenticator: mocks.enroll, verifyAuthenticatorCode: vi.fn() }));
vi.mock("@/app/components/auth/AuthenticatorChallengeCard", () => ({ default: () => <p>Authenticator challenge</p> }));
import { AdminStaffAuthGuard } from "./AdminStaffAuthGuard";
beforeEach(() => { vi.resetAllMocks(); mocks.session.mockResolvedValue({user: {id: "staff-a"}, access_token: "session-a"}); mocks.challenge.mockResolvedValue("ready"); mocks.fetch.mockResolvedValue({ok: true, json: async () => ({externalMfaRequired: false})}); mocks.factors.mockResolvedValue([]); mocks.enroll.mockResolvedValue({factorId: "factor-a", qrSrc: "", secret: "test-secret"}); vi.stubGlobal("fetch", mocks.fetch); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("uses the fresh server seed only for the matching signed-in identity", async () => {
 render(<AdminStaffAuthGuard initialAccess={{externalMfaRequired: false}} initialAccessUserId="staff-a"><p>Workspace ready</p></AdminStaffAuthGuard>);
 await screen.findByText("Workspace ready"); expect(mocks.fetch).not.toHaveBeenCalled(); expect(mocks.challenge).toHaveBeenCalled();
});
it("fetches access when the browser identity differs from the server seed", async () => {
 render(<AdminStaffAuthGuard initialAccess={{externalMfaRequired: false}} initialAccessUserId="other-user"><p>Workspace ready</p></AdminStaffAuthGuard>);
 await screen.findByText("Workspace ready"); expect(mocks.fetch).toHaveBeenCalledWith("/api/admin/access", {cache: "no-store"});
});
it("keeps the external MFA enrollment gate with a seeded external account", async () => {
 render(<AdminStaffAuthGuard initialAccess={{externalMfaRequired: true}} initialAccessUserId="staff-a"><p>Workspace ready</p></AdminStaffAuthGuard>);
 await screen.findByText("Multi-Factor Authentication Required"); expect(screen.queryByText("Workspace ready")).toBeNull(); expect(mocks.enroll).toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
});
it("still challenges a seeded account whose authenticator is unverified", async () => {
 mocks.challenge.mockResolvedValue("challenge");
 render(<AdminStaffAuthGuard initialAccess={{externalMfaRequired: false}} initialAccessUserId="staff-a"><p>Workspace ready</p></AdminStaffAuthGuard>);
 await screen.findByText("Authenticator challenge"); expect(screen.queryByText("Workspace ready")).toBeNull();
});
