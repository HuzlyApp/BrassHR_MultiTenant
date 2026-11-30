import { describe, expect, it } from "vitest";
import { createWorkflowEdge } from "./constants";
import type { WorkflowCanvasNodeData, WorkflowNodeData } from "./types";
import { DEFAULT_STEP_SETTINGS, isDropZoneNode } from "./types";
import type { Node } from "@xyflow/react";
import {
  buildDropZoneNode,
  deleteWorkflowStep,
  ensureLeafDropZones,
  findInsertionPointAtPosition,
} from "./workflow-canvas-utils";

function step(id: string, y: number): Node<WorkflowNodeData> {
  return {
    id,
    type: "step",
    position: { x: 120, y },
    data: {
      stepId: id,
      label: id,
      icon: null,
      day: 1,
      required: true,
      settings: { ...DEFAULT_STEP_SETTINGS },
    },
  };
}

describe("findInsertionPointAtPosition", () => {
  it("returns an empty insertion point when the canvas has no steps", () => {
    expect(findInsertionPointAtPosition([], [], { x: 10, y: 10 })).toEqual({
      previousNodeId: null,
      nextNodeId: null,
    });
  });

  it("hits the leaf drop zone with a generous target", () => {
    const a = step("node-a", 40);
    const drop = buildDropZoneNode("drop-1", { x: 120, y: 170 });
    const nodes: Node<WorkflowCanvasNodeData>[] = [a, drop];
    const edges = [createWorkflowEdge("node-a", "drop-1")];

    const hit = findInsertionPointAtPosition(nodes, edges, { x: 140, y: 190 });
    expect(hit).toEqual({ previousNodeId: "node-a", nextNodeId: "drop-1" });
  });

  it("hits the gap between two steps", () => {
    const a = step("node-a", 40);
    const b = step("node-b", 170);
    const nodes: Node<WorkflowCanvasNodeData>[] = [a, b];
    const edges = [createWorkflowEdge("node-a", "node-b")];

    const hit = findInsertionPointAtPosition(nodes, edges, { x: 160, y: 120 });
    expect(hit).toEqual({ previousNodeId: "node-a", nextNodeId: "node-b" });
  });
});

describe("deleteWorkflowStep", () => {
  it("recreates a trailing drop zone after deleting the last step", () => {
    const a = step("node-a", 40);
    const b = step("node-b", 170);
    const drop = buildDropZoneNode("drop-end", { x: 120, y: 300 });
    const nodes: Node<WorkflowCanvasNodeData>[] = [a, b, drop];
    const edges = [
      createWorkflowEdge("node-a", "node-b"),
      createWorkflowEdge("node-b", "drop-end"),
    ];

    const next = deleteWorkflowStep(nodes, edges, "node-b", {
      createDropId: () => "drop-new",
    });

    expect(next).not.toBeNull();
    expect(next!.nodes.map((n) => n.id).sort()).toEqual(["drop-new", "node-a"]);
    expect(next!.edges).toEqual([createWorkflowEdge("node-a", "drop-new")]);
    expect(next!.nodes.some(isDropZoneNode)).toBe(true);
  });

  it("bridges middle deletes and keeps the existing leaf drop zone", () => {
    const a = step("node-a", 40);
    const b = step("node-b", 170);
    const c = step("node-c", 300);
    const drop = buildDropZoneNode("drop-end", { x: 120, y: 430 });
    const nodes: Node<WorkflowCanvasNodeData>[] = [a, b, c, drop];
    const edges = [
      createWorkflowEdge("node-a", "node-b"),
      createWorkflowEdge("node-b", "node-c"),
      createWorkflowEdge("node-c", "drop-end"),
    ];

    const next = deleteWorkflowStep(nodes, edges, "node-b");

    expect(next).not.toBeNull();
    expect(next!.nodes.map((n) => n.id).sort()).toEqual(["drop-end", "node-a", "node-c"]);
    expect(next!.edges.map((e) => `${e.source}->${e.target}`).sort()).toEqual([
      "node-a->node-c",
      "node-c->drop-end",
    ]);
  });
});

describe("ensureLeafDropZones", () => {
  it("adds a missing drop zone under a bare leaf step", () => {
    const a = step("node-a", 40);
    const b = step("node-b", 170);
    const nodes: Node<WorkflowCanvasNodeData>[] = [a, b];
    const edges = [createWorkflowEdge("node-a", "node-b")];

    const next = ensureLeafDropZones(nodes, edges, { createDropId: () => "drop-heal" });
    expect(next.nodes.map((n) => n.id).sort()).toEqual(["drop-heal", "node-a", "node-b"]);
    expect(next.edges.map((e) => `${e.source}->${e.target}`).sort()).toEqual([
      "node-a->node-b",
      "node-b->drop-heal",
    ]);
  });
});
