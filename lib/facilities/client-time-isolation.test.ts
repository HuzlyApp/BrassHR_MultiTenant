import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [tenant, otherTenant, admin, client, manager, otherClient, company, otherCompany, facility, otherFacility, candidate, employee, sheet] = [1,2,10,11,12,13,20,21,30,31,40,41,50].map(uid);
const file = (name: string) => readFileSync(path.resolve("supabase", name), "utf8");
let db: PGlite;
type TimeResult = { records: Array<{ timesheet_id: string; regular_minutes: number; can_review: boolean; worker_name: string; worked_seconds: number; status: string }>; facilities: Array<{ id: string; canApprove: boolean }>; total: number; summary: { regularMinutes: number }; id: string; status: string };
async function call(actor: string, action: string, payload: unknown = {}, scope = tenant): Promise<TimeResult> {
  await db.exec("SAVEPOINT time_call");
  try {
    const result = await db.query<{ result: TimeResult }>("SELECT public.client_time_portal($1,$2,$3,$4::jsonb) result", [actor, scope, action, JSON.stringify(payload)]);
    await db.exec("RELEASE SAVEPOINT time_call"); return result.rows[0].result;
  } catch (error) { await db.exec("ROLLBACK TO SAVEPOINT time_call; RELEASE SAVEPOINT time_call"); throw error; }
}
const range = { start: "2027-01-04", end: "2027-01-10" };
const review = { id: sheet, expectedUpdatedAt: "2027-01-04T00:00:00Z" };
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE ROLE authenticator;
    CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated,service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}') $$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);
    CREATE TABLE tenants(id uuid PRIMARY KEY,name text,slug text,is_active boolean DEFAULT true);
    CREATE TABLE users(id uuid PRIMARY KEY,tenant_id uuid,role text,god_admin boolean DEFAULT false,is_active boolean DEFAULT true,must_change_password boolean DEFAULT false);
    CREATE TABLE user_roles(user_id uuid,tenant_id uuid,role text,is_active boolean DEFAULT true,access_expires_at timestamptz,PRIMARY KEY(user_id,tenant_id));
    CREATE TABLE clients(id uuid PRIMARY KEY,tenant_id uuid,company_name text,archived_at timestamptz,user_id uuid);
    CREATE TABLE facility(id uuid PRIMARY KEY,tenant_id uuid,client_id uuid,name text,address text,phone text,archived_at timestamptz);
    CREATE TABLE worker(id uuid PRIMARY KEY,tenant_id uuid,user_id uuid,first_name text,last_name text,job_role text,status text DEFAULT 'active',city text,state text);
    CREATE TABLE workers(id uuid PRIMARY KEY,tenant_id uuid,candidate_id uuid,first_name text,last_name text,job_role text,status text DEFAULT 'active',location text,archived_at timestamptz,conversion_status text DEFAULT 'converted');
    CREATE TABLE permission_resources(label text, description text,kind text,sort_order integer,always_granted boolean DEFAULT false,key text PRIMARY KEY,page_prefixes text[] DEFAULT '{}',api_prefixes text[] DEFAULT '{}');
    CREATE TABLE staff_roles(key text PRIMARY KEY,label text,storage_key text,aliases text[] DEFAULT '{}',is_admin boolean,is_staff boolean,is_assignable boolean,is_active boolean DEFAULT true,sort_order integer);
    CREATE TABLE tenant_roles(tenant_id uuid,role_key text,label text,description text,is_system boolean,is_admin boolean,PRIMARY KEY(tenant_id,role_key));
    CREATE TABLE tenant_role_permissions(tenant_id uuid,role_key text,resource_key text,can_view boolean,can_edit boolean,can_delete boolean,PRIMARY KEY(tenant_id,role_key,resource_key));
    CREATE TABLE job_requisitions(id uuid PRIMARY KEY,tenant_id uuid,facility_id uuid,title text,positions_count integer,target_start_date date,status text,archived_at timestamptz,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
    CREATE TABLE job_applications(id uuid PRIMARY KEY,tenant_id uuid,job_requisition_id uuid,worker_id uuid,source text,status text,submitted_at timestamptz,created_at timestamptz DEFAULT now());
    CREATE TABLE client_portal_permissions(tenant_id uuid,client_id uuid,can_download boolean);
    CREATE TABLE tenant_categories(tenant_id uuid,category text);
    CREATE TABLE tenant_effective_features(tenant_id uuid,feature_key text,enabled boolean);
    CREATE TABLE external_user_scopes(tenant_id uuid,user_id uuid,scope_type text,scope_value text);
    CREATE TABLE timesheets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,worker_id uuid,period_start date,period_end date,status text DEFAULT 'draft',regular_minutes integer DEFAULT 0,overtime_minutes integer DEFAULT 0,break_minutes integer DEFAULT 0,submitted_by uuid,submitted_at timestamptz,reviewed_by uuid,reviewed_at timestamptz,review_notes text,locked_at timestamptz,locked_by uuid,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
    CREATE TABLE employee_timesheet_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,worker_id uuid,facility_id uuid,department_id uuid,timesheet_id uuid,work_date date,regular_minutes integer DEFAULT 0,overtime_minutes integer DEFAULT 0,break_minutes integer DEFAULT 0,clock_in time,clock_out time,attendance_managed boolean DEFAULT false,updated_at timestamptz DEFAULT now());
    CREATE TABLE applicant_attendance_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,worker_id uuid,facility_id uuid,shift_id uuid,attendance_date date,status text,clock_in_at timestamptz,clock_out_at timestamptz,break_started_at timestamptz,break_seconds integer,total_seconds integer,break_intervals jsonb,updated_at timestamptz DEFAULT now());
    CREATE TABLE employee_schedule_shifts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,worker_id uuid,facility_id uuid,work_date date,is_published boolean DEFAULT false,cancelled_at timestamptz);
    CREATE TABLE timesheet_approvals(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,timesheet_id uuid,client_id uuid,facility_id uuid,decision text CHECK(decision IN ('approved','sent_back')),decided_by uuid,reason text,snapshot jsonb,created_at timestamptz DEFAULT now());
    CREATE TABLE activity_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,user_id uuid,action text,entity_type text,entity_id uuid,details jsonb,created_at timestamptz DEFAULT now());
    ALTER TABLE timesheets ENABLE ROW LEVEL SECURITY; GRANT SELECT ON timesheets TO authenticated;
  `);
  await db.exec(file("migrations/20261208190513_facility_manager_access.sql"));
  await db.exec(file("migrations/20261209085619_client_facility_access.sql"));
  await db.exec(file("migrations/20261223175401_client_staff_requests_people.sql"));
  await db.exec("CREATE SCHEMA workforce_private");
  await db.exec(file("recovered-history/runtime/time-review-functions.sql"));
  await db.exec(file("migrations/20261228140033_reconcile_workforce_time_baseline.sql"));
  await db.exec(file("migrations/20261228140034_client_time_portal.sql"));
  await db.exec(file("migrations/20261228175752_client_admin_role_permissions.sql"));
  await db.query("INSERT INTO tenants(id,name,slug) VALUES($1,'Tenant','t'),($2,'Other','o')", [tenant, otherTenant]);
  for (const [user, role] of [[admin,"admin"],[client,"client_admin"],[manager,"facility_manager"],[otherClient,"client_admin"]]) {
    await db.query("INSERT INTO auth.users(id) VALUES($1)", [user]);
    await db.query("INSERT INTO users(id,tenant_id,role) VALUES($1,$2,$3)", [user, tenant, role]);
    await db.query("INSERT INTO user_roles(user_id,tenant_id,role) VALUES($1,$2,$3)", [user, tenant, role]);
  }
  await db.query("INSERT INTO tenant_role_permissions VALUES($1,'admin','settings_company',true,true,true),($1,'admin','organization',true,true,true)",[tenant]);
  for (const [c,f] of [[company,facility],[otherCompany,otherFacility]]) {
    await db.query("INSERT INTO clients(id,tenant_id,company_name) VALUES($1,$2,'Client')", [c,tenant]);
    await db.query("INSERT INTO facility(id,tenant_id,client_id,name) VALUES($1,$2,$3,$1::uuid::text)",[f,tenant,c]);
  }
  for (const [user,c,f] of [[client,company,facility],[manager,company,facility],[otherClient,otherCompany,otherFacility]]) {
    await db.query("INSERT INTO facility_manager_accounts VALUES($1,$2,$3)",[tenant,user,c]);
    await db.query("INSERT INTO facility_manager_facilities(tenant_id,user_id,client_id,facility_id) VALUES($1,$2,$3,$4)",[tenant,user,c,f]);
  }
  await db.query("INSERT INTO tenant_categories VALUES($1,'staffing');",[tenant]);
  await db.query("INSERT INTO tenant_effective_features VALUES($1,'timesheets',true)",[tenant]);
  await db.query("INSERT INTO worker(id,tenant_id,first_name) VALUES($1,$2,'Worker')",[candidate,tenant]);
  await db.query("INSERT INTO workers(id,tenant_id,candidate_id,first_name) VALUES($1,$2,$3,'Worker')",[employee,tenant,candidate]);
  await db.query("INSERT INTO timesheets(id,tenant_id,worker_id,period_start,period_end,status,updated_at) VALUES($1,$2,$3,'2027-01-04','2027-01-10','submitted','2027-01-04')",[sheet,tenant,employee]);
  await db.query("INSERT INTO employee_timesheet_entries(tenant_id,worker_id,facility_id,timesheet_id,work_date,regular_minutes) VALUES($1,$2,$3,$4,'2027-01-04',480)",[tenant,employee,facility,sheet]);
  await db.exec("GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role; GRANT USAGE ON SCHEMA workforce_private TO service_role;");
}, 60000);
beforeEach(async () => { await db.exec("BEGIN; SET LOCAL ROLE service_role"); });
afterEach(async () => { await db.exec("ROLLBACK; RESET ROLE"); });
afterAll(async () => { await db?.close(); });

describe("client Time database", () => {
  it("keeps Client view-only even with an approval grant", async () => {
    await db.query("UPDATE user_roles SET role='client_portal' WHERE user_id=$1",[client]);
    // Membership change revokes facilities; a tenant admin must explicitly reassign them.
    await db.query("UPDATE users SET role='client_portal' WHERE id=$1",[client]);
    await db.query("INSERT INTO facility_manager_accounts VALUES($1,$2,$3)",[tenant,client,company]);
    await db.query("INSERT INTO facility_manager_facilities(tenant_id,user_id,client_id,facility_id,can_approve_timesheets) VALUES($1,$2,$3,$4,true)",[tenant,client,company,facility]);
    expect((await call(client,"timesheets",range)).records[0].can_review).toBe(false);
    await expect(call(client,"approve",review)).rejects.toMatchObject({code:"42501"});
    await expect(db.query("SELECT public.client_staffing_portal($1,$2,'create','{}')",[client,tenant])).rejects.toMatchObject({code:"42501"});
  });
  it("applies tenant permission changes immediately and preserves other tenant defaults", async () => {
    await db.query("UPDATE tenant_role_permissions SET can_edit=false WHERE tenant_id=$1 AND role_key='client_admin' AND resource_key='client_approvals'",[tenant]);
    expect((await call(client,"timesheets",range)).records[0].can_review).toBe(false);
    await expect(call(client,"approve",review)).rejects.toMatchObject({code:"42501"});
    await db.query("UPDATE tenant_role_permissions SET can_view=false WHERE tenant_id=$1 AND role_key='client_admin' AND resource_key='client_clock_ins'",[tenant]);
    await expect(call(client,"clock-ins",range)).rejects.toMatchObject({code:"42501"});
    expect((await db.query("SELECT can_edit FROM tenant_role_permissions WHERE tenant_id=$1 AND role_key='client_admin' AND resource_key='client_approvals'",[otherTenant])).rows[0]).toMatchObject({can_edit:true});
  });
  it("seeds Client Admin for new tenants without granting internal access", async () => {
    await db.query("INSERT INTO tenants(id,name,slug) VALUES($1,'New','new')",[uid(99)]);
    expect((await db.query("SELECT * FROM tenant_role_permissions WHERE tenant_id=$1 AND role_key='client_admin'",[uid(99)])).rows).toHaveLength(24);
    await db.query("INSERT INTO tenant_role_permissions VALUES($1,'client_admin','organization',true,true,true)",[tenant]);
    expect((await db.query("SELECT can_view,can_edit,can_delete FROM tenant_role_permissions WHERE tenant_id=$1 AND role_key='client_admin' AND resource_key='organization'",[tenant])).rows[0]).toEqual({can_view:false,can_edit:false,can_delete:false});
  });
  it("grants Client Admin review and gives Managers a view-only default", async () => {
    expect((await call(client,"timesheets",range)).records[0]).toMatchObject({regular_minutes:480,can_review:true});
    expect((await call(manager,"timesheets",range)).records[0].can_review).toBe(false);
    await expect(call(manager,"approve",review)).rejects.toMatchObject({code:"42501"});
  });
  it("saves Manager review grants through the existing authorized access editor", async () => {
    const access = {userId:manager,clientId:company,facilities:[{facilityId:facility,canManageAssignments:false,canApproveTimesheets:true}]};
    await db.query("SELECT public.facility_workspace_time_access($1,$2,NULL,'set_access',$3::jsonb)",[admin,tenant,JSON.stringify(access)]);
    expect((await call(manager,"timesheets",range)).records[0].can_review).toBe(true);
    expect((await call(manager,"approve",review)).status).toBe("approved");
  });
  it("persists approval and audit using the real workforce review function", async () => {
    expect((await call(client,"approve",review)).status).toBe("approved");
    const saved=await db.query<{status:string;reviewed_by:string}>("SELECT status,reviewed_by FROM timesheets WHERE id=$1",[sheet]);
    expect(saved.rows[0]).toEqual({status:"approved",reviewed_by:client});
    expect((await db.query("SELECT * FROM timesheet_approvals WHERE timesheet_id=$1 AND decided_by=$2",[sheet,client])).rows).toHaveLength(1);
    await expect(call(client,"approve",review)).rejects.toMatchObject({code:"40001"});
  });
  it("requires rejection notes and returns the sheet for correction", async () => {
    await expect(call(client,"reject",review)).rejects.toMatchObject({code:"22023"});
    expect((await call(client,"reject",{...review,notes:"Correct clock-out"})).status).toBe("rejected");
  });
  it("never exposes another client's entries or approves their portion of a mixed sheet", async () => {
    await db.query("INSERT INTO employee_timesheet_entries(tenant_id,worker_id,facility_id,timesheet_id,work_date,regular_minutes) VALUES($1,$2,$3,$4,'2027-01-05',999)",[tenant,employee,otherFacility,sheet]);
    const list=await call(client,"timesheets",range);
    expect(list.records).toHaveLength(1); expect(list.records[0].regular_minutes).toBe(480);
    expect(list.summary.regularMinutes).toBe(480); expect(list.records[0].can_review).toBe(false);
    await expect(call(client,"approve",review)).rejects.toMatchObject({code:"42501"});
    await expect(call(otherClient,"approve",review)).rejects.toMatchObject({code:"42501"});
  });
  it("rejects cross-tenant and ungranted facility filters", async () => {
    await expect(call(client,"timesheets",range,otherTenant)).rejects.toMatchObject({code:"42501"});
    await expect(call(client,"timesheets",{...range,facilityId:otherFacility})).rejects.toMatchObject({code:"42501"});
  });
  it("revokes visibility and reviews immediately with membership or facility access", async () => {
    await db.query("DELETE FROM facility_manager_facilities WHERE tenant_id=$1 AND user_id=$2",[tenant,client]);
    expect((await call(client,"timesheets",range)).records).toEqual([]);
    await expect(call(client,"approve",review)).rejects.toMatchObject({code:"42501"});
    await db.query("UPDATE user_roles SET is_active=false WHERE tenant_id=$1 AND user_id=$2",[tenant,client]);
    await expect(call(client,"timesheets",range)).rejects.toMatchObject({code:"42501"});
  });
  it("denies self-review, locked sheets, stale versions and disabled Time", async () => {
    await expect(call(client,"approve",{...review,expectedUpdatedAt:"2026-01-01T00:00:00Z"})).rejects.toMatchObject({code:"40001"});
    await db.query("UPDATE timesheets SET locked_at=now() WHERE id=$1",[sheet]);
    await expect(call(client,"approve",review)).rejects.toMatchObject({code:"40001"});
    await db.query("UPDATE timesheets SET locked_at=NULL,submitted_by=$1 WHERE id=$2",[client,sheet]);
    await expect(call(client,"approve",review)).rejects.toMatchObject({code:"42501"});
    await db.query("UPDATE tenant_effective_features SET enabled=false WHERE tenant_id=$1",[tenant]);
    await expect(call(client,"timesheets",range)).rejects.toMatchObject({code:"42501"});
  });
  it("projects clock sessions and published not-clocked-in shifts without IPs or coordinates", async () => {
    await db.query("INSERT INTO applicant_attendance_logs(tenant_id,worker_id,facility_id,attendance_date,status,clock_in_at,clock_out_at,total_seconds) VALUES($1,$2,$3,'2027-01-04','clocked_out','2027-01-04T13:00Z','2027-01-04T21:00Z',28800)",[tenant,candidate,facility]);
    await db.query("INSERT INTO employee_schedule_shifts(tenant_id,worker_id,facility_id,work_date,is_published) VALUES($1,$2,$3,'2027-01-05',true)",[tenant,employee,facility]);
    const result=await call(client,"clock-ins",range);
    expect(result.total).toBe(2); expect(result.records.map(r=>r.status).sort()).toEqual(["completed","not_clocked_in"]);
    expect(JSON.stringify(result)).not.toMatch(/clock_in_ip|latitude|longitude|pay_rate|bill_rate/);
  });
  it("paginates filtered records while summaries cover all matching entries", async () => {
    await db.query("INSERT INTO employee_timesheet_entries(tenant_id,worker_id,facility_id,timesheet_id,work_date,regular_minutes) VALUES($1,$2,$3,$4,'2027-01-05',60)",[tenant,employee,facility,sheet]);
    const result=await call(client,"timesheets",{...range,page:1,limit:1});
    expect(result.total).toBe(1); expect(result.summary.regularMinutes).toBe(540);
    expect((await call(client,"timesheets",{...range,search:"unmatched"})).total).toBe(0);
  });
  it("denies browser calls to the actor-supplying RPC and raw Time rows", async () => {
    await db.exec("RESET ROLE; SET LOCAL ROLE authenticated");
    await expect(call(client,"timesheets",range)).rejects.toMatchObject({code:"42501"});
    expect((await db.query("SELECT * FROM timesheets")).rows).toEqual([]);
  });
});
