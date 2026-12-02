import { describe, expect, it } from "vitest";

/** Mirrors the route default: complete notifies unless explicitly opted out. */
function shouldNotifyCandidateOnComplete(notifyCandidate: boolean | undefined): boolean {
  return notifyCandidate !== false;
}

describe("staff workflow complete notifyCandidate default", () => {
  it("auto-notifies when the flag is omitted or true", () => {
    expect(shouldNotifyCandidateOnComplete(undefined)).toBe(true);
    expect(shouldNotifyCandidateOnComplete(true)).toBe(true);
  });

  it("allows an explicit opt-out for paths that already emailed", () => {
    expect(shouldNotifyCandidateOnComplete(false)).toBe(false);
  });
});
