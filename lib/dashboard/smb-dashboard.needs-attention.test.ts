import { describe, expect, it } from "vitest";
import { buildNeedsAttention } from "@/lib/dashboard/smb-dashboard";

describe("buildNeedsAttention (SMB FSD H3, BUG-539)", () => {
  const now = new Date("2026-12-14T12:00:00Z");

  it("lists people in onboarding, longest-waiting first, capped at five", () => {
    const rows = Array.from({ length: 7 }, (_, index) => ({
      id: `w${index}`,
      first_name: `First${index}`,
      last_name: "Test",
      created_at: new Date(now.getTime() - index * 86_400_000).toISOString(),
    }));

    const items = buildNeedsAttention(rows, now);

    expect(items).toHaveLength(5);
    expect(items[0]).toEqual({
      id: "w6",
      name: "First6 Test",
      subtitle: "Started onboarding 6 days ago",
      href: "/admin_recruiter/new/profile/w6",
    });
    expect(items.map((item) => item.id)).toEqual(["w6", "w5", "w4", "w3", "w2"]);
  });

  it("uses the shared placeholder name when the candidate has none", () => {
    const [item] = buildNeedsAttention(
      [{ id: "x", first_name: null, last_name: null, created_at: null }],
      now
    );
    expect(item.name).toBe("Unnamed applicant");
    expect(item.subtitle).toBe("Onboarding");
  });
});
