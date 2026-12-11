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

  it("keeps Worker wording for SMB and renames facilities to locations", () => {
    const terms = editionTerms("smb");
    expect(terms.workers).toBe("Workers");
    expect(terms.activeWorkers).toBe("Active Workers");
    expect(terms.approveAsWorker).toBe("Approve as Worker");
    expect(terms.facility).toBe("Location");
  });

  it("keeps the People → Workers link as Workers in both editions", () => {
    expect(workersLinkLabel("smb")).toBe("Workers");
    expect(workersLinkLabel("staffing")).toBe("Workers");
    // The SMB rename copies the section; the shared Staffing config is not mutated.
    const staffingPeople = CLIENT_SIDEBAR_SECTIONS.flatMap((section) => section.children ?? []);
    expect(staffingPeople.find((child) => child.href === "/admin_recruiter/workers")?.label).toBe("Workers");
  });
});
