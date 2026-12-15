import { describe, expect, it } from "vitest";
import {
  DEFAULT_JOB_COLUMNS,
  smbJobColumns,
  visibleJobColumnsForTab,
} from "@/app/admin_recruiter/jobs/job-columns";

describe("visibleJobColumnsForTab", () => {
  it("hides MSP/Client on Internal even when saved", () => {
    const saved = [...DEFAULT_JOB_COLUMNS];
    expect(visibleJobColumnsForTab(saved, "internal")).not.toContain("contractGroup");
  });

  it("defaults MSP/Client on MSP after Location when missing", () => {
    const withoutClient = DEFAULT_JOB_COLUMNS.filter((id) => id !== "contractGroup");
    const cols = visibleJobColumnsForTab(withoutClient, "msp");
    expect(cols).toContain("contractGroup");
    expect(cols.indexOf("contractGroup")).toBe(cols.indexOf("location") + 1);
  });

  it("defaults MSP/Client on All for Figma defaults", () => {
    const cols = visibleJobColumnsForTab(DEFAULT_JOB_COLUMNS, "all");
    expect(cols).toContain("contractGroup");
    expect(cols).toEqual(DEFAULT_JOB_COLUMNS);
  });

  it("includes MSP Source Job ID in default columns after MSP/Client", () => {
    expect(DEFAULT_JOB_COLUMNS).toContain("sourceJobId");
    expect(DEFAULT_JOB_COLUMNS.indexOf("sourceJobId")).toBe(
      DEFAULT_JOB_COLUMNS.indexOf("contractGroup") + 1
    );
  });

  it("defaults MSP/Client on Hot after Location when missing", () => {
    const withoutClient = DEFAULT_JOB_COLUMNS.filter((id) => id !== "contractGroup");
    const cols = visibleJobColumnsForTab(withoutClient, "hot");
    expect(cols).toContain("contractGroup");
    expect(cols.indexOf("contractGroup")).toBe(cols.indexOf("location") + 1);
  });

  it("keeps saved MSP/Client position on MSP", () => {
    const saved: typeof DEFAULT_JOB_COLUMNS = [
      "jobTitle",
      "contractGroup",
      "location",
      "candidates",
      "jobStatus",
      "actions",
    ];
    expect(visibleJobColumnsForTab(saved, "msp")).toEqual(saved);
  });

  it("includes Created By in default columns after Date Posted", () => {
    expect(DEFAULT_JOB_COLUMNS).toContain("assignee");
    expect(DEFAULT_JOB_COLUMNS.indexOf("assignee")).toBe(
      DEFAULT_JOB_COLUMNS.indexOf("datePosted") + 1
    );
    expect(visibleJobColumnsForTab(DEFAULT_JOB_COLUMNS, "all")).toContain("assignee");
  });
});

describe("SMB Employment Type column (BUG-541)", () => {
  it("adds Employment Type after Placement type for SMB and keeps Staffing unchanged", () => {
    const smb = visibleJobColumnsForTab([...DEFAULT_JOB_COLUMNS], "all", true);
    expect(smb).toContain("jobType");
    expect(smb.indexOf("jobType")).toBe(smb.indexOf("placementType") + 1);
    expect(smb).not.toContain("contractGroup");
    expect(visibleJobColumnsForTab([...DEFAULT_JOB_COLUMNS], "all", false)).not.toContain("jobType");
  });

  it("does not duplicate a saved Employment Type column", () => {
    const columns = smbJobColumns(["jobTitle", "jobType", "location", "actions"]);
    expect(columns.filter((id) => id === "jobType")).toHaveLength(1);
  });

  it("falls back to inserting before Actions when Placement type and Location are hidden", () => {
    expect(smbJobColumns(["jobTitle", "actions"])).toEqual(["jobTitle", "jobType", "actions"]);
  });
});
