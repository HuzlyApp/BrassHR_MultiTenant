import { describe, expect, it } from "vitest";
import { editionTerms } from "@/lib/tenant/edition-terminology";
import {
  CLIENT_SIDEBAR_SECTIONS,
  clientSidebarSectionsForEdition,
} from "@/app/admin_recruiter/components/sidebar-config";

function workersLinkLabel(edition: "smb" | "staffing") {
  return clientSidebarSectionsForEdition(edition)
    .flatMap((section) => section.children ?? [])
    .find((child) => child.href === "/admin_recruiter/workers")?.label;
}

describe("edition terminology", () => {
  it("keeps today's Staffing wording for Staffing and unknown editions", () => {
    for (const edition of ["staffing", null, undefined] as const) {
      const terms = editionTerms(edition);
      expect(terms.workers).toBe("Workers");
      expect(terms.workersDirectorySubtitle).toMatch(/^Employment workers directory/);
    }
  });

  it("uses Employee wording for SMB", () => {
    const terms = editionTerms("smb");
    expect(terms.workers).toBe("Employees");
    expect(terms.activeWorkers).toBe("Active Employees");
    expect(Object.values(terms).join(" ")).not.toMatch(/worker/i);
  });

  it("renames the People → Workers link for SMB only", () => {
    expect(workersLinkLabel("smb")).toBe("Employees");
    expect(workersLinkLabel("staffing")).toBe("Workers");
    // The SMB rename copies the section; the shared Staffing config is not mutated.
    const staffingPeople = CLIENT_SIDEBAR_SECTIONS.flatMap((section) => section.children ?? []);
    expect(staffingPeople.find((child) => child.href === "/admin_recruiter/workers")?.label).toBe("Workers");
  });
});
