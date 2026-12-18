// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import WorkflowBuilder from "./WorkflowBuilder";
vi.mock("@xyflow/react", async () => {
  const { useState } = await import("react");
  return { ReactFlowProvider: ({ children }: { children: React.ReactNode }) => children, useNodesState: (initial: unknown[]) => [...useState(initial), vi.fn()], useEdgesState: (initial: unknown[]) => [...useState(initial), vi.fn()] };
});
vi.mock("./StepsCanvas", () => ({ default: ({setNodes}: {setNodes: (update: (nodes: Array<{data: {label?: string}}>) => Array<{data: {label?: string}}>) => void}) => <div>
  <button onClick={() => setNodes(nodes => nodes.map(node => ({...node, selected: true, measured: {width: 300, height: 100}})))}>Select canvas step</button>
  <button onClick={() => setNodes(nodes => nodes.map(node => ({...node, data: {...node.data, label: "Edited title"}})))}>Edit canvas step</button>
</div> }));
vi.mock("./StepsLibrary", () => ({ default: ({compactMode, panelOpen}: {compactMode: boolean; panelOpen: boolean}) => <div data-testid="library" data-compact={compactMode} data-open={panelOpen} /> }));
vi.mock("./StepsSettingsPanel", () => ({
  default: ({
    compactMode,
    panelOpen,
    onSaveStep,
  }: {
    compactMode: boolean;
    panelOpen: boolean;
    onSaveStep?: () => void;
  }) => (
    <div data-testid="settings" data-compact={compactMode} data-open={panelOpen}>
      <button type="button" onClick={() => onSaveStep?.()}>
        Save Step
      </button>
    </div>
  ),
}));
afterEach(() => vi.restoreAllMocks());

it("flushes onSaveStep instead of only debounced onChange (BUG-466)", async () => {
  const onSaveStep = vi.fn(async () => true);
  const onChange = vi.fn();
  render(
    <WorkflowBuilder
      title="Rename step"
      stepLibrary={[]}
      initialNodes={[]}
      initialEdges={[]}
      onChange={onChange}
      onSaveStep={onSaveStep}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Step" }));
  await vi.waitFor(() => expect(onSaveStep).toHaveBeenCalledTimes(1));
  expect(onChange).not.toHaveBeenCalled();
});

it.each([390, 768, 1280])("keeps panels accessible without covering the canvas at %spx (BUG-465)", width => {
  const compact = width <= 999;
  vi.spyOn(window, "matchMedia").mockImplementation(query => ({
    matches: query.includes("999px") && compact, media: query,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
    dispatchEvent: vi.fn(), onchange: null,
  }));
  render(<WorkflowBuilder title="Responsive workflow" stepLibrary={[]} initialNodes={[]} initialEdges={[]} />);
  expect(screen.getByTestId("library")).toHaveAttribute("data-compact", String(compact));
  expect(screen.getByTestId("library")).toHaveAttribute("data-open", String(!compact));
  expect(screen.getByTestId("settings")).toHaveAttribute("data-open", String(!compact));
  if (!compact) return;
  fireEvent.click(screen.getByRole("button", {name: "Steps", exact: true}));
  expect(screen.getByTestId("library")).toHaveAttribute("data-open", "true");
  fireEvent.click(within(screen.getByRole("main")).getByRole("button", {name: "Settings", exact: true}));
  expect(screen.getByTestId("library")).toHaveAttribute("data-open", "false");
  expect(screen.getByTestId("settings")).toHaveAttribute("data-open", "true");
  fireEvent.click(screen.getByRole("button", {name: "Close panels"}));
  expect(screen.getByTestId("settings")).toHaveAttribute("data-open", "false");
});
describe("workflow publish display", () => {
  it("uses the saved publish status in the last-updated label", () => {
    render(<WorkflowBuilder title="Test workflow" stepLibrary={[]} initialNodes={[]} initialEdges={[]} publishStatusLabel="Published" lastUpdated={{ author: "Admin", minutesAgo: 0 }} />);
    expect(screen.getByText(/Last updated/)).toHaveTextContent("Published");
    expect(screen.queryByRole("button", { name: "Publish Workflow" })).not.toBeInTheDocument();
  });
});

it("shows old updates in days rather than thousands of minutes", () => {
  render(<WorkflowBuilder title="Old template" stepLibrary={[]} initialNodes={[]} initialEdges={[]} lastUpdated={{ author: "Admin", minutesAgo: 47217 }} />);
  expect(screen.getByText(/Last updated/)).toHaveTextContent("32d ago by Admin");
});

it("does not autosave canvas selection or measurements but still saves a changed step", async () => {
  const onChange = vi.fn();
  const initialNodes = [{id: "step-a", type: "step", position: {x: 0, y: 0}, data: {stepId: "custom", label: "Original", day: 1, required: true, settings: {}}}];
  render(<WorkflowBuilder title="Published workflow" stepLibrary={[]} initialNodes={initialNodes as never} initialEdges={[]} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", {name: "Select canvas step"}));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", {name: "Edit canvas step"}));
  await vi.waitFor(() => expect(onChange).toHaveBeenCalledOnce());
  expect(onChange.mock.calls[0][0].nodes[0].data.label).toBe("Edited title");
});
