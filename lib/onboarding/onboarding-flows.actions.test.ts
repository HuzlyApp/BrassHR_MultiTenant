import { beforeEach, describe, expect, it, vi } from "vitest";
import { duplicateOnboardingFlow, getOnboardingFlowById, updateOnboardingFlow } from "./onboarding-flows";
const mocks = vi.hoisted(() => ({ draft: { nodes: [{ id: "node-a" }], edges: [] }, replace: vi.fn() }));
vi.mock("./flow-steps-sync", () => ({ loadFlowBuilderDraft: async () => mocks.draft, replaceFlowStepsFromDraft: mocks.replace }));
const source = { id: "flow-a", tenant_id: "tenant-a", name: "Nursing W2", library_id: "folder-a", template_id: null, status: "published", created_as_blank: true, builder_draft: {}, profession_id: "profession-a", employment_type: "W2" };
function db(found = true, raced = false, row = source) {
  const calls: Array<[string, ...unknown[]]> = [];
  let selected = ""; let patch: Record<string, unknown> | null = null;
  const q = new Proxy({}, { get: (_, method: string) => {
    if (method === "then") return (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [{ name: source.name }, { name: `${source.name} (copy)` }], error: null }).then(resolve);
    if (method === "maybeSingle") return async () => ({ data: found ? row : null, error: null });
    if (method === "single") return async () => raced ? { data: null, error: { code: "PGRST116" } } : ({ data: { ...source, ...patch, id: selected === "copy" ? "copy-a" : "flow-a" }, error: null });
    return (...args: unknown[]) => { calls.push([method, ...args]); if (method === "insert") { patch = args[0] as Record<string, unknown>; selected = "copy"; } if (method === "update") patch = args[0] as Record<string, unknown>; return q; };
  } });
  return { client: { from: (table: string) => { calls.push(["from", table]); return q; } } as never, calls };
}
beforeEach(() => vi.clearAllMocks());
describe("workflow configuration actions", () => {
  it("autosaves edits to a published flow without replacing live nodes or steps", async () => {
    const {client, calls} = db();
    const edited = {nodes: [{id: "edited-node"}], edges: []} as never;
    expect(await updateOnboardingFlow(client, "tenant-a", "flow-a", {builderDraft: edited, updatedBy: "staff-a"})).toMatchObject({builderDraft: edited, status: "published"});
    expect(calls.find(([method]) => method === "update")?.[1]).toMatchObject({builder_draft: {...mocks.draft, pending_builder_draft: edited}});
    expect(mocks.replace).not.toHaveBeenCalled();
  });
  it("stores customized step titles in pending_builder_draft so the editor can reload them (BUG-466)", async () => {
    const customized = {
      nodes: [{ id: "skill-1", stepId: "skill-qualification-assessment", label: "Custom skill name" }],
      edges: [],
    } as never;
    const { client, calls } = db();
    const saved = await updateOnboardingFlow(client, "tenant-a", "flow-a", {
      builderDraft: customized,
      updatedBy: "staff-a",
    });
    expect(saved.builderDraft).toEqual(customized);
    expect(calls.find(([method]) => method === "update")?.[1]).toMatchObject({
      builder_draft: {
        ...mocks.draft,
        pending_builder_draft: customized,
      },
    });
    expect(mocks.replace).not.toHaveBeenCalled();
  });
  it("reloads pending edits only in the editor while runtime readers keep the published draft", async () => {
    const edited = {nodes: [{id: "edited-node"}], edges: []};
    const {client} = db(true, false, {...source, builder_draft: {...mocks.draft, pending_builder_draft: edited}});
    expect((await getOnboardingFlowById(client, "tenant-a", "flow-a"))?.builderDraft).toEqual(mocks.draft);
    expect((await getOnboardingFlowById(client, "tenant-a", "flow-a", {includePendingDraft: true}))?.builderDraft).toEqual(edited);
  });
  it("strips pending_builder_draft from publishedBuilderDraft (BUG-466)", async () => {
    const { publishedBuilderDraft } = await import("./onboarding-flows");
    const edited = { nodes: [{ id: "edited-node" }], edges: [] };
    expect(
      publishedBuilderDraft({
        nodes: [{ id: "published-node" }],
        edges: [{ id: "e1", source: "a", target: "b" }],
        pending_builder_draft: edited,
      })
    ).toEqual({
      nodes: [{ id: "published-node" }],
      edges: [{ id: "e1", source: "a", target: "b" }],
    });
  });
  it("publishes pending edits explicitly and removes the pending envelope", async () => {
    const edited = {nodes: [{id: "edited-node"}], edges: []};
    const {client, calls} = db(true, false, {...source, builder_draft: {...mocks.draft, pending_builder_draft: edited}});
    await updateOnboardingFlow(client, "tenant-a", "flow-a", {status: "published", updatedBy: "staff-a"});
    expect(calls.find(([method]) => method === "update")?.[1]).toMatchObject({builder_draft: edited});
    expect(mocks.replace).toHaveBeenCalledWith(client, "flow-a", edited);
  });
  it("rejects a stale workflow revision before changing the flow or steps", async () => {
    const { client, calls } = db();
    await expect(updateOnboardingFlow(client, "tenant-a", "flow-a", { expectedUpdatedAt: "stale-revision", updatedBy: "staff-a" })).rejects.toThrow(/another tab/);
    expect(calls.some(([method]) => method === "update")).toBe(false);
    expect(mocks.replace).not.toHaveBeenCalled();
  });
  it("rejects a concurrent update that wins between the read and write", async () => {
    const { client } = db(true, true);
    await expect(updateOnboardingFlow(client, "tenant-a", "flow-a", { updatedBy: "staff-a" })).rejects.toThrow(/another tab/);
    expect(mocks.replace).not.toHaveBeenCalled();
  });
  it("duplicates tenant configuration into a uniquely named unpublished flow without copying candidate progress", async () => {
    const { client, calls } = db();
    expect(await duplicateOnboardingFlow(client, "tenant-a", "flow-a", "staff-a")).toMatchObject({ id: "copy-a", name: "Nursing W2 (copy 2)", status: "unpublished", employmentType: "W2", professionId: "profession-a" });
    expect(calls).toContainEqual(["eq", "tenant_id", "tenant-a"]);
    expect(calls.find(([method]) => method === "insert")?.[1]).toMatchObject({ tenant_id: "tenant-a", builder_draft: mocks.draft, created_by: "staff-a" });
    expect(mocks.replace).toHaveBeenCalledWith(client, "copy-a", mocks.draft);
    expect(calls.filter(([method]) => method === "from").every(([, table]) => table === "onboarding_flows")).toBe(true);
  });
  it("does not copy an unavailable or foreign flow", async () => {
    const { client, calls } = db(false);
    await expect(duplicateOnboardingFlow(client, "tenant-a", "foreign-flow", "staff-a")).rejects.toThrow("Flow not found");
    expect(calls.some(([method]) => method === "insert")).toBe(false);
  });
  it("unpublishes with tenant and flow filters without changing candidate instances or the draft", async () => {
    const { client, calls } = db();
    expect(await updateOnboardingFlow(client, "tenant-a", "flow-a", { status: "unpublished", updatedBy: "staff-a" })).toMatchObject({ status: "unpublished" });
    expect(calls).toContainEqual(["eq", "tenant_id", "tenant-a"]);
    expect(calls).toContainEqual(["eq", "id", "flow-a"]);
    expect(mocks.replace).not.toHaveBeenCalled();
  });
  it("keeps autosaved edits out of the published snapshot", async () => {
    const { client, calls } = db();
    await updateOnboardingFlow(client, "tenant-a", "flow-a", { builderDraft: mocks.draft as never, updatedBy: "staff-a" });
    expect(calls.find(([method]) => method === "update")?.[1]).not.toHaveProperty("published_builder_draft");
  });
  it("does not expose an autosaved builder draft to applicants without a published snapshot", async () => {
    const { client } = db();
    expect(await getOnboardingFlowById(client, "tenant-a", "flow-a", { publishedOnly: true })).toBeNull();
  });
  it("replaces the published snapshot only on explicit publish", async () => {
    const { client, calls } = db();
    await updateOnboardingFlow(client, "tenant-a", "flow-a", { builderDraft: mocks.draft as never, publish: true, updatedBy: "staff-a" });
    expect(calls.find(([method]) => method === "update")?.[1]).toHaveProperty("published_builder_draft", mocks.draft);
  });
});
