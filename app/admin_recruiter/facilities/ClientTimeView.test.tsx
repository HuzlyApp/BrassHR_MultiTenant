// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ClientTimeView from "./ClientTimeView";
import type { ClientTimeData, ClientTimesheetRow } from "@/lib/facilities/client-time-contract";
const id="11111111-1111-4111-8111-111111111111";
const entry={id:"entry",facilityName:"Clinic A",workDate:"2027-01-04",regularMinutes:480,overtimeMinutes:0,breakMinutes:30,clockIn:"08:00",clockOut:"16:30"};
const row:ClientTimesheetRow={timesheet_id:id,facility_id:"facility",facility_name:"Clinic A",worker_name:"Sam Worker",worker_id:"employee",period_start:"2027-01-04",period_end:"2027-01-10",status:"submitted",sheet_updated_at:"2027-01-04T00:00:00Z",locked_at:null,regular_minutes:480,overtime_minutes:0,break_minutes:30,can_review:true,full_review_scope:true,entries:[entry],review_entries:[entry]};
const data:ClientTimeData={facilities:[{id:"facility",name:"Clinic A",canApprove:true}],records:[row],total:1,page:1,limit:25,start:"2027-01-04",end:"2027-01-10",role:"client_admin",summary:{regularMinutes:480,overtimeMinutes:0,submitted:1,approved:0}};
const response=(body:unknown,status=200)=>({ok:status<400,status,json:async()=>body});
const fetcher=vi.fn();
beforeEach(()=>{fetcher.mockReset().mockResolvedValue(response(data));vi.stubGlobal("fetch",fetcher);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();vi.useRealTimers();});
async function open(){fireEvent.click(await screen.findByRole("button",{name:"View timesheet for Sam Worker at Clinic A"}));return screen.getByRole("dialog");}
it("loads the approvals queue with submitted status and filters only after Apply",async()=>{
  render(<ClientTimeView view="approvals"/>);
  await screen.findByText("Sam Worker");
  expect(new URL(fetcher.mock.calls[0][0],"https://test").searchParams.get("status")).toBe("submitted");
  fireEvent.change(screen.getByLabelText("Worker"),{target:{value:"Sam"}});
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button",{name:"Apply filters"}));
  await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(2));
  expect(new URL(fetcher.mock.calls[1][0],"https://test").searchParams.get("search")).toBe("Sam");
});
it("lets Client Admin approve through the scoped API and confirms persistence",async()=>{
  render(<ClientTimeView view="timesheets"/>);
  const dialog=await open();
  fetcher.mockResolvedValueOnce(response({id,status:"approved"})).mockResolvedValue(response({...data,records:[{...row,status:"approved",can_review:false}]}));
  fireEvent.click(within(dialog).getByRole("button",{name:"Approve timesheet"}));
  expect(await screen.findByText("Timesheet approved.")).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith(`/api/admin/facility-portal/time/timesheets/${id}/approve`,expect.objectContaining({method:"POST",body:JSON.stringify({expectedUpdatedAt:row.sheet_updated_at})}));
  await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(await screen.findByRole("cell",{name:"Approved"})).toBeInTheDocument();
});
it.each(["client_admin","manager"])("requires a reason for an authorized %s to return a sheet",async role=>{
  fetcher.mockResolvedValue(response({...data,role}));
  render(<ClientTimeView view="approvals"/>);
  const dialog=await open();const reject=within(dialog).getByRole("button",{name:"Return for correction"});
  expect(reject).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText("Review notes (required when returning for correction)"),{target:{value:"  Correct clock-out  "}});
  fetcher.mockResolvedValueOnce(response({id,status:"rejected"})).mockResolvedValue(response({...data,records:[],total:0}));
  fireEvent.click(reject);
  expect(await screen.findByText("Timesheet returned for correction.")).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith(`/api/admin/facility-portal/time/timesheets/${id}/reject`,expect.objectContaining({body:JSON.stringify({expectedUpdatedAt:row.sheet_updated_at,notes:"Correct clock-out"})}));
});
it("keeps view-only Managers and mixed-scope sheets free of review controls",async()=>{
  fetcher.mockResolvedValue(response({...data,role:"manager",records:[{...row,can_review:false,full_review_scope:false}]}));
  render(<ClientTimeView view="timesheets"/>);await open();
  expect(screen.queryByRole("button",{name:"Approve timesheet"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Return for correction"})).not.toBeInTheDocument();
  expect(screen.getByText(/Approval access is required for every facility/)).toBeInTheDocument();
});
it("prevents duplicate decisions and shows the full authorized week before review",async()=>{
  fetcher.mockResolvedValue(response({...data,records:[{...row,review_entries:[entry,{...entry,id:"second",facilityName:"Clinic B",workDate:"2027-01-05"}]}]}));
  render(<ClientTimeView view="approvals"/>);const dialog=await open();
  expect(within(dialog).getByRole("cell",{name:"Clinic B"})).toBeInTheDocument();
  let finish!:(value:unknown)=>void;
  fetcher.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const approve=within(dialog).getByRole("button",{name:"Approve timesheet"});fireEvent.click(approve);fireEvent.click(approve);
  expect(fetcher.mock.calls.filter(([,init])=>init.method==="POST")).toHaveLength(1);
  await act(async()=>{finish(response({id,status:"approved"}));});
});
it("clears stale Time and an open dialog after access is revoked",async()=>{
  render(<ClientTimeView view="timesheets"/>);await open();
  fetcher.mockResolvedValueOnce(response({error:"Facility access denied"},403));
  await act(async()=>{fireEvent.focus(window);});
  expect(await screen.findByRole("alert")).toHaveTextContent("Facility access denied");
  expect(screen.queryByText("Sam Worker")).not.toBeInTheDocument();expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("does not restore an older successful response after a newer access denial",async()=>{
  render(<ClientTimeView view="timesheets"/>);await screen.findByText("Sam Worker");
  let finish!:(value:unknown)=>void;
  fetcher.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));fireEvent.focus(window);
  fetcher.mockResolvedValueOnce(response({error:"Access revoked"},403));fireEvent.focus(window);
  expect(await screen.findByRole("alert")).toHaveTextContent("Access revoked");
  await act(async()=>{finish(response(data));});
  expect(screen.queryByText("Sam Worker")).not.toBeInTheDocument();
});
it("pauses hidden polling and revalidates when visible",async()=>{
  render(<ClientTimeView view="clock-ins"/>);await screen.findByText("Sam Worker");
  vi.useFakeTimers();const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
  const calls=fetcher.mock.calls.length;await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});expect(fetcher).toHaveBeenCalledTimes(calls);
  visibility.mockReturnValue("visible");await act(async()=>{document.dispatchEvent(new Event("visibilitychange"));});expect(fetcher).toHaveBeenCalledTimes(calls+1);
});
it("retains notes and shows conflict errors without claiming success",async()=>{
  render(<ClientTimeView view="timesheets"/>);const dialog=await open();
  fireEvent.change(within(dialog).getByLabelText("Review notes (required when returning for correction)"),{target:{value:"Correct clock-out"}});
  fetcher.mockResolvedValueOnce(response({error:"This timesheet changed. Refresh."},409));
  fireEvent.click(within(dialog).getByRole("button",{name:"Return for correction"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("This timesheet changed");
  expect(screen.queryByText("Timesheet returned for correction.")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Review notes (required when returning for correction)")).toHaveValue("Correct clock-out");
});
