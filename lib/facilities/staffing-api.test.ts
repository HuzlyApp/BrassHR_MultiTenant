import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { POST as create, GET as list } from "@/app/api/admin/facility-portal/staff-requests/route";
import { PATCH as update, GET as read } from "@/app/api/admin/facility-portal/staff-requests/[id]/route";
import { POST as cancel } from "@/app/api/admin/facility-portal/staff-requests/[id]/cancel/route";
import { PATCH as processRequest } from "@/app/api/admin/facility-portal/staff-requests/[id]/process/route";
import { POST as submitCandidate } from "@/app/api/admin/facility-portal/staff-requests/[id]/candidates/route";
import { GET as people } from "@/app/api/admin/facility-portal/people/route";
import { facilityManagerPathAllows } from "./manager-path-access";
const state = vi.hoisted(() => ({ denied: false, tenant: "verified-tenant" as string | null, role: "client_admin", rpc: vi.fn(), edition: vi.fn() }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => state.denied ? NextResponse.json({error:"Unauthorized"},{status:401}) : { userId:"verified-actor",role:state.role } }));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({ resolveEffectiveAdminTenantId: async () => state.tenant }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({rpc:state.rpc}) }));
vi.mock("@/lib/tenant/smb-gating", () => ({ requireStaffingEdition: state.edition }));
const id = "11111111-1111-4111-8111-111111111111";
const context = {params:Promise.resolve({id})};
const input = {facilityId:id,position:"Nurse",workersCount:2,startDate:"2027-01-01",endDate:null,notes:"Days"};
const req = (body?: unknown, method="POST", path="staff-requests") => new Request("https://test/api/admin/facility-portal/"+path+(path.includes("?")?"&":"?")+"tenantId=forged&clientId=forged", {method, ...(body===undefined?{}:{body:JSON.stringify(body)})});
beforeEach(() => {
  state.denied=false; state.tenant="verified-tenant"; state.role="client_admin"; state.edition.mockReset().mockResolvedValue(null);
  state.rpc.mockReset().mockResolvedValue({data:{request:{id},requests:[],people:[]},error:null});
});
describe("client staffing HTTP boundary", () => {
  it("creates with only the verified actor and tenant and returns a private response", async () => {
    const response=await create(req(input)); expect(response.status).toBe(201);
    expect(state.rpc).toHaveBeenCalledWith("client_staffing_portal",{p_actor:"verified-actor",p_tenant:"verified-tenant",p_action:"create",p_payload:input});
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });
  it("routes list, read, edit, cancel and people through the same checked boundary", async () => {
    await list(req(undefined,"GET")); await read(req(undefined,"GET"),context);
    await update(req({request:input,version:1},"PATCH"),context);
    await cancel(req({version:1}),context);
    await people(req(undefined,"GET","people?view=existing-staff"));
    expect(state.rpc.mock.calls.map(c=>c[1].p_action)).toEqual(["list","read","update","cancel","people"]);
    for(const call of state.rpc.mock.calls) {expect(call[1].p_actor).toBe("verified-actor");expect(call[1].p_tenant).toBe("verified-tenant");}
  });
  it.each([{...input,tenantId:id},{...input,clientId:id},{...input,status:"filled"},{...input,billRate:75},{...input,payRate:40},{...input,workersCount:0},{...input,workersCount:1.5},{...input,endDate:"2026-12-31"},{...input,startDate:"2027-02-30"}])("rejects injected scope, financial fields, and invalid input %#",async payload=>{
    expect((await create(req(payload))).status).toBe(400);expect(state.rpc).not.toHaveBeenCalled();
  });
  it("rejects unauthenticated, missing tenant, and non-client sessions",async()=>{
    state.denied=true;expect((await list(req(undefined,"GET"))).status).toBe(401);
    state.denied=false;state.tenant=null;expect((await list(req(undefined,"GET"))).status).toBe(403);
    state.tenant="tenant";state.role="facility_manager";expect((await create(req(input))).status).toBe(403);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("keeps fulfillment, job linking and candidate submission unavailable to client accounts",async()=>{
    expect((await processRequest(req({version:1,status:"filled"},"PATCH"),context)).status).toBe(403);
    expect((await submitCandidate(req({candidateId:id,relation:"matched"}),context)).status).toBe(403);
    state.role="recruiter";
    expect((await processRequest(req({version:1,status:"in_progress"},"PATCH"),context)).status).toBe(200);
    expect(state.rpc).toHaveBeenCalledWith("client_staffing_portal",expect.objectContaining({p_action:"process"}));
  });
  it.each([["42501",403],["P0002",404],["40001",409],["23514",400],["XX000",500]])("maps SQL %s without exposing its details", async(code,status)=>{
    state.rpc.mockResolvedValue({error:{code,message:"secret database details"},data:null});
    const response=await list(req(undefined,"GET"));expect(response.status).toBe(status);
    expect(JSON.stringify(await response.json())).not.toContain("secret database details");
  });
  it("blocks SMB access before executing the RPC",async()=>{
    state.edition.mockResolvedValue(NextResponse.json({error:"Unavailable"},{status:403}));
    expect((await list(req(undefined,"GET"))).status).toBe(403);expect(state.rpc).not.toHaveBeenCalled();
  });
  it("keeps only the intended request verbs and paths available to clients",()=>{
    const base="/api/admin/facility-portal/staff-requests";
    for(const [path,method] of [[base,"POST"],[base+"/"+id,"PATCH"],[base+"/"+id+"/cancel","POST"],["/api/admin/facility-portal/people","GET"]])
      expect(facilityManagerPathAllows(path,method,"client_admin")).toBe(true);
    for(const [path,method] of [[base+"/"+id+"/process","PATCH"],[base+"/"+id+"/candidates","POST"],[base+"/"+id,"DELETE"],[base+"/bad","GET"],[base,"PUT"]])
      expect(facilityManagerPathAllows(path,method,"client_admin")).toBe(false);
    expect(facilityManagerPathAllows(base,"POST","facility_manager")).toBe(false);
  });
});
