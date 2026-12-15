import {expect, it} from "vitest";
import {normalizeJobRoleLabel} from "./job-role-label";
it("BUG-580 extracts the actual role from a resume experience sentence", () => {
 expect(normalizeJobRoleLabel("Software Developer with six years of Python and SQL experience in Austin.")).toBe("Software Developer");
 expect(normalizeJobRoleLabel("Registered Nurse with over 10 years of experience in critical care.")).toBe("Registered Nurse");
});
it.each(["Senior Vice President of Clinical Operations and Patient Care", "Developer with Security Clearance", "Registered Nurse (RN)", "Director of Nursing", "IT Support"])("preserves the actual title %s", role => expect(normalizeJobRoleLabel(role)).toBe(role));
it("handles missing roles", () => {expect(normalizeJobRoleLabel(null)).toBe("");expect(normalizeJobRoleLabel("  Software Developer  ")).toBe("Software Developer");});
