import { describe, expect, it } from "vitest";
import { resolveWorkerLocationFields } from "./resolve-worker-location-fields";

describe("resolveWorkerLocationFields", () => {
  it("moves a zip-only city into the zip field", () => {
    expect(resolveWorkerLocationFields({ city: "78701", state: "TX", zip: null })).toEqual({
      city: null,
      state: "TX",
      zip: "78701",
    });
  });

  it("parses city/state/zip from applicant profile fallback", () => {
    expect(
      resolveWorkerLocationFields({
        city: null,
        state: null,
        zip: null,
        fallbackLocation: "Austin, TX 78701",
      })
    ).toEqual({
      city: "Austin",
      state: "TX",
      zip: "78701",
    });
  });
});