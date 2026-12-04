import { describe, expect, it } from "vitest";
import { buildProfileEducationLines } from "@/lib/admin/candidate-profile-sections";
import {
  formatWorkerProfileEducationSummary,
  normalizeWorkerProfileEducationItems,
  workerProfileEducationTitle,
} from "@/lib/admin/worker-profile-education";

describe("normalizeWorkerProfileEducationItems", () => {
  it("keeps valid resume education rows and optional title", () => {
    expect(
      normalizeWorkerProfileEducationItems([
        {
          title: "Master's",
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
        title: "Master's",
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
  it("uses degree as the title when no custom title is set", () => {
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
        label: "BSN",
        value: "Nursing · State University · 2022",
      },
    ]);
    expect(lines.some((line) => line.href || /resume/i.test(line.value))).toBe(false);
  });

  it("uses the custom title field on the profile card", () => {
    expect(
      buildProfileEducationLines({
        education: {
          items: [
            {
              title: "M.S. Computer Science",
              institution: "Siddaganga Institute of Technology",
              degree: "M.S. Computer Science",
              end_date: "2011",
            },
            {
              title: "B.S. Computer Science",
              institution: "Makhanlal Chaturvedi National University",
              degree: "B.S. Computer Science",
            },
          ],
        },
      })
    ).toEqual([
      {
        label: "M.S. Computer Science",
        value: "Siddaganga Institute of Technology · 2011",
      },
      {
        label: "B.S. Computer Science",
        value: "Makhanlal Chaturvedi National University",
      },
    ]);
  });

  it("returns an empty list when education is missing", () => {
    expect(buildProfileEducationLines({})).toEqual([]);
  });
});

describe("formatWorkerProfileEducationSummary", () => {
  it("joins available education parts", () => {
    expect(
      formatWorkerProfileEducationSummary({
        title: null,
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

describe("workerProfileEducationTitle", () => {
  it("prefers title over degree", () => {
    expect(workerProfileEducationTitle({ title: "Graduate studies", degree: "MS" })).toBe(
      "Graduate studies"
    );
    expect(workerProfileEducationTitle({ title: null, degree: "MS" })).toBe("MS");
  });
});
