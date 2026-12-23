import { describe, expect, it } from "vitest";
import {
  formatCityState,
  formatCityStateFromParts,
  locationsMatchCityState,
  normalizeJobFormLocationForStorage,
  normalizeLocationForStorage,
  parseCityStateLocation,
  uniqueCityStateOptions,
  workLocationFromResumePreview,
} from "@/lib/location/city-state";

describe("parseCityStateLocation", () => {
  it("normalizes Mapbox-style City, State, Country to City, ST", () => {
    expect(formatCityState("Blue Bell, Pennsylvania, United States")).toBe("Blue Bell, PA");
    expect(formatCityState("Dallas, Texas, United States")).toBe("Dallas, TX");
    expect(formatCityState("Neenah, Wisconsin, United States")).toBe("Neenah, WI");
  });

  it("parses street + city + full state name as that city and TX", () => {
    const parsed = parseCityStateLocation("Northcastle Street, Longview, Texas");
    expect(parsed.city).toBe("Longview");
    expect(parsed.stateCode).toBe("TX");
    expect(parsed.stateName).toBe("Texas");
  });

  it("keeps already-canonical City, ST labels", () => {
    expect(formatCityState("Blue Bell, PA")).toBe("Blue Bell, PA");
    expect(formatCityState("Avon Lake, OH")).toBe("Avon Lake, OH");
  });

  it("strips USA / United States / US variants", () => {
    expect(formatCityState("Atlanta, GA, USA")).toBe("Atlanta, GA");
    expect(formatCityState("Edison, NJ, USA")).toBe("Edison, NJ");
    expect(formatCityState("Dallas, TX, US")).toBe("Dallas, TX");
  });

  it("extracts ZIP but keeps it out of the display label", () => {
    const parsed = parseCityStateLocation("Dallas, TX 75244");
    expect(parsed.display).toBe("Dallas, TX");
    expect(parsed.zipCode).toBe("75244");

    const withCountry = parseCityStateLocation("Freeport, Maine 04032, United States");
    expect(withCountry.display).toBe("Freeport, ME");
    expect(withCountry.zipCode).toBe("04032");
  });

  it("does not treat a 5-digit street number as the ZIP", () => {
    const parsed = parseCityStateLocation("13216 North 7th Street, Phoenix, Arizona 85022");
    expect(parsed.city).toBe("Phoenix");
    expect(parsed.stateCode).toBe("AZ");
    expect(parsed.zipCode).toBe("85022");
    expect(parsed.display).toBe("Phoenix, AZ");
  });

  it("strips Hybrid / Remote / On-site work-type noise from location", () => {
    expect(formatCityState("Edison, NJ (On-site)")).toBe("Edison, NJ");
    expect(formatCityState("Dallas, Texas - Remote")).toBe("Dallas, TX");
    expect(formatCityState("Austin, TX (Hybrid)")).toBe("Austin, TX");
  });

  it("strips decorative bullets / colons / parens and dedupes identical City, ST", () => {
    expect(formatCityState("· Blue Bell, PA")).toBe("Blue Bell, PA");
    expect(formatCityState(": Irving, TX")).toBe("Irving, TX");
    expect(formatCityState("(carrboro, NC")).toBe("Carrboro, NC");
    expect(formatCityState("(deerfield, IL")).toBe("Deerfield, IL");
    expect(
      uniqueCityStateOptions([
        "· Blue Bell, PA",
        "Blue Bell, PA",
        "Blue Bell, Pennsylvania, United States",
        ": Irving, TX",
        "Irving, TX",
      ])
    ).toEqual(["Blue Bell, PA", "Irving, TX"]);
  });

  it("dedupes variants into one picklist option", () => {
    expect(
      uniqueCityStateOptions([
        "Blue Bell, PA",
        "Blue Bell, Pennsylvania, United States",
        "Grand Rapids, Michigan",
        "Grand Rapids, Michigan, United States",
        "Texas City, Texas, United States",
        "",
        null,
      ])
    ).toEqual(["Blue Bell, PA", "Grand Rapids, MI", "Texas City, TX"]);
  });

  it("matches filter selection against raw stored variants", () => {
    expect(
      locationsMatchCityState("Blue Bell, PA", "Blue Bell, Pennsylvania, United States")
    ).toBe(true);
    expect(locationsMatchCityState("Dallas, TX", "Dallas, TX 75244")).toBe(true);
    expect(locationsMatchCityState("Dallas, TX", "Austin, TX")).toBe(false);
    expect(
      locationsMatchCityState(
        "King of Prussia, PA",
        "Old Dekalb Pike, King of Prussia, Pennsylvania"
      )
    ).toBe(true);
  });

  it("normalizes storage to City, ST and returns ZIP separately", () => {
    expect(normalizeLocationForStorage("Blue Bell, Pennsylvania, United States")).toEqual({
      location: "Blue Bell, PA",
      zipCode: null,
    });
    expect(normalizeLocationForStorage("Dallas, TX 75244")).toEqual({
      location: "Dallas, TX",
      zipCode: "75244",
    });
  });

  it("normalizes job form storage to street/city/full state without ZIP or country", () => {
    expect(
      normalizeJobFormLocationForStorage(
        "Old Dekalb Pike, King of Prussia, Pennsylvania 19406, United States"
      )
    ).toEqual({
      location: "Old Dekalb Pike, King of Prussia, Pennsylvania",
      zipCode: "19406",
    });
    expect(normalizeJobFormLocationForStorage("Dallas County, TX, United States")).toEqual({
      location: "Dallas County, Texas",
      zipCode: null,
    });
    expect(normalizeJobFormLocationForStorage("Dallas, Texas")).toEqual({
      location: "Dallas, Texas",
      zipCode: null,
    });
    expect(
      normalizeJobFormLocationForStorage("13216 North 7th Street, Phoenix, Arizona 85022")
    ).toEqual({
      location: "13216 North 7th Street, Phoenix, Arizona",
      zipCode: "85022",
    });
  });

  it("formats structured candidate city/state consistently", () => {
    expect(formatCityStateFromParts("Blue Bell", "Pennsylvania")).toBe("Blue Bell, PA");
    expect(formatCityStateFromParts("Blue Bell", "PA")).toBe("Blue Bell, PA");
  });

  it("maps a resume parse preview onto work city/state without keeping leftover values", () => {
    expect(
      workLocationFromResumePreview({
        city: "Holly Springs",
        state: "NC",
        location: "Holly Springs, NC",
      })
    ).toEqual({ city: "Holly Springs", state: "NC" });
    expect(
      workLocationFromResumePreview({
        city: "",
        state: "",
        location: "Holly Springs, North Carolina",
      })
    ).toEqual({ city: "Holly Springs", state: "NC" });
    expect(
      workLocationFromResumePreview({
        city: "Los Angeles",
        state: "California",
        location: "Los Angeles, California",
      })
    ).toEqual({ city: "Los Angeles", state: "CA" });
    expect(
      workLocationFromResumePreview({
        city: "Los Angeles",
        state: "",
        location: "Los Angeles, CA",
      })
    ).toEqual({ city: "Los Angeles", state: "CA" });
    expect(workLocationFromResumePreview({ city: "", state: "", location: "" })).toEqual({
      city: "",
      state: "",
    });
    expect(workLocationFromResumePreview(null)).toEqual({ city: "", state: "" });
  });
});
