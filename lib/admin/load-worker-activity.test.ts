import { describe, expect, it } from "vitest";
import { dedupeNoteCreatedActivityRows, loadWorkerActivity } from "./load-worker-activity";

describe("BUG-517 note activity dedupe", () => {
  it("keeps one Note Created row when the same note appears from worker and job_application merges", () => {
    const rows = dedupeNoteCreatedActivityRows([
      {
        id: "modern",
        action: "note.created",
        details: { note_id: "note-1", snippet: "Hello" },
        created_at: "2026-12-03T11:40:51Z",
      },
      {
        id: "legacy-app",
        action: "note.created",
        details: { note_id: "note-1", snippet: "Hello" },
        created_at: "2026-12-03T11:40:51Z",
      },
      {
        id: "other",
        action: "note.created",
        details: { note_id: "note-2", snippet: "Other" },
        created_at: "2026-12-03T11:41:00Z",
      },
    ]);
    expect(rows.map((row) => row.id)).toEqual(["modern", "other"]);
  });
});

describe("BUG-444 workflow audit visibility", () => {
  it("resolves document actors from both audit schemas within the current tenant", async () => {
    const calls: unknown[] = [];
    const db = { from: (table: string) => {
      const data = table === "users" ? [{ id: "staff-a", first_name: "Carl", last_name: "QA" }]
        : table === "activity_log" ? [{ id: "modern", actor_user_id: "staff-a", action: "worker.document.uploaded", metadata: { file_name: "resume.pdf" }, created_at: "2026-02-02" }]
        : [{ id: "legacy", user_id: "former-user", action: "worker.document.view", details: { file_name: "id.pdf" }, created_at: "2026-02-01" }];
      const chain: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve({ data, error: null }) : (...args: unknown[]) => { calls.push([table, key, ...args]); return chain; } });
      return chain;
    } };
    const result = await loadWorkerActivity(db as never, "tenant-a", "worker-a");
    expect(result.data[0]).toMatchObject({ details: { file_name: "resume.pdf" }, actor_user_id: "staff-a", actor_name: "Carl QA" });
    expect(result.data[1]).toMatchObject({ details: { file_name: "id.pdf" }, actor_user_id: "former-user", actor_name: null });
    expect(calls).toContainEqual(["users", "eq", "tenant_id", "tenant-a"]);
  });
  it("shows one created event per note while preserving different notes and note edits", async () => {
    const rows = [
      { id: "1", action: "note.created", metadata: { note_id: "same" }, created_at: "2026-02-01" },
      { id: "2", action: "note.created", metadata: { note_id: "same" }, created_at: "2026-02-02" },
      { id: "3", action: "note.updated", metadata: { note_id: "same" }, created_at: "2026-02-03" },
      { id: "4", action: "note.created", metadata: { note_id: "different" }, created_at: "2026-02-04" },
    ];
    const db = { from: (table: string) => {
      const chain: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve({ data: table === "activity_log" ? rows : [], error: null }) : () => chain }); return chain;
    } };
    const result = await loadWorkerActivity(db as never, "tenant-a", "worker-a");
    expect(result.data.map(row => row.id)).toEqual(["4", "3", "2"]);
  });
  it("returns on-behalf workflow events from the modern audit table alongside legacy rows", async () => {
    const calls: unknown[] = [];
    const db = { from: (table: string) => {
      const data = table === "activity_log" ? [{ id: "modern", action: "workflow_step.staff_complete", entity_type: "applicant_workflow_step_record", entity_id: "record-a", metadata: { worker_id: "worker-a", on_behalf_of_candidate: true }, created_at: "2026-02-01" }]
        : [{ id: "legacy", action: "worker.profile.view", entity_type: "worker", entity_id: "worker-a", details: {}, created_at: "2026-01-01" }];
      const chain: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve({ data, error: null }) : (...args: unknown[]) => { calls.push([table, key, ...args]); return chain; } }); return chain;
    } };
    const result = await loadWorkerActivity(db as never, "tenant-a", "worker-a");
    expect(result.data.map(row => row.id)).toEqual(["modern", "legacy"]);
    expect(result.data[0].details).toMatchObject({ on_behalf_of_candidate: true });
    for (const table of ["activity_log", "activity_logs"]) expect(calls).toContainEqual([table, "eq", "tenant_id", "tenant-a"]);
    expect(calls).toContainEqual(["activity_log", "or", "entity_id.eq.worker-a,metadata->>worker_id.eq.worker-a"]);
  });

  it("resolves staff actor names for document view and upload events (BUG-410)", async () => {
    const db = {
      from: (table: string) => {
        const data =
          table === "activity_log"
            ? [
                {
                  id: "doc-view-1",
                  action: "worker.document.view",
                  entity_type: "worker",
                  entity_id: "worker-a",
                  actor_user_id: "recruiter-1",
                  metadata: { file_name: "Resume.pdf" },
                  created_at: "2026-02-02",
                },
              ]
            : table === "users"
              ? [{ id: "recruiter-1", first_name: "Alex", last_name: "Morgan", email: "alex@example.com" }]
              : [];
        const chain: object = new Proxy(
          {},
          {
            get: (_, key) =>
              key === "then"
                ? (resolve: (value: unknown) => void) => resolve({ data, error: null })
                : () => chain,
          }
        );
        return chain;
      },
    };
    const result = await loadWorkerActivity(db as never, "tenant-a", "worker-a");
    expect(result.data[0]).toMatchObject({
      id: "doc-view-1",
      action: "worker.document.view",
      actor_name: "Alex Morgan",
    });
  });
});
