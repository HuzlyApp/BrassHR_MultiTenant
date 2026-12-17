import { beforeEach, describe, expect, it } from "vitest";
import {
  createLoginOtpProof,
  verifyLoginOtpProof,
  createStaffSessionProof,
  verifyStaffSessionProof,
} from "@/lib/auth/login-otp-proof";

describe("login OTP proof", () => {
  const email = "user@example.com";
  const now = Date.parse("2026-07-02T12:00:00.000Z");

  beforeEach(() => {
    process.env.LOGIN_OTP_PROOF_SECRET = "test-proof-secret";
    process.env.LOGIN_OTP_PROOF_TTL_SECONDS = "600";
  });

  it("accepts a freshly issued proof for the same email", () => {
    const proof = createLoginOtpProof(email, now);
    expect(verifyLoginOtpProof(email, proof, now + 1000)).toBe(true);
  });

  it("rejects proofs for a different email", () => {
    const proof = createLoginOtpProof(email, now);
    expect(verifyLoginOtpProof("other@example.com", proof, now + 1000)).toBe(false);
  });

  it("rejects expired proofs", () => {
    const proof = createLoginOtpProof(email, now);
    expect(verifyLoginOtpProof(email, proof, now + 601_000)).toBe(false);
  });
  it("keeps staff proof valid for ten hours and expires it at the limit", () => {
    const proof = createStaffSessionProof("user-a", "session-a", now);
    expect(verifyStaffSessionProof("user-a", "session-a", proof, now + 9 * 3600_000)).toBe(true);
    expect(verifyStaffSessionProof("user-a", "session-a", proof, now + 10 * 3600_000)).toBe(false);
  });

  it("binds staff verification to a single user and Supabase session", () => {
    const proof = createStaffSessionProof("user-a", "session-a", now);
    expect(verifyStaffSessionProof("user-a", "session-a", proof, now + 1000)).toBe(true);
    expect(verifyStaffSessionProof("user-b", "session-a", proof, now + 1000)).toBe(false);
    expect(verifyStaffSessionProof("user-a", "session-b", proof, now + 1000)).toBe(false);
    expect(verifyStaffSessionProof("user-a", "session-a", proof + "x", now)).toBe(false);
    expect(verifyStaffSessionProof("user-a", "session-a", proof, now + 13 * 3600_000)).toBe(false);
  });
});
