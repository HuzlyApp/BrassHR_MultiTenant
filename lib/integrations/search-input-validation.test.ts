import {expect,it,vi} from "vitest";
import {searchInboundJob} from "./jobs";
import {searchInboundApplicant,uploadInboundApplicantResume} from "./applicants";
import {validateInboundSearchText} from "./http";
vi.mock("@/lib/jobs/service",()=>({}));
vi.mock("@/lib/jobs/admin-add-candidate-from-resume",()=>({}));
vi.mock("@/lib/jobs/ensure-admin-candidate-worker",()=>({}));
vi.mock("@/lib/interviews/ensure-applicant",()=>({}));
vi.mock("@/lib/onboarding/sync-worker-primary-resume-path",()=>({}));
it.each(["QA OR 1=1--","qa or  1 = 1 --","QA AND 2=2--"])("returns a validation error before any database request: %s",async(value)=>{
 const from=vi.fn();const sb={from} as never;
 for(const key of ["title","id"]) await expect(searchInboundJob(sb,"tenant-a",new URLSearchParams({[key]:value}))).rejects.toMatchObject({code:"VALIDATION_ERROR"});
 await expect(searchInboundJob(sb,"tenant-a",new URLSearchParams({external_req_id:value}))).resolves.toBeNull();
 for(const key of ["email","phone"]) await expect(searchInboundApplicant(sb,"tenant-a",new URLSearchParams({[key]:value}))).rejects.toMatchObject({code:"VALIDATION_ERROR"});
 await expect(uploadInboundApplicantResume(sb,{tenantId:"tenant-a",actorUserId:null,externalReqId:value,file:new File(["%PDF"],"qa.pdf",{type:"application/pdf"})})).rejects.toMatchObject({code:"VALIDATION_ERROR"});
 expect(from).not.toHaveBeenCalled();
});
it.each(["O'Brien", "Nurse (RN), ICU", "--", "=", "AND Wellness", "Or 1 Care"])("continues to allow ordinary literal text: %s",value=>{
 expect(()=>validateInboundSearchText(value,"title")).not.toThrow();
});
