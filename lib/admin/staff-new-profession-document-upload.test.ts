import { beforeEach, expect, it, vi } from "vitest";
import { saveStaffNewProfessionDocumentUpload } from "./staff-document-upload";

const state = vi.hoisted(() => ({
  fields: [] as Array<Record<string, unknown>>, uploads: [] as Array<Record<string, unknown>>,
  storageFailure: false, writeFailure: false, activationFailure: false,
}));
vi.mock("@/lib/professions/profession-documents", async original => ({
  ...await original<typeof import("@/lib/professions/profession-documents")>(),
  listProfessionDocuments: async () => new Map([["profession-a", state.fields.filter(row => row.is_active).map(row => ({
    id: row.id, name: row.name, hasExpiration: row.has_expiration,
  }))]]),
  countWorkerProfessionDocumentFiles: async () => 0,
}));
beforeEach(() => {
  state.fields = []; state.uploads = [];
  state.storageFailure = false; state.writeFailure = false; state.activationFailure = false;
});
function database() {
  return {
    storage: { from: () => ({ upload: async () => ({ error: state.storageFailure ? { message: "storage unavailable" } : null }) }) },
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      const query = {
        select: () => query, or: () => query, order: () => query, limit: () => query,
        eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
        maybeSingle: async () => ({ data: table === "tenant_professions" ? { id: "profession-a" }
          : state.fields.find(row => filters.every(([key, value]) => row[key] === value)), error: null }),
        insert: async (row: Record<string, unknown>) => {
          if (table === "tenant_profession_documents") state.fields.push(row);
          else if (!state.writeFailure) state.uploads.push(row);
          return { error: table === "worker_profession_document_uploads" && state.writeFailure ? { message: "database unavailable" } : null };
        },
        update: (patch: Record<string, unknown>) => ({
          eq(key: string, value: unknown) { filters.push([key, value]); return this; },
          then(resolve: (value: unknown) => void) {
            expect(state.uploads).toHaveLength(1);
            if (!state.activationFailure) {
              state.fields.filter(row => filters.every(([key, value]) => row[key] === value)).forEach(row => Object.assign(row, patch));
            }
            resolve({ error: state.activationFailure ? { message: "activation unavailable" } : null });
          },
        }),
        then: (resolve: (value: unknown) => void) => resolve({ data: [], error: null }),
      };
      return query;
    },
  } as never;
}
const input = () => ({
  tenantId: "tenant-a", workerId: "worker-a", actorUserId: "staff-a", professionId: "profession-a",
  document: { name: "QA certificate", documentKind: "certificate" as const, isRequired: true, hasExpiration: false },
  file: new File(["%PDF-1.4\n%%EOF"], "certificate.pdf", { type: "application/pdf" }),
});

it("activates only the exact candidate field after its uploaded file is saved", async () => {
  expect(await saveStaffNewProfessionDocumentUpload(database(), input())).toMatchObject({ ok: true });
  expect(state.fields[0]).toMatchObject({ is_active: true, tenant_id: "tenant-a", worker_id: "worker-a", created_by: "staff-a" });
  expect(state.uploads[0].profession_document_id).toBe(state.fields[0].id);
});
it.each(["storageFailure", "writeFailure"] as const)("never exposes a Requested slot on %s", async failure => {
  state[failure] = true;
  expect(await saveStaffNewProfessionDocumentUpload(database(), input())).toMatchObject({ ok: false });
  expect(state.fields.every(row => !row.is_active)).toBe(true);
});
it("keeps a slot hidden if activation fails instead of rolling back another tab's documents", async () => {
  state.activationFailure = true;
  await expect(saveStaffNewProfessionDocumentUpload(database(), input())).rejects.toMatchObject({ message: "activation unavailable" });
  expect(state.fields[0].is_active).toBe(false);
  expect(state.uploads).toHaveLength(1);
});
it("reuses the existing slot on retry after a successful upload's response is lost", async () => {
  const db = database();
  const first = await saveStaffNewProfessionDocumentUpload(db, input());
  const retry = await saveStaffNewProfessionDocumentUpload(db, input());
  expect(first.ok && retry.ok && retry.professionDocumentId).toBe(first.ok && first.professionDocumentId);
  expect(state.fields).toHaveLength(1);
});
