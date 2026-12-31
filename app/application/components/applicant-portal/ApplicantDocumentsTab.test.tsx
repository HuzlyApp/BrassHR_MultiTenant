// @vitest-environment happy-dom
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ApplicantDocumentsTab } from "./ApplicantDocumentsTab";

vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({
  useTenantBranding: () => ({ secondaryHex: "#123456" }),
}));
const authHeaders = async () => ({});
vi.mock("./ApplicantPortalProvider", () => ({
  useApplicantPortal: () => ({ sessionReady: true, authHeaders }),
}));
vi.mock("./open-portal-file", () => ({ openApplicantPortalFile: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("separates credentials from onboarding files and opens the replacement form", async () => {
  const submissions: FormData[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method === "POST") submissions.push(init.body as FormData);
    return Response.json(
      url.endsWith("/credentials")
        ? {
            documents: [{ id: "a", name: "BLS" }],
            credentials: [
              {
                id: "1",
                required_document_id: "a",
                license_name: "BLS",
                expiry_date: "2001-01-01",
                status: "approved",
              },
            ],
          }
        : url.endsWith("/documents")
          ? {
              requiredDocuments: [
                {
                  id: "2",
                  source: "required",
                  title: "Handbook",
                  uploadedAt: "2026-02-01T12:00:00Z",
                  status: "approved",
                },
              ],
            }
          : { sections: [] },
    );
  });
  render(<ApplicantDocumentsTab />);
  expect(await screen.findByText("1 expired")).toBeVisible();
  expect(screen.getByText("0 valid")).toBeVisible();
  expect(await screen.findByText("Handbook")).toBeVisible();
  expect(screen.queryByText("Resumes")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Upload a document" }));
  expect(screen.getByText("Added to My documents")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Upload" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Choose a file first.");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();

  const choose = (size: number) =>
    fireEvent.change(screen.getByLabelText(/File \(PDF/), {
      target: { files: [new File([new Uint8Array(size)], "proof.pdf", { type: "application/pdf" })] },
    });
  const submit = () => fireEvent.click(screen.getByRole("button", { name: "Upload" }));
  fireEvent.click(screen.getByRole("button", { name: "Upload a document" }));
  choose(524289);
  submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("0.5 MB");
  expect(submissions).toHaveLength(0);
  choose(1024);
  submit();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(submissions[0].get("title")).toBe("proof.pdf");
  expect((submissions[0].get("file") as File).name).toBe("proof.pdf");
  fireEvent.click(screen.getByRole("button", { name: "Upload replacement" }));
  expect(screen.getByRole("dialog", { name: "Upload a replacement" })).toHaveAttribute("open");
  choose(100);
  const date = screen.getByLabelText("New expiry date");
  fireEvent.change(date, { target: { value: "2000-01-01" } });
  submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("future");
  expect(submissions).toHaveLength(1);
  fireEvent.change(date, { target: { value: "2099-01-01" } });
  submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("issue date");
  expect(submissions).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("New issue date"), { target: { value: "2026-01-01" } });
  submit();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(submissions[1].get("issuedDate")).toBe("2026-01-01");
  expect(submissions[1].get("requiredDocumentId")).toBe("a");
  expect(submissions[1].get("expiryDate")).toBe("2099-01-01");
});

it.each([10, 11])("paginates %i items across requests and files", async (count) => {
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(
      url.endsWith("/documents")
        ? {
            missingRequired: [{ id: "r", title: "Requested form" }],
            portalDocuments: Array.from({ length: count - 1 }, (_, i) => ({
              id: String(i),
              title: "File " + i,
              source: "portal",
              uploadedAt: "2026-01-01T12:00:00Z",
            })),
          }
        : {},
    ),
  );
  render(<ApplicantDocumentsTab />);
  expect(await screen.findByText("File 0")).toBeVisible();
  expect(screen.queryByText("Requested form")).toBeNull();
  expect(screen.getAllByText("View")).toHaveLength(count - 1);
  fireEvent.click(screen.getByText("Pending"));
  expect(screen.getByText("Requested form")).toBeVisible();
  expect(screen.queryByText("File 0")).toBeNull();
  fireEvent.click(screen.getByText("All documents"));
  expect(screen.getAllByText("View")).toHaveLength(count - 1);
  if (count === 10) {
    expect(screen.getByText("Requested form")).toBeVisible();
    expect(screen.queryByText("Next")).toBeNull();
    return;
  }
  expect(screen.getByText("Previous").closest("button")).toBeDisabled();
  fireEvent.click(screen.getByText("Next"));
  expect(screen.getByText("Requested form")).toBeVisible();
  expect(screen.getByText("Next").closest("button")).toBeDisabled();
  fireEvent.click(screen.getByText("Uploaded"));
  expect(screen.getByText("File 0")).toBeVisible();
  expect(screen.queryByText("Next")).toBeNull();
});
