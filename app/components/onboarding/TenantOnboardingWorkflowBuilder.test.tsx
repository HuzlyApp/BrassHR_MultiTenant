// @vitest-environment happy-dom
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
const mocks = vi.hoisted(() => {
 const old = {nodes: [{id: "step-a", type: "step", data: {label: "A"}}, {id: "step-b", type: "step", data: {label: "B"}}], edges: []};
 const latest = {nodes: [...old.nodes].reverse(), edges: []};
 const data = {payload: {tenantId: "tenant-a", flowName: "QA workflow", config: {version: 1, steps: []}, publishStatus: "published", builderUpdatedAt: "rev-1"}, stepLibrary: [], initialNodes: old.nodes, initialEdges: []};
 const cache = {invalidateQueries: vi.fn(), setQueryData: vi.fn()};
 return {old, latest, data, cache, fetch: vi.fn()};
});
vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(), usePathname: () => "/test-builder", useRouter: () => ({push: vi.fn()})}));
vi.mock("@tanstack/react-query", () => ({useQuery: () => ({data: mocks.data, isFetching: false, isLoading: false, refetch: vi.fn()}), useQueryClient: () => mocks.cache}));
vi.mock("react-hot-toast", () => ({default: {success: vi.fn(), error: vi.fn()}}));
vi.mock("@/lib/staff-auth-headers", () => ({staffAuthHeaders: vi.fn(async () => ({})), staffFetchInit: vi.fn(async () => ({}))}));
vi.mock("@/app/admin_recruiter/components/BuilderWorkflowHeaderSlots", () => ({default: () => null}));
vi.mock("@/app/admin_recruiter/components/WorkflowDashboardHeaderContext", () => ({useOptionalWorkflowDashboardHeader: () => null}));
vi.mock("@/app/components/SuccessModal", () => ({default: () => null}));
vi.mock("@/app/components/workflow-builder/BlankSheetConfirmModal", () => ({BlankSheetConfirmModal: () => null}));
vi.mock("@/app/components/workflow-builder", () => ({WorkflowBuilder: (props: any) => <div><button onClick={() => props.onChange(mocks.latest)}>Edit once</button><button onClick={() => {props.onChange(mocks.old);props.onChange(mocks.old);}}>Queue old autosave</button><button onClick={() => props.onPublish(mocks.latest)}>Publish latest order</button></div>}));
vi.mock("@/lib/onboarding/select-builder-canvas", () => ({hydrateCanvasFromBuilderDraft: () => ({nodes: mocks.latest.nodes, edges: []}), hydrateCanvasFromFlowDraft: () => ({nodes: mocks.old.nodes, edges: []}), hydratePublishedCanvas: () => ({nodes: mocks.latest.nodes, edges: []}), selectBuilderCanvas: () => ({nodes: mocks.old.nodes, edges: []})}));
vi.mock("@/lib/onboarding/workflow-builder-serialization", () => ({isSerializableWorkflowState: () => true, serializeWorkflowState: (nodes: any[], edges: any[]) => ({nodes, edges})}));
vi.mock("@/lib/onboarding/prepare-published-step-drafts", () => ({builderDraftHasPublishableSteps: () => true, EMPTY_WORKFLOW_PUBLISH_ERROR: "Empty", PUBLISH_SUCCESS_MESSAGE: "Published"}));
import TenantOnboardingWorkflowBuilder from "./TenantOnboardingWorkflowBuilder";
afterEach(() => {cleanup();vi.useRealTimers();vi.unstubAllGlobals();});
it("BUG-574 cancels an old pending autosave when publishing the latest step order", async () => {
 mocks.fetch.mockReset();mocks.fetch.mockImplementation(async () => Response.json({templates: [], config: mocks.data.payload.config, publishStatus: "published", builderUpdatedAt: "rev-2", flowName: "QA workflow"}));vi.stubGlobal("fetch", mocks.fetch);
 render(<TenantOnboardingWorkflowBuilder />);await screen.findByRole("button", {name: "Queue old autosave"});
 vi.useFakeTimers();fireEvent.click(screen.getByRole("button", {name: "Queue old autosave"}));
 fireEvent.click(screen.getByRole("button", {name: "Publish latest order"}));
 await act(async () => {await vi.advanceTimersByTimeAsync(1200);});
 const writes = mocks.fetch.mock.calls.filter(([,init]) => init?.method === "POST");
 expect(writes).toHaveLength(1);expect(writes[0][0]).toBe("/api/admin/onboarding-builder/publish");
 const payload = JSON.parse(writes[0][1].body);expect(payload.builderDraft.nodes.map((node: any) => node.id)).toEqual(["step-b", "step-a"]);
});

it("saves the first real edit without requiring a selection callback first", async () => {
 mocks.fetch.mockReset(); mocks.fetch.mockImplementation(async () => Response.json({templates: [], config: mocks.data.payload.config, builderUpdatedAt: "rev-2"})); vi.stubGlobal("fetch", mocks.fetch);
 render(<TenantOnboardingWorkflowBuilder />); await screen.findByRole("button", {name: "Edit once"});
 vi.useFakeTimers(); fireEvent.click(screen.getByRole("button", {name: "Edit once"}));
 await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
 expect(mocks.fetch.mock.calls.filter(([,init]) => init?.method === "POST")).toHaveLength(1);
});
