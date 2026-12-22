import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ applications: vi.fn(), resumes: vi.fn(), documents: vi.fn(), queries: [] as Array<{ table: string; columns: string; filters: unknown[][] }> }));
vi.mock("@/lib/applicant-portal/list-worker-job-applications", () => ({ listWorkerJobApplications: mocks.applications }));
vi.mock("@/lib/applicant-portal/worker-resume-service", () => ({ listWorkerResumesForApplicant: mocks.resumes }));
vi.mock("@/lib/applicant-portal/worker-document-service", () => ({ listWorkerDocumentsForApplicant: mocks.documents }));
vi.mock("@/lib/applicant-portal/worker-profile-photo", () => ({ resolveWorkerProfilePhotoUrl: async () => null }));
import { loadCandidateProfile } from "./load-candidate-profile";
const client = { from(table: string) {
 const record={ table, columns: "", filters: [] as unknown[][] }; mocks.queries.push(record);
 const result=()=>({ data: table === "worker" ? { id: "worker-a", tenant_id: "tenant-a", first_name: "Ana", status: "new" } : [], error: null });
 const q={ select: (columns: string)=>{record.columns=columns;return q;}, eq: (...args: unknown[])=>{record.filters.push(args);return q;}, order:()=>q, limit:()=>q, in:()=>q, or:()=>q,
 maybeSingle:async()=>result(), then:(resolve:(x:unknown)=>unknown)=>Promise.resolve(result()).then(resolve) };
 return q;
} } as unknown as SupabaseClient;
beforeEach(()=>{ vi.clearAllMocks(); mocks.queries=[]; mocks.applications.mockResolvedValue([]); mocks.resumes.mockResolvedValue([]); mocks.documents.mockResolvedValue([]); });
describe("candidate profile active tab datasets",()=>{
 it("loads Applications without documents, activity history or resume text",async()=>{
  await loadCandidateProfile(client,{workerId:"worker-a",tenantId:"tenant-a",view:"applications"});
  expect(mocks.resumes).not.toHaveBeenCalled(); expect(mocks.documents).not.toHaveBeenCalled();
  expect(mocks.queries.map(q=>q.table)).toEqual(["worker"]);
  expect(mocks.applications).toHaveBeenCalledWith(client,expect.anything(),{includeStatusNotes:true,includeResumes:true});
 });
 it("loads document associations only for Documents",async()=>{
  await loadCandidateProfile(client,{workerId:"worker-a",tenantId:"tenant-a",view:"documents"});
  expect(mocks.resumes).toHaveBeenCalledTimes(1);expect(mocks.documents).toHaveBeenCalledTimes(1);
  expect(mocks.queries.map(q=>q.table)).toEqual(["worker"]);
  expect(mocks.applications).toHaveBeenCalledWith(client,expect.anything(),{includeStatusNotes:false,includeResumes:false});
 });
 it("scopes Activity history and worker reads to the validated tenant",async()=>{
  await loadCandidateProfile(client,{workerId:"worker-a",tenantId:"tenant-a",view:"activity"});
  expect(mocks.resumes).not.toHaveBeenCalled();expect(mocks.documents).not.toHaveBeenCalled();
  for(const q of mocks.queries)expect(q.filters).toContainEqual(["tenant_id","tenant-a"]);
  expect(mocks.queries.map(q=>q.table)).toContain("activity_logs");
 });
});
