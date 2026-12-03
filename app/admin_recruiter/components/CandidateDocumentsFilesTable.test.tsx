// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Table, { type DocumentsFileRow } from "./CandidateDocumentsFilesTable";
vi.mock("./BrandedDeleteIcon", () => ({default: () => null}));
vi.mock("./BrandedFileTypeIcon", () => ({default: () => null}));
it("keeps the full filename and upload actions available in the narrow document card (BUG-148)", () => {
  const filename = "Long-candidate-document-name-which-must-remain-readable.pdf";
  const row = {key: "resume", id: "resume", title: "Resume", url: "/api/admin/worker-account-files?source=resume", filename,
    requiredDocumentId: null, submittedDocumentId: null, legacyDocumentKey: null, status: "uploaded", stepType: "resume_upload",
    phase: "pre_hire", isRequired: true, documentKind: null, hasExpiration: false, issuedDate: null, expiryDate: null,
    uploadedBy: "Carl", files: [], stepKey: null, stepTitle: "Resume",
  } satisfies DocumentsFileRow;
  render(<Table rows={[row]} uploadingKey={null} canManage savingDocuments={false} dateDrafts={{}} fileNameDrafts={{}}
    onPatchDateDraft={vi.fn()} onOpenUpload={vi.fn()} onCommitFileName={vi.fn()} onFileNameDraftChange={vi.fn()} onTopUploadClick={vi.fn()} />);
  const card = screen.getByRole("article");
  const file = Array.from(card.querySelectorAll("button")).find(button => button.textContent === filename)!;
  expect(file).toHaveClass("break-all");
  expect(file).not.toHaveClass("truncate");
  expect(card.firstElementChild).toHaveClass("flex-wrap");
});
