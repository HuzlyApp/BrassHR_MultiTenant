// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AddDocumentModal from "./AddDocumentModal";
import { defaultTenantBranding } from "@/lib/tenant/tenant-branding";
vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({ useTenantBranding: () => defaultTenantBranding() }));
vi.mock("@/app/components/BrandedSvgIcon", () => ({ default: () => null }));
vi.mock("@/app/components/BrandedUploadIcon", () => ({ default: () => null }));
const submit = vi.fn();
beforeEach(() => submit.mockReset());
function mount() {
  render(<AddDocumentModal open professionValue="Nursing" onClose={vi.fn()} onSubmit={submit} />);
  fireEvent.change(screen.getByLabelText("Document name"), { target: { value: "QA document" } });
  return document.querySelector('input[type="file"]')!;
}
const select = (input: Element, file: File) => fireEvent.change(input, { target: { files: [file] } });
describe("BUG-457 invalid files never create a document slot", () => {
  it.each(["png", "pdf", "docx"])("rejects an empty %s before submitting", async extension => {
    const input = mount();
    if (extension === "docx") fireEvent.change(screen.getByLabelText("Type"), { target: { value: "resume" } });
    select(input, new File([], `empty.${extension}`));
    expect(await screen.findByText(/file is empty/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(submit).not.toHaveBeenCalled();
  });
  it("rejects DOCX selected for a non-resume document", async () => {
    const input = mount();
    select(input, new File(["docx"], "other.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
    expect(await screen.findByText(/File type not allowed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(submit).not.toHaveBeenCalled();
  });
  it("enforces the resume 5 MB limit before any slot or upload request", async () => {
    const input = mount();
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "resume" } });
    select(input, new File([new Uint8Array(5*1024*1024+1)], "resume.docx"));
    expect(await screen.findByText("Max file size is 5 MB.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(submit).not.toHaveBeenCalled();
  });
  it("rechecks the selected file if its document type changes before saving", async () => {
    const input = mount();
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "resume" } });
    select(input, new File(["PK\u0003\u0004docx"], "resume.docx"));
    await screen.findByText("resume.docx");
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "other" } });
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(await screen.findByText(/File type not allowed/)).toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
  });
  it("allows a valid DOCX for Resume and shows the matching format guidance", async () => {
    const input = mount();
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "resume" } });
    const file = new File(["PK\u0003\u0004docx"], "resume.docx");
    expect(screen.getByText("PDF, DOCX — Max 5 MB")).toBeInTheDocument();
    select(input, file);
    await screen.findByText("resume.docx");
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith(expect.objectContaining({ documentKind: "resume", file })));
  });
});
