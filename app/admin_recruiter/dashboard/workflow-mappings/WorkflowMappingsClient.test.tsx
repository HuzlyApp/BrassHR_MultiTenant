// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams()}));
vi.mock("react-hot-toast", () => ({default: {success: vi.fn(), error: vi.fn()}}));
vi.mock("@/app/admin_recruiter/components/BulkDeleteConfirmModal", () => ({BulkDeleteConfirmModal: () => null}));
import WorkflowMappingsClient from "./WorkflowMappingsClient";
afterEach(() => {cleanup(); vi.unstubAllGlobals();});
it("BUG-573 ignores stale option responses and saves the exact visible selected workflow", async () => {
 const options = {professions: [], specialties: [], employmentTypes: ["W2", "1099", "Contract", "EOR"], locationTypes: [], workflows: [{id: "initial-flow", name: "Initial workflow"}]};
 let resolveW2!: (response: Response) => void; let resolveEOR!: (response: Response) => void;
 const pendingW2 = new Promise<Response>(resolve => {resolveW2 = resolve;});
 const pendingEOR = new Promise<Response>(resolve => {resolveEOR = resolve;});
 const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
  if (init?.method === "POST") return Response.json({mapping: {}});
  if (url.includes("options?employmentType=W2")) return pendingW2;
  if (url.includes("options?employmentType=EOR")) return pendingEOR;
  if (url.includes("/options")) return Response.json(options);
  return Response.json({mappings: []});
 });
 vi.stubGlobal("fetch", fetcher); render(<WorkflowMappingsClient />);
 fireEvent.click(await screen.findByRole("button", {name: "Create Mapping", exact: true}));
 await waitFor(() => expect(fetcher.mock.calls.some(([url]) => url.includes("employmentType=W2"))).toBe(true));
 fireEvent.change(screen.getByLabelText("Employment type", {exact: true}), {target: {value: "EOR"}});
 await waitFor(() => expect(fetcher.mock.calls.some(([url]) => url.includes("employmentType=EOR"))).toBe(true));
 await act(async () => resolveEOR(Response.json({...options, workflows: [{id: "eor-flow", name: "EOR Healthcare"}, {id: "other-flow", name: "Other published workflow"}]})));
 await act(async () => resolveW2(Response.json({...options, workflows: [{id: "wrong-flow", name: "Stale W2 flow"}]})));
 expect(screen.queryByRole("option", {name: "Stale W2 flow"})).toBeNull();
 fireEvent.change(screen.getByLabelText("Published workflow"), {target: {value: "eor-flow"}});
 expect(screen.getByLabelText("Published workflow")).toHaveValue("eor-flow");
 fireEvent.click(screen.getByRole("button", {name: "Save Mapping"}));
 await waitFor(() => expect(fetcher.mock.calls.some(([,init]) => init?.method === "POST")).toBe(true));
 const [,init] = fetcher.mock.calls.find(([,init]) => init?.method === "POST")!;
 expect(JSON.parse(init!.body as string)).toMatchObject({employmentType: "EOR", workflowId: "eor-flow"});
});
