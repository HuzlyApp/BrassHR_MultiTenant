import { describe, expect, it, vi } from "vitest";
import { searchInboundApplicant } from "./applicants";

describe("inbound phone lookup", () => {
  it.each(["(919) 555-0183", "9195550183", "+19195550183", "1-919-555-0183", "919.555.0183"])("finds a profile beyond the old unfiltered 50-worker cutoff: %s", async (phone) => {
    const calls: Array<[string,unknown]> = [];
    const profile = {id:"profile-a",worker_id:"worker-a",first_name:"QA",last_name:"Tester",phone:"(919) 555-0183",email:"qa@example.com"};
    const query = {select:vi.fn().mockReturnThis(),eq:vi.fn((key,value) => {calls.push([key,value]);return query;}),
      ilike:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),
      then:(resolve:(value:unknown)=>unknown) => Promise.resolve({data:[profile],error:null}).then(resolve),
      maybeSingle:vi.fn().mockResolvedValue({data:{id:"applicant-a"},error:null})};
    const from=vi.fn(() => query);
    const result=await searchInboundApplicant({from} as never,"tenant-a",new URLSearchParams({phone}));
    expect(result).toMatchObject({applicant_id:"applicant-a",phone:"(919) 555-0183"});
    expect(query.ilike).toHaveBeenCalledWith("phone","%9%1%9%5%5%5%0%1%8%3%");
    expect(calls.filter(([key])=>key==="tenant_id")).toEqual([["tenant_id","tenant-a"],["tenant_id","tenant-a"]]);
    expect(from).not.toHaveBeenCalledWith("worker");
  });
});
