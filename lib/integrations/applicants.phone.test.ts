import { describe, expect, it, vi } from "vitest";
import { searchInboundApplicant } from "./applicants";

describe("inbound phone lookup", () => {
  it.each(["(919) 555-0183", "9195550183", "+19195550183", "1-919-555-0183", "919.555.0183"])("finds a profile beyond the old unfiltered 50-worker cutoff: %s", async (phone) => {
    const calls: Array<[string,unknown]> = [];
    const profile = {id:"profile-a",worker_id:"worker-a",first_name:"QA",last_name:"Tester",phone:"(919) 555-0183",email:"qa@example.com"};
    const queries: Array<{ ilike: ReturnType<typeof vi.fn> }> = [];
    const from=vi.fn((table: string) => {
    const query = {select:vi.fn().mockReturnThis(),eq:vi.fn((key,value) => {calls.push([key,value]);return query;}),
      ilike:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),
      then:(resolve:(value:unknown)=>unknown) => Promise.resolve({data:table === "worker" ? [{...profile,id:"worker-a"}] : [profile],error:null}).then(resolve),
      maybeSingle:vi.fn().mockResolvedValue({data:{id:"applicant-a"},error:null})};
    queries.push(query); return query;
    });
    const result=await searchInboundApplicant({from} as never,"tenant-a",new URLSearchParams({phone}));
    expect(result).toMatchObject({applicant_id:"applicant-a",phone:"(919) 555-0183"});
    expect(queries[0].ilike).toHaveBeenCalledWith("phone","%9%1%9%5%5%5%0%1%8%3%");
    expect(calls.filter(([key])=>key==="tenant_id")).toEqual([["tenant_id","tenant-a"],["tenant_id","tenant-a"],["tenant_id","tenant-a"]]);
    expect(from).toHaveBeenCalledWith("worker");
  });
  it.each(["two profiles", "profile and another worker", "two workers", "truncated lookup"])("BUG-519 rejects an ambiguous phone: %s", async scenario => {
    const profile = { id: "profile-a", worker_id: "worker-a", phone: "9195550183", email: "qa@example.invalid" };
    const profiles = scenario === "two profiles" ? [profile, {...profile,id:"profile-b",worker_id:"worker-b"}] : scenario === "two workers" ? [] : scenario === "truncated lookup" ? Array.from({length:51},(_,index)=>({...profile,id:String(index),phone:"191955501831"})) : [profile];
    const workers = scenario === "two workers" ? [{id:"worker-a",phone:profile.phone},{id:"worker-b",phone:profile.phone}] : scenario === "profile and another worker" ? [{id:"worker-b",phone:profile.phone}] : [];
    const from = vi.fn((table: string) => {
      const query = {select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),ilike:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),then:(resolve:(value:unknown)=>unknown)=>Promise.resolve({data:table==="worker"?workers:profiles,error:null}).then(resolve)};
      return query;
    });
    await expect(searchInboundApplicant({from} as never,"tenant-a",new URLSearchParams({phone:profile.phone}))).rejects.toMatchObject({code:"CONFLICT",message:expect.stringContaining("Search by email")});
    expect(from).not.toHaveBeenCalledWith("applicants");
  });
});
