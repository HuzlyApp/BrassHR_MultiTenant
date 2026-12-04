import { afterEach, expect, it, vi } from "vitest";
import { verifyFacilityPostalCityMatch } from "./postal-verification";
afterEach(() => vi.unstubAllEnvs());
it("rejects the reported Austin / Dallas ZIP combination (BUG-521)", async () => {
  vi.stubEnv("MAPBOX_ACCESS_TOKEN", "test-only");
  const fetch = vi.fn(async (url: string) => ({ ok: true, json: async () => ({ features: [
    decodeURIComponent(url).includes("75201.json")
      ? { center: [-96.8, 32.78], context: [{id: "place.1", text: "Dallas"}, {id: "region.1", short_code: "US-TX"}] }
      : { center: [-97.74, 30.27] },
  ] }) }));
  expect(await verifyFacilityPostalCityMatch({city: "Austin", state: "TX", zipCode: "75201"}, fetch as unknown as typeof globalThis.fetch))
    .toEqual({field: "city", error: "Austin, TX does not match ZIP code 75201."});
});
it.each(["unavailable", "empty", "throws"])("reports %s verification separately from a confirmed match", async outcome => {
  vi.stubEnv("MAPBOX_ACCESS_TOKEN", "test-only");
  const fetch = vi.fn(async () => {
    if (outcome === "throws") throw new Error("offline");
    return {ok: outcome !== "unavailable", json: async () => ({features: []})};
  });
  expect(await verifyFacilityPostalCityMatch({city: "Austin", state: "TX", zipCode: "75201"}, fetch as unknown as typeof globalThis.fetch))
    .toMatchObject({unverified: true, error: expect.stringContaining("could not be verified")});
});
