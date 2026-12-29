// @vitest-environment happy-dom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ClientStaffingView from "./ClientStaffingView";
import type { ClientPortalData } from "@/lib/facilities/client-portal-data";
import type { ClientStaffingRequest } from "@/lib/facilities/staff-request-contract";
vi.mock("next/navigation",()=>({useSearchParams:()=>new URLSearchParams()}));
vi.mock("@/app/admin_recruiter/my-facilities/FacilityPersonProfile",()=>({default:()=> <div>Authorized profile</div>}));
const facilityId="11111111-1111-4111-8111-111111111111";
const requestId="22222222-2222-4222-8222-222222222222";
const secondFacility="33333333-3333-4333-8333-333333333333";
const request={id:requestId,tenant_id:"tenant",client_id:"client",facility_id:facilityId,position:"Nurse",workers_count:2,start_date:"2027-01-02",end_date:null,notes:"Days",status:"submitted",version:1,job_requisition_id:null,created_at:"2026-12-23",updated_at:"2026-12-23"} satisfies ClientStaffingRequest;
const data={client:{id:"client",name:"Care Client"},facilities:[{id:facilityId,name:"North Clinic",address:"123 Main"},{id:secondFacility,name:"South Clinic"}],people:[],managers:[],activity:[],staffingPermissions: {canEdit:true,canDelete:true}, staffingRequests:[]} as unknown as ClientPortalData;
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();vi.restoreAllMocks();});
it("hides request actions for view-only Client accounts",async()=>{
  render(<ClientStaffingView view="staff-requests" initialData={{...data,staffingPermissions:{canEdit:false,canDelete:false},staffingRequests:[request]}}/>);
  expect(screen.queryByRole("button",{name:"New request"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Edit request"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Cancel request"})).not.toBeInTheDocument();
});
it("pauses People polling while hidden and rechecks grants when visible",async()=>{
  const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>data});
  vi.stubGlobal("fetch",fetcher);
  render(<ClientStaffingView view="people" initialData={data}/>);
  vi.useFakeTimers();
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
  await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});
  expect(fetcher).not.toHaveBeenCalled();
  visibility.mockReturnValue("visible");
  await act(async()=>{document.dispatchEvent(new Event("visibilitychange"));});
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("creates, views, edits and cancels a staff request without collecting rates",async()=>{
  let stored:ClientStaffingRequest|null=null;
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>{
    if(url==="/api/admin/facility-portal?view=staff-requests")return {ok:true,json:async()=>({...data,staffingPermissions: {canEdit:true,canDelete:true}, staffingRequests:stored?[stored]:[]})};
    const body=JSON.parse(init?.body as string);
    if(init?.method==="POST"&&!url.endsWith("/cancel"))stored={...request,position:body.position,notes:body.notes,workers_count:body.workersCount};
    if(init?.method==="PATCH")stored={...stored!,position:body.request.position,version:2};
    if(url.endsWith("/cancel"))stored={...stored!,status:"cancelled",version:3};
    return {ok:true,json:async()=>({request:stored})};
  });
  vi.stubGlobal("fetch",fetch);
  render(<ClientStaffingView view="staff-requests" initialData={data}/>);
  fireEvent.click(screen.getByRole("button",{name:"New request"}));
  fireEvent.change(screen.getByLabelText("Position"),{target:{value:"Registered Nurse"}});
  fireEvent.change(screen.getByLabelText("Facility / location"),{target:{value:facilityId}});
  fireEvent.change(screen.getByLabelText("Start date"),{target:{value:"2027-01-02"}});
  fireEvent.change(screen.getByLabelText("Number of workers"),{target:{value:"2"}});
  fireEvent.change(screen.getByLabelText("Notes (optional)"),{target:{value:"Days"}});
  expect(screen.queryByLabelText(/rate/i)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Submit request"}));
  await screen.findByText("Request submitted.");
  expect(screen.getByRole("region",{name:"Staff request detail"})).toHaveTextContent("Registered Nurse");
  expect(JSON.parse(fetch.mock.calls.find(c=>c[1]?.method==="POST")![1]!.body as string)).toEqual({facilityId,position:"Registered Nurse",workersCount:2,startDate:"2027-01-02",endDate:null,notes:"Days"});
  fireEvent.click(screen.getByRole("button",{name:"Edit request"}));
  fireEvent.change(screen.getByLabelText("Position"),{target:{value:"Physical Therapist"}});
  fireEvent.click(screen.getByRole("button",{name:"Save changes"}));
  await screen.findByText("Request updated.");
  expect(screen.getByRole("region",{name:"Staff request detail"})).toHaveTextContent("Physical Therapist");
  fireEvent.click(screen.getByRole("button",{name:"Cancel request"}));
  expect(screen.getByRole("dialog",{name:"Cancel staff request"})).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Confirm cancellation"}));
  await screen.findByText("Request cancelled.");
  expect(screen.getByRole("region",{name:"Staff request detail"})).toHaveTextContent("Cancelled");
  expect(screen.queryByRole("button",{name:"Edit request"})).not.toBeInTheDocument();
});
it("shows a clear date validation error before sending a request",()=>{
  const fetch=vi.fn();vi.stubGlobal("fetch",fetch);
  render(<ClientStaffingView view="staff-requests" initialData={{...data,staffingPermissions: {canEdit:true,canDelete:true}, staffingRequests:[request]}}/>);
  fireEvent.click(screen.getByRole("button",{name:"View request for Nurse"}));
  fireEvent.click(screen.getByRole("button",{name:"Edit request"}));
  fireEvent.change(screen.getByLabelText("End date (optional)"),{target:{value:"2026-12-01"}});
  fireEvent.submit(screen.getByRole("button",{name:"Save changes"}).closest("form")!);
  expect(screen.getByRole("alert")).toHaveTextContent("End date must be");
  expect(fetch).not.toHaveBeenCalled();
});
it("filters request status/facility and removes details outside the selected facility",()=>{
  render(<ClientStaffingView view="staff-requests" initialData={{...data,staffingPermissions: {canEdit:true,canDelete:true}, staffingRequests:[request]}}/>);
  fireEvent.click(screen.getByRole("button",{name:"View request for Nurse"}));
  fireEvent.change(screen.getByLabelText("Facility"),{target:{value:secondFacility}});
  expect(screen.queryByRole("region",{name:"Staff request detail"})).not.toBeInTheDocument();
  expect(screen.getByRole("table")).not.toHaveTextContent("Nurse");
  fireEvent.change(screen.getByLabelText("Facility"),{target:{value:""}});
  fireEvent.change(screen.getByLabelText("Status"),{target:{value:"filled"}});
  expect(screen.getByRole("table")).not.toHaveTextContent("Nurse");
});
it("separates matched candidates from assigned employment workers and filters requests",()=>{
  const people=[
    {id:"match",facility_id:facilityId,person_id:"candidate",kind:"applicant",first_name:"Alex",last_name:"Candidate",job_role:"Nurse",assignment_status:"matched",request_id:requestId,request_title:"Nurse request"},
    {id:"worker",facility_id:secondFacility,person_id:"employment",kind:"worker",first_name:"Sam",last_name:"Worker",job_role:"Nurse",assignment_status:"assigned"},
  ] as ClientPortalData["people"];
  render(<ClientStaffingView view="people" initialData={{...data,people}}/>);
  expect(screen.getByRole("table")).toHaveTextContent("Alex Candidate");
  expect(screen.getByRole("table")).toHaveTextContent("Matched");
  expect(screen.getByRole("table")).not.toHaveTextContent("Sam Worker");
  fireEvent.click(screen.getByRole("button",{name:"View profile for Alex Candidate"}));
  expect(screen.getByText("Authorized profile")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab",{name:"Existing Staff"}));
  expect(screen.getByRole("table")).toHaveTextContent("Sam Worker");
  expect(screen.getByRole("table")).not.toHaveTextContent("Alex Candidate");
  fireEvent.click(screen.getByRole("button",{name:"View profile for Sam Worker"}));
  expect(screen.getByText("Authorized profile")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Facility"),{target:{value:facilityId}});
  expect(screen.queryByText("Authorized profile")).not.toBeInTheDocument();
  expect(within(screen.getByRole("tabpanel")).queryByText("Sam Worker")).not.toBeInTheDocument();
});
it("clears stale records after denied access and supports a fresh retry",async()=>{
  const fetch=vi.fn().mockResolvedValueOnce({ok:false,json:async()=>({error:"Client access denied"})}).mockResolvedValue({ok:true,json:async()=>({...data,staffingPermissions: {canEdit:true,canDelete:true}, staffingRequests:[]})});
  vi.stubGlobal("fetch",fetch);
  render(<ClientStaffingView view="staff-requests" initialData={{...data,staffingPermissions: {canEdit:true,canDelete:true}, staffingRequests:[request]}}/>);
  fireEvent.click(screen.getByRole("button",{name:"View request for Nurse"}));
  await act(async()=>{fireEvent.focus(window);});
  await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("Client access denied"));
  expect(screen.queryByRole("region",{name:"Staff request detail"})).not.toBeInTheDocument();
  expect(screen.queryByText("Nurse")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Reload records"}));
  await screen.findByText("No staff requests match your filters.");
});
