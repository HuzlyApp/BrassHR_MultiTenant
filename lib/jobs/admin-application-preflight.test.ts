import { beforeEach, describe, expect, it, vi } from "vitest";
import { validateAdminJobApplication } from "./service";
import { assertTenantCanOperate, evaluateServiceAreaWithDb, recordWorkLocationConfirmation } from "@/lib/service-area/db";
import { getOnboardingFlowById } from "@/lib/onboarding/onboarding-flows";
vi.mock("@/lib/service-area/db", () => ({assertTenantCanOperate:vi.fn(),evaluateServiceAreaWithDb:vi.fn(),recordWorkLocationConfirmation:vi.fn()}));
vi.mock("@/lib/onboarding/onboarding-flows", () => ({getOnboardingFlowById:vi.fn()}));
const input={tenantId:"tenant-a",jobRequisitionId:"job-a",workLocation:{country:"US",city:"Charlotte",state:"NC",locationType:"onsite" as const}};
function db(status="open") {
  const q={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:{id:"job-a",workflow_id:"flow-a",status},error:null})};
  return {from:vi.fn(()=>q),q};
}
beforeEach(()=>{
  vi.resetAllMocks();
  vi.mocked(evaluateServiceAreaWithDb).mockResolvedValue({allowed:true,reasonCode:"ok"} as never);
  vi.mocked(getOnboardingFlowById).mockResolvedValue({id:"flow-a",status:"published",builderDraft:{nodes:[{id:"step-a"}]}} as never);
});
describe("read-only admin application preflight",()=>{
  it.each(["draft","closed","archived"])("rejects %s jobs before writes",async(status)=>{
    const s=db(status);
    await expect(validateAdminJobApplication(s as never,input,{preflight:true})).rejects.toMatchObject({code:"JOB_NOT_PUBLISHED"});
    expect(evaluateServiceAreaWithDb).not.toHaveBeenCalled();
    expect(recordWorkLocationConfirmation).not.toHaveBeenCalled();
    expect(s.q.eq).toHaveBeenCalledWith("tenant_id","tenant-a");
  });
  it("rejects service-area holds without writing confirmations",async()=>{
    vi.mocked(evaluateServiceAreaWithDb).mockResolvedValue({allowed:false,reasonCode:"platform_hold"} as never);
    await expect(validateAdminJobApplication(db() as never,input,{preflight:true})).rejects.toMatchObject({code:"platform_hold"});
    expect(evaluateServiceAreaWithDb).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({tenantId:"tenant-a"}),{skipAudit:true,createdBy:undefined});
    expect(recordWorkLocationConfirmation).not.toHaveBeenCalled();
  });
  it("requires a published nonempty workflow",async()=>{
    vi.mocked(getOnboardingFlowById).mockResolvedValue({id:"flow-a",status:"draft"} as never);
    await expect(validateAdminJobApplication(db() as never,input,{preflight:true})).rejects.toMatchObject({code:"WORKFLOW_UNAVAILABLE"});
    expect(recordWorkLocationConfirmation).not.toHaveBeenCalled();
  });
  it("validates an eligible job with no writes",async()=>{
    await expect(validateAdminJobApplication(db() as never,input,{preflight:true})).resolves.toMatchObject({job:{id:"job-a"},assignedFlow:{id:"flow-a"}});
    expect(assertTenantCanOperate).toHaveBeenCalledWith(expect.anything(),"tenant-a");
    expect(recordWorkLocationConfirmation).not.toHaveBeenCalled();
  });
  it("BUG-497 lets an API upload attach to a draft job",async()=>{
    await expect(validateAdminJobApplication(db("draft") as never,input,{preflight:true,allowDraft:true})).resolves.toMatchObject({job:{id:"job-a",status:"draft"}});
    expect(recordWorkLocationConfirmation).not.toHaveBeenCalled();
  });
  it("BUG-497 still rejects a closed job for API uploads",async()=>{
    await expect(validateAdminJobApplication(db("closed") as never,input,{preflight:true,allowDraft:true})).rejects.toMatchObject({code:"JOB_NOT_PUBLISHED"});
  });
});
