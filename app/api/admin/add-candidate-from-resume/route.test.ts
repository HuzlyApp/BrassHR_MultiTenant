import {beforeEach,expect,it,vi} from "vitest";
import {NextRequest,NextResponse} from "next/server";
import {POST} from "./route";
import {requireStaffApiSession} from "@/lib/auth/api-session";
import {adminAddCandidateFromResume} from "@/lib/jobs/admin-add-candidate-from-resume";
vi.mock("next/server",async(importOriginal)=>({...await importOriginal<typeof import("next/server")>(),after:vi.fn()}));
vi.mock("@/lib/auth/api-session",()=>({requireStaffApiSession:vi.fn()}));
vi.mock("@/lib/jobs/admin-add-candidate-from-resume",()=>({adminAddCandidateFromResume:vi.fn()}));
vi.mock("@/lib/jobs/tenant",()=>({resolveStaffTenantId:vi.fn(async()=>"tenant-a")}));
vi.mock("@/lib/security/rate-limit",()=>({enforceRateLimit:vi.fn(async()=>null),envRateLimit:()=>400}));
vi.mock("@/lib/supabase/service-role",()=>({createServiceRoleClient:()=>({})}));
vi.mock("@/lib/resolve-app-origin",()=>({resolveApplicantEmailAppOrigin:()=>"https://qa.example"}));
beforeEach(()=>{
 vi.resetAllMocks();
 vi.mocked(requireStaffApiSession).mockResolvedValue({userId:"staff-a",role:"admin",devBypass:false} as never);
 vi.mocked(adminAddCandidateFromResume).mockResolvedValue({applicationId:"app-a",applicantProfileId:"profile-a",candidateName:"QA Tester",jobTitle:"QA job",portalEmail:{sent:false},autoQuickMatch:null});
});
function request(preview:string) {
 const form=new FormData();form.set("jobId","job-a");form.set("resumeText","QA-TEST synthetic resume text");form.set("reviewedResume",preview);
 return new NextRequest("https://qa.example/api/admin/add-candidate-from-resume",{method:"POST",body:form});
}
it("requires verified staff before accepting a reviewed preview",async()=>{
 vi.mocked(requireStaffApiSession).mockResolvedValue(NextResponse.json({},{status:401}));
 expect((await POST(request("{}"))).status).toBe(401);
 expect(adminAddCandidateFromResume).not.toHaveBeenCalled();
});
it.each(["[]","bad json","null","x".repeat(128*1024+1)])("rejects malformed reviewed preview",async(value)=>{
 expect((await POST(request(value))).status).toBe(400);
 expect(adminAddCandidateFromResume).not.toHaveBeenCalled();
});
it("normalizes preview fields and preserves authenticated tenant/staff ownership",async()=>{
 expect((await POST(request(JSON.stringify({firstName:"Jane",lastName:"Doe",email:"jane@example.com",city:"Austin",skills:["ICU",false],tenantId:"foreign",worker_id:"foreign"})))).status).toBe(201);
 const input=vi.mocked(adminAddCandidateFromResume).mock.calls[0][1];
 expect(input).toMatchObject({tenantId:"tenant-a",staffUserId:"staff-a",reviewedResume:{first_name:"Jane",city:"Austin",skills:["ICU"]}});
 expect(input.reviewedResume).not.toHaveProperty("tenantId");
 expect(input.reviewedResume).not.toHaveProperty("worker_id");
});
