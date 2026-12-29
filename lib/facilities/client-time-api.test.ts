import { beforeEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { clientTimeRequest } from "./client-time-api";
const state=vi.hoisted(()=>({role:"client_admin",denied:false,tenant:"verified-tenant" as string|null,enabled:true,rpc:vi.fn()}));
vi.mock("@/lib/auth/api-session",()=>({requireStaffApiSession:async()=>state.denied?NextResponse.json({error:"Unauthorized"},{status:401}):{userId:"verified-actor",authUser:{id:"verified-actor"},role:state.role}}));
vi.mock("@/lib/email-templates/resolve-effective-tenant",()=>({resolveEffectiveAdminTenantId:async()=>state.tenant}));
vi.mock("@/lib/tenant/edition-features",()=>({loadTenantFeatures:async()=>({edition:"staffing",features:{timesheets:state.enabled}})}));
vi.mock("@/lib/supabase/service-role",()=>({createServiceRoleClient:()=>({rpc:state.rpc})}));
const id="11111111-1111-4111-8111-111111111111";
const request=(body:unknown)=>new Request(`https://test/api/admin/facility-portal/time/timesheets/${id}/approve`,{method:"POST",body:JSON.stringify(body)});
beforeEach(()=>{state.role="client_admin";state.denied=false;state.tenant="verified-tenant";state.enabled=true;state.rpc.mockReset().mockResolvedValue({data:{records:[]},error:null});});
it.each(["client_portal","client_admin","facility_manager"])("allows %s reads using only the verified actor and tenant",async role=>{
  state.role=role;
  const response=await clientTimeRequest(new Request("https://test/api/admin/facility-portal/time/clock-ins?start=2027-01-04&end=2027-01-10&page=2"),"clock-ins");
  expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(state.rpc).toHaveBeenCalledWith("client_time_portal",{p_actor:"verified-actor",p_tenant:"verified-tenant",p_action:"clock-ins",p_payload:{start:"2027-01-04",end:"2027-01-10",page:2,limit:25}});
});
it("denies unauthenticated, internal, unresolved-tenant and disabled-feature requests",async()=>{
  const get=()=>clientTimeRequest(new Request("https://test/api/admin/facility-portal/time/timesheets"),"timesheets");
  state.denied=true;expect((await get()).status).toBe(401);
  state.denied=false;state.role="admin";expect((await get()).status).toBe(403);
  state.role="client_admin";state.tenant=null;expect((await get()).status).toBe(403);
  state.tenant="verified-tenant";state.enabled=false;expect((await get()).status).toBe(403);
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each(["tenantId=forged","start=2027-02-30","start=2027-01-10&end=2027-01-01","start=2025-01-01&end=2027-01-01","page=-1","limit=101","status=forged"])("rejects invalid or injected filters %s",async query=>{
  expect((await clientTimeRequest(new Request(`https://test/api/admin/facility-portal/time/timesheets?${query}`),"timesheets")).status).toBe(422);
  expect(state.rpc).not.toHaveBeenCalled();
});
it("validates review versions and rejects blank reasons and actor injection",async()=>{
  for(const body of [{},{expectedUpdatedAt:"yesterday"},{expectedUpdatedAt:"2027-01-04T00:00:00Z",notes:" "},{expectedUpdatedAt:"2027-01-04T00:00:00Z",actorId:"forged"}])
    expect((await clientTimeRequest(request(body),"reject",id)).status).toBe(422);
  expect(state.rpc).not.toHaveBeenCalled();
});
it("delegates explicitly granted Manager approval to live database authorization",async()=>{
  state.role="facility_manager";
  const body={expectedUpdatedAt:"2027-01-04T00:00:00Z",notes:"Correct clock-out"};
  expect((await clientTimeRequest(request(body),"reject",id)).status).toBe(200);
  expect(state.rpc).toHaveBeenCalledWith("client_time_portal",expect.objectContaining({p_actor:"verified-actor",p_payload:{...body,id},p_action:"reject"}));
});
it("denies Client review before invoking the database", async () => {
  state.role="client_portal";
  expect((await clientTimeRequest(request({expectedUpdatedAt:"2027-01-04T00:00:00Z"}),"approve",id)).status).toBe(403);
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each([["42501",403],["40001",409],["P0001",409],["22023",422]])("returns safe authorization/conflict/validation error %s",async(code,status)=>{
  state.rpc.mockResolvedValue({data:null,error:{code,message:"private SQL details"}});
  const response=await clientTimeRequest(request({expectedUpdatedAt:"2027-01-04T00:00:00Z"}),"approve",id);
  expect(response.status).toBe(status);expect(await response.text()).not.toContain("private SQL");
});
