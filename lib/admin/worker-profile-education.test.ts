import { describe, expect, it } from "vitest";
import { buildProfileEducationLines } from "@/lib/admin/candidate-profile-sections";
import {
  formatWorkerProfileEducationSummary,
  normalizeWorkerProfileEducationItems,
} from "@/lib/admin/worker-profile-education";

describe("normalizeWorkerProfileEducationItems", () => {
  it("keeps valid resume education rows", () => {
    expect(
      normalizeWorkerProfileEducationItems([
        {
          institution: "State University",
          degree: "BSN",
          field: "Nursing",
          start_date: "2018",
          end_date: "2022",
          gpa: "3.8",
        },
        { institution: "", degree: "MBA" },
      ])
    ).toEqual([
      {
        institution: "State University",
        degree: "BSN",
        field: "Nursing",
        start_date: "2018",
        end_date: "2022",
        gpa: "3.8",
      },
    ]);
  });
});

describe("buildProfileEducationLines", () => {
  it("renders parsed education and omits resume links", () => {
    const lines = buildProfileEducationLines({
      education: {
        items: [
          {
            institution: "State University",
            degree: "BSN",
            field: "Nursing",
            end_date: "2022",
          },
        ],
      },
    });

    expect(lines).toEqual([
      {
        label: "Education",
        value: "BSN · Nursing · State University · 2022",
      },
    ]);
    expect(lines.some((line) => line.href || /resume/i.test(line.value))).toBe(false);
  });

  it("returns an empty list when education is missing", () => {
    expect(buildProfileEducationLines({})).toEqual([]);
  });
});

describe("formatWorkerProfileEducationSummary", () => {
  it("joins available education parts", () => {
    expect(
      formatWorkerProfileEducationSummary({
        institution: "State University",
        degree: "BSN",
        field: null,
        start_date: null,
        end_date: "2022",
        gpa: null,
      })
    ).toBe("BSN · State University · 2022");
  });
});
