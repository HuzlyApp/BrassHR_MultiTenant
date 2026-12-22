// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state=vi.hoisted(()=>({params:new URLSearchParams(),load:vi.fn()}));
vi.mock("next/navigation",()=>({usePathname:()=>"/admin_recruiter/new/activities/worker-a",useParams:()=>({id:"worker-a"}),useSearchParams:()=>state.params,useRouter:()=>({replace:vi.fn()})}));
vi.mock("@/lib/admin/staff-detail-fetch-cache",()=>({fetchStaffDetailJson:state.load,workerProfileApiUrl:(id:string,_application:unknown,view?:string)=>`/profile/${id}?view=${view??"full"}`}));
vi.mock("../../../components/CandidateDetailChrome",()=>({useCandidateDetailChromeActive:()=>true}));
vi.mock("../../../components/DetailedCandidateHeader",()=>({default:()=>null}));
vi.mock("../../../components/DetailedTabs",()=>({default:()=>null}));
vi.mock("../../../components/CandidateCommunicationHistory",()=>({default:()=> <div>Inbox panel</div>,InboxChannelTabButtons:()=>null}));
vi.mock("../../../calendar/components/InterviewsPageClient",()=>({default:()=> <div>Interview panel</div>}));
vi.mock("../../../components/AddCallLogModal",()=>({default:()=>null}));
vi.mock("@/app/components/tenant/TenantBrandingContext",()=>({useTenantBranding:()=>({companyName:"Test"})}));
import Page from "./page";
beforeEach(()=>{state.load.mockReset().mockImplementation(async(url:string)=>({ok:true,payload:url.includes("worker-call-logs")?{callLogs:[]}:{worker:{id:"worker-a",first_name:"Ana"},activity:{source:"",created_at:null,updated_at:null},activity_history:[]}}));});
afterEach(cleanup);
describe("candidate activity on-demand loading",()=>{
 for(const [tab,panel] of [["inbox","Inbox panel"],["interview","Interview panel"]])it(`skips call logs on direct ${tab} URLs`,async()=>{
  state.params=new URLSearchParams(`tab=${tab}`);render(<Page/>);
  expect(await screen.findByText(panel)).toBeInTheDocument();
  expect(state.load.mock.calls.map(call=>call[0])).toEqual(["/profile/worker-a?view=header"]);
 });
 it("loads only header and call logs for the default Calls view",async()=>{
  state.params=new URLSearchParams();render(<Page/>);
  await waitFor(()=>expect(state.load).toHaveBeenCalledTimes(2));
  expect(state.load.mock.calls.map(call=>call[0])).toContain("/api/admin/worker-call-logs?workerId=worker-a");
  expect(state.load.mock.calls.map(call=>call[0])).toContain("/profile/worker-a?view=header");
 });
});
