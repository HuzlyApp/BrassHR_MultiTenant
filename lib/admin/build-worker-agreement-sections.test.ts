import { describe, expect, it } from "vitest";
import { buildWorkerAgreementSections } from "./build-worker-agreement-sections";

describe("BUG-362 employment agreement labels", () => {
  it.each([
    ["1099", "Contractor Agreement"],
    ["Contract", "Contractor Agreement"],
    ["RNR", "RNR Employment Agreement"],
    ["W2", "Employee Agreement W2"],
    [null, "Employment Agreement"],
  ] as const)("defaults the esign title for employment type %s", (employmentType, title) => {
    const [section] = buildWorkerAgreementSections({ employmentType }, []);
    expect(section.id).toBe("w2");
    expect(section.title).toBe(title);
    expect(section.fileName).toBe("");
  });

  it("keeps a requirement title when one is present", () => {
    const [section] = buildWorkerAgreementSections(
      {
        employmentType: "1099",
        attachment_requirements: [
          {
            id: "req-1",
            title: "QA-TEST 1099 Contractor Agreement",
            step_key: "agreement-signature",
            step_type: "authorizations",
            phase: "pre_hire",
            is_required: true,
            status: "pending",
            filename: "—",
            url: null,
            submitted_document_id: null,
            required_document_id: "doc-1",
            legacy_document_key: null,
            sort_order: 1,
          },
        ],
      },
      []
    );
    expect(section.title).toBe("QA-TEST 1099 Contractor Agreement");
  });
});
