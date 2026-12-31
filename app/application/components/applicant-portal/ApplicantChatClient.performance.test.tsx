// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const state=vi.hoisted(()=>({params:new URLSearchParams(),headers:vi.fn(async()=>({Authorization:"Bearer test"})),session:{applicant:{id:"worker-a",name:"Ana"}},messages:[]}));
vi.mock("next/navigation",()=>({useSearchParams:()=>state.params}));
vi.mock("@/app/components/tenant/TenantBrandingContext",()=>({useTenantBranding:()=>({companyName:"Company"})}));
vi.mock("./ApplicantPortalProvider",()=>({useApplicantPortal:()=>({session:state.session,sessionReady:true,authHeaders:state.headers,messaging:{messages:state.messages}})}));
vi.mock("./ApplicantRecruiterChatConversation",()=>({ApplicantRecruiterChatConversation:()=>null}));
vi.mock("./ApplicantGroupChatTab",()=>({ApplicantGroupConversation:()=>null}));
import { ApplicantChatClient } from "./ApplicantChatClient";
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it("does not load groups while Recruiter is active and fetches after selection",async()=>{
 const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>({groups:[]})});vi.stubGlobal("fetch",fetcher);
 render(<ApplicantChatClient/>);
 expect(fetcher).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Open conversations"}));
 fireEvent.click(screen.getByRole("button",{name:"Group",exact:true}));
 await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(1));
 expect(fetcher.mock.calls[0][0]).toBe("/api/applicant-portal/groups");
});
