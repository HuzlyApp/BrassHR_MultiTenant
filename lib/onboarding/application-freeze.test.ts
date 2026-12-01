import { describe, expect, it, vi } from "vitest";
import { isApplicationFrozen } from "./application-freeze";

describe("BUG-359 application freeze", () => {
  it.each([null, "accepted-application"])("reads the tenant-scoped freeze %s", async frozen => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { frozen_by_application_id: frozen }, error: null }) };
    const sb = { from: vi.fn().mockReturnValue(query) };
    expect(await isApplicationFrozen(sb as never, "tenant-a", "app-b")).toBe(Boolean(frozen));
    expect(query.eq).toHaveBeenCalledWith("tenant_id", "tenant-a");
    expect(query.eq).toHaveBeenCalledWith("id", "app-b");
  });
  it("does not treat lookup failures as an unfrozen application", async () => {
    const query = { select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: null, error: new Error("Unavailable") }) };
    await expect(isApplicationFrozen({ from: () => query } as never, "tenant", "app")).rejects.toThrow("Unavailable");
  });
});
