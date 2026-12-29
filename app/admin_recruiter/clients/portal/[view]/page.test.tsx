// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Page from "./page";
const state=vi.hoisted(()=>({role:"client_portal",load:vi.fn()}));
vi.mock("@/lib/auth/cached-staff-auth",()=>({getCachedStaffApiSession:async()=>({role:state.role,userId:"actor"})}));
vi.mock("@/lib/facilities/client-portal.server",()=>({loadClientPortalInitialData:state.load}));
vi.mock("@/app/admin_recruiter/facilities/ClientTimeView",()=>({default:({view}:{view:string})=><h1>Time {view}</h1>}));
vi.mock("@/app/admin_recruiter/facilities/ClientPortalView",()=>({default:()=> <h1>Legacy portal</h1>}));
vi.mock("next/navigation",()=>({notFound:()=>{throw new Error("Not found");},redirect:()=>{throw new Error("Redirect");}}));
beforeEach(()=>{state.role="client_portal";state.load.mockReset();});
afterEach(cleanup);
it.each(["clock-ins","timesheets","approvals"])("routes Client Admin and Manager to the scoped %s screen",async view=>{
  for(const role of ["client_portal","facility_manager"]){state.role=role;const ui=await Page({params:Promise.resolve({view})});render(ui);expect(screen.getByRole("heading",{name:`Time ${view}`})).toBeInTheDocument();cleanup();}
  expect(state.load).not.toHaveBeenCalled();
});
it("does not open client Time for an internal or worker account",async()=>{
  for(const role of ["admin","worker","candidate"]){state.role=role;await expect(Page({params:Promise.resolve({view:"clock-ins"})})).rejects.toThrow("Not found");}
});
