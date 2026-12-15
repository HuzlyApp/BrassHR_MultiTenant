import { describe, expect, it } from "vitest";
import { collapseRepeatedProfileViews } from "./humanize-activity-action";
describe("candidate history profile view noise", () => {
  it("preserves distinct staff views in the same minute", () => {
    const rows = ["staff-a", "staff-b", "staff-a"].map(actor_user_id => ({ action: "worker.profile.view", created_at: "2026-11-26T12:00:59Z", actor_user_id }));
    expect(collapseRepeatedProfileViews(rows)).toEqual(rows.slice(0, 2));
  });
  it("collapses repeated reads within one minute without removing meaningful actions or changing audit data", () => {
    const rows = [
      { action: "worker.profile.view", created_at: "2026-11-26T12:00:59Z" },
      { action: "worker.profile.view", created_at: "2026-11-26T12:00:01Z" },
      { action: "worker.status.change", created_at: "2026-11-26T12:00:01Z" },
      { action: "worker.profile.view", created_at: "2026-11-26T11:59:59Z" },
    ];
    expect(collapseRepeatedProfileViews(rows)).toEqual([rows[0], rows[2], rows[3]]);
    expect(rows).toHaveLength(4);
  });
});

it("BUG-222 shows one daily profile read per known staff member while preserving all meaningful changes", () => {
 const rows = [
  {action: "worker.profile.view",created_at: "2026-12-16T12:00:00Z",actor_user_id: "staff-a",entity_id: "worker-a"},
  {action: "worker.profile.view",created_at: "2026-12-16T06:00:00Z",actor_user_id: "staff-a",entity_id: "worker-a"},
  {action: "worker.note.create",created_at: "2026-12-16T05:00:00Z",actor_user_id: "staff-a",entity_id: "worker-a"},
  {action: "worker.profile.view",created_at: "2026-12-16T04:00:00Z",actor_user_id: "staff-b",entity_id: "worker-a"},
  {action: "worker.profile.view",created_at: "2026-12-15T12:00:00Z",actor_user_id: "staff-a",entity_id: "worker-a"},
  {action: "worker.profile.view",created_at: "2026-12-16T03:00:00Z",actor_user_id: "staff-a",entity_id: "worker-b"},
 ];
 expect(collapseRepeatedProfileViews(rows)).toEqual([rows[0],...rows.slice(2)]);expect(rows).toHaveLength(6);
});
it("BUG-222 collapses repeated checklist reads separately from profile reads", () => {
 const rows = ["worker.checklist.view","worker.checklist.view","worker.profile.view"].map(action=>({action,created_at:"2026-12-16T12:00:00Z",actor_user_id:"staff-a"}));
 expect(collapseRepeatedProfileViews(rows)).toEqual([rows[0],rows[2]]);
});
