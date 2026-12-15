import { describe, expect, it, vi } from "vitest";
import { isFirmaSigningDownloadUrlStale, resolveFirmaSigningDownloadUrl } from "./document-access";

const now = Date.parse("2026-12-15T03:00:00Z");
const url = (exp: number) => "https://storage.example/signed.pdf?token=h." +
  Buffer.from(JSON.stringify({ exp })).toString("base64url") + ".signature";
const expired = url(now / 1000 - 60);
const fresh = url(now / 1000 + 3600);

describe("completed Firma downloads (BUG-367)", () => {
  it("refreshes an expired stored JWT instead of returning a broken download", async () => {
    const refresh = vi.fn().mockResolvedValue(fresh);
    expect(await resolveFirmaSigningDownloadUrl([expired], refresh, now)).toBe(fresh);
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("keeps a usable URL without an unnecessary provider call", async () => {
    const refresh = vi.fn();
    expect(await resolveFirmaSigningDownloadUrl([expired, fresh], refresh, now)).toBe(fresh);
    expect(refresh).not.toHaveBeenCalled();
  });
  it.each([null, expired])("does not expose expired URLs when provider returns %s", async value => {
    expect(await resolveFirmaSigningDownloadUrl([expired], async () => value, now)).toBeNull();
  });
  it("handles provider failure without reviving an expired fallback", async () => {
    expect(await resolveFirmaSigningDownloadUrl([expired], async () => { throw Error("offline"); }, now)).toBeNull();
  });
  it("refreshes nearly expired, malformed and missing tokens", () => {
    expect(isFirmaSigningDownloadUrlStale(url(now / 1000 + 60), now)).toBe(true);
    expect(isFirmaSigningDownloadUrlStale("https://storage.example/file?token=invalid", now)).toBe(true);
    expect(isFirmaSigningDownloadUrlStale(null, now)).toBe(true);
    expect(isFirmaSigningDownloadUrlStale("https://storage.example/permanent.pdf", now)).toBe(false);
  });
});
