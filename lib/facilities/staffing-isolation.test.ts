import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [tenant, otherTenant, admin, clientA, clientB, foreignClient, reader, companyA, companyB, companyForeign, facilityA, facilityB, facilityUnassigned, facilityForeign, candidateA, candidateB, candidateForeign, employmentA, jobA, jobB, jobForeign] =
  [1,2,10,11,12,13,14,20,21,22,30,31,32,33,40,41,42,43,50,51,52].map(id);
let db: PGlite;
const migration = (file: string) => readFileSync(path.resolve("supabase/migrations", file), "utf8");
const input = { facilityId: facilityA, position: "Registered Nurse", workersCount: 2, startDate: "2027-01-02", endDate: "2027-02-02", notes: "Day shift" };
type Result = { request: { id: string; version: number; status: string; position: string }; requests: Array<{ id: string; position: string }>; people: Array<{ person_id: string; assignment_status: string; facility_id: string; job_id: string }> };
async function rpc(actor: string, action: string, payload: unknown = {}, scope = tenant): Promise<Result> {
  await db.exec("SAVEPOINT staffing_call");
  try {
  const result = await db.query<{ result: Result }>("select public.client_staffing_portal($1::uuid,$2::uuid,$3::text,$4::jsonb) as result", [actor,scope,action,JSON.stringify(payload)]);
  await db.exec("RELEASE SAVEPOINT staffing_call");
  return result.rows[0].result;
  } catch (error) { await db.exec("ROLLBACK TO SAVEPOINT staffing_call; RELEASE SAVEPOINT staffing_call"); throw error; }
}
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE ROLE authenticator;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated,service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);
    CREATE TABLE public.tenants(id uuid PRIMARY KEY,name text,slug text,is_active boolean DEFAULT true);
    CREATE TABLE public.users(id uuid PRIMARY KEY,tenant_id uuid,role text,god_admin boolean DEFAULT false,is_active boolean DEFAULT true,must_change_password boolean DEFAULT false);
    CREATE TABLE public.user_roles(user_id uuid,tenant_id uuid,role text,is_active boolean DEFAULT true,access_expires_at timestamptz,PRIMARY KEY(user_id,tenant_id));
    CREATE TABLE public.clients(id uuid PRIMARY KEY,tenant_id uuid,company_name text,archived_at timestamptz);
    CREATE TABLE public.facility(id uuid PRIMARY KEY,tenant_id uuid,client_id uuid,name text,address text,phone text,archived_at timestamptz);
    CREATE TABLE public.worker(id uuid PRIMARY KEY,tenant_id uuid,first_name text,last_name text,job_role text,status text DEFAULT 'active',city text,state text);
    CREATE TABLE public.workers(id uuid PRIMARY KEY,tenant_id uuid,candidate_id uuid,first_name text,last_name text,job_role text,status text DEFAULT 'active',location text,archived_at timestamptz,conversion_status text DEFAULT 'converted');
    CREATE TABLE public.permission_resources(label text, description text,kind text,sort_order integer,always_granted boolean DEFAULT false,key text PRIMARY KEY,page_prefixes text[] DEFAULT '{}',api_prefixes text[] DEFAULT '{}');
    CREATE TABLE public.staff_roles(key text PRIMARY KEY,label text,storage_key text,aliases text[] DEFAULT '{}',is_admin boolean,is_staff boolean,is_assignable boolean,is_active boolean DEFAULT true,sort_order integer);
    CREATE TABLE public.tenant_roles(tenant_id uuid,role_key text,label text,description text,is_system boolean,is_admin boolean,PRIMARY KEY(tenant_id,role_key));
    CREATE TABLE public.tenant_role_permissions(tenant_id uuid,role_key text,resource_key text,can_view boolean,can_edit boolean,can_delete boolean,PRIMARY KEY(tenant_id,role_key,resource_key));
    CREATE TABLE public.job_requisitions(id uuid PRIMARY KEY,tenant_id uuid,facility_id uuid,title text,positions_count integer,target_start_date date,status text,archived_at timestamptz,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
    CREATE TABLE public.job_applications(id uuid PRIMARY KEY,tenant_id uuid,job_requisition_id uuid,worker_id uuid,source text,status text,submitted_at timestamptz,created_at timestamptz DEFAULT now());
    ALTER TABLE public.worker ENABLE ROW LEVEL SECURITY;
    CREATE POLICY fixture_worker_read ON public.worker FOR SELECT TO authenticated USING(true);
    GRANT SELECT ON public.worker TO authenticated;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
  `);
  // Apply the real existing boundary, not a mocked workspace authorization function.
  await db.exec(migration("20261208190513_facility_manager_access.sql"));
  await db.exec(migration("20261209085619_client_facility_access.sql"));
  await db.query("INSERT INTO tenants(id,name,slug) VALUES($1,'Tenant A','a'),($2,'Tenant B','b')", [tenant,otherTenant]);
  for (const [user, t, role] of [[admin,tenant,"admin"],[clientA,tenant,"client_admin"],[clientB,tenant,"client_admin"],[foreignClient,otherTenant,"client_admin"],[reader,tenant,"hr"]]) {
    await db.query("INSERT INTO auth.users(id) VALUES($1)",[user]);
    await db.query("INSERT INTO users(id,tenant_id,role) VALUES($1,$2,$3)",[user,t,role]);
    await db.query("INSERT INTO user_roles(user_id,tenant_id,role) VALUES($1,$2,$3)",[user,t,role]);
  }
  await db.query("INSERT INTO tenant_role_permissions VALUES($1,'admin','organization',true,true,true),($1,'admin','settings_company',true,true,true),($1,'hr','organization',true,false,false)",[tenant]);
  for (const [c,t] of [[companyA,tenant],[companyB,tenant],[companyForeign,otherTenant]]) await db.query("INSERT INTO clients VALUES($1,$2,$1::uuid::text,NULL)",[c,t]);
  for (const [f,c,t] of [[facilityA,companyA,tenant],[facilityB,companyB,tenant],[facilityUnassigned,companyA,tenant],[facilityForeign,companyForeign,otherTenant]]) {
    await db.query("INSERT INTO facility(id,client_id,tenant_id,name) VALUES($1,$2,$3,$1::uuid::text)",[f,c,t]);
  }
  for (const [u,c,f,t] of [[clientA,companyA,facilityA,tenant],[clientB,companyB,facilityB,tenant],[foreignClient,companyForeign,facilityForeign,otherTenant]]) {
    await db.query("INSERT INTO facility_manager_accounts VALUES($1,$2,$3)",[t,u,c]);
    await db.query("INSERT INTO facility_manager_facilities(tenant_id,user_id,client_id,facility_id) VALUES($1,$2,$3,$4)",[t,u,c,f]);
  }
  for (const [w,t] of [[candidateA,tenant],[candidateB,tenant],[candidateForeign,otherTenant]]) await db.query("INSERT INTO worker(id,tenant_id,first_name) VALUES($1,$2,$1::uuid::text)",[w,t]);
  await db.query("INSERT INTO workers(id,tenant_id,candidate_id,first_name) VALUES($1,$2,$3,'Assigned worker')",[employmentA,tenant,candidateA]);
  for (const [j,f,t] of [[jobA,facilityA,tenant],[jobB,facilityB,tenant],[jobForeign,facilityForeign,otherTenant]]) {
    await db.query("INSERT INTO job_requisitions(id,tenant_id,facility_id,title,positions_count,status) VALUES($1,$2,$3,'Legacy nurse request',2,'open')",[j,t,f]);
  }
  await db.exec(migration("20261223175401_client_staff_requests_people.sql"));
  await db.exec(`ALTER TABLE public.facility_manager_facilities ADD COLUMN can_approve_timesheets boolean DEFAULT false;
    CREATE SCHEMA workforce_private;
    CREATE TABLE public.timesheets(id uuid PRIMARY KEY);
    CREATE TABLE public.tenant_categories(tenant_id uuid,category text);
    CREATE TABLE public.tenant_effective_features(tenant_id uuid,feature_key text,enabled boolean);
    CREATE TABLE public.client_portal_permissions(tenant_id uuid,client_id uuid,can_download boolean);`);
  await db.exec(migration("20261228175752_client_admin_role_permissions.sql"));
  // Even an accidental future table grant must remain default-deny under RLS.
  await db.exec("GRANT SELECT ON public.client_staff_requests,public.client_staff_request_candidates TO authenticated; GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;");
}, 60000);
beforeEach(async () => { await db.exec("BEGIN; SET LOCAL ROLE service_role;"); });
afterEach(async () => { await db.exec("ROLLBACK; RESET ROLE;"); });
afterAll(async () => { await db?.close(); });

describe("client staffing database isolation", () => {
  it("creates, lists, reads, edits and cancels only the authenticated client's request", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    expect(created.status).toBe("submitted");
    expect((await rpc(clientA,"list")).requests.map(r => r.id)).toContain(created.id);
    expect((await rpc(clientB,"list")).requests.map(r => r.id)).not.toContain(created.id);
    expect((await rpc(clientA,"read",{requestId:created.id})).request.position).toBe(input.position);
    const changed = (await rpc(clientA,"update",{requestId:created.id,version:1,request:{...input,position:"Physical Therapist"}})).request;
    expect(changed.version).toBe(2);
    expect(changed.position).toBe("Physical Therapist");
    await expect(rpc(clientA,"update",{requestId:created.id,version:1,request:input})).rejects.toMatchObject({code:"40001"});
  });
  it("rejects cross-client and cross-tenant IDs and ungranted facilities", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    for (const action of ["read","update","cancel"]) await expect(rpc(clientB,action,{requestId:created.id,version:1,request:input})).rejects.toMatchObject({code:"P0002"});
    await expect(rpc(clientA,"list",{},otherTenant)).rejects.toMatchObject({code:"42501"});
  });
  it.each([facilityB,facilityUnassigned,facilityForeign])("rejects creating at unauthorized facility %s", async facilityId => {
    await expect(rpc(clientA,"create",{...input,facilityId})).rejects.toMatchObject({code:"42501"});
  });
  it("cancels without deleting history and makes terminal requests immutable", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    const cancelled = (await rpc(clientA,"cancel",{requestId:created.id,version:1})).request;
    expect(cancelled.status).toBe("cancelled"); expect(cancelled.version).toBe(2);
    expect((await rpc(clientA,"read",{requestId:created.id})).request.status).toBe("cancelled");
    await expect(rpc(clientA,"update",{requestId:created.id,version:2,request:input})).rejects.toMatchObject({code:"40001"});
  });
  it("reserves fulfillment and candidate submission for internal staff with edit permission", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    await expect(rpc(clientA,"process",{requestId:created.id,version:1,status:"filled"})).rejects.toMatchObject({code:"42501"});
  });
  it("checks internal permissions again in the database", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    await expect(rpc(reader,"process",{requestId:created.id,version:1,status:"filled"})).rejects.toMatchObject({code:"42501"});
  });
  it("allows authorized staffing users to fulfill a request", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    expect((await rpc(admin,"process",{requestId:created.id,version:1,status:"filled"})).request.status).toBe("filled");
  });
  it("does not link a different client's job", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    await expect(rpc(admin,"process",{requestId:created.id,version:1,status:"in_progress",jobId:jobB})).rejects.toMatchObject({code:"23514"});
  });
  it("shows request matches and assigned employment staff without leaking another client's people or financial data", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    await rpc(admin,"submit_candidate",{requestId:created.id,candidateId:candidateA,relation:"matched"});
    await db.query("INSERT INTO facility_people(tenant_id,client_id,facility_id,worker_id) VALUES($1,$2,$3,$4)",[tenant,companyA,facilityA,employmentA]);
    const candidates = (await rpc(clientA,"people",{view:"candidates"})).people;
    expect(candidates.map(p=>p.person_id)).toContain(candidateA);
    expect((await rpc(clientB,"people",{view:"candidates"})).people.map(p=>p.person_id)).not.toContain(candidateA);
    expect((await rpc(clientA,"people",{view:"existing-staff"})).people.map(p=>p.person_id)).toEqual([employmentA]);
    expect(JSON.stringify(candidates)).not.toMatch(/rate|notes|email|phone|address/i);
    await rpc(admin,"remove_candidate",{requestId:created.id,candidateId:candidateA});
    expect((await rpc(clientA,"people",{view:"candidates"})).people).toEqual([]);
  });
  it("rejects a foreign-tenant candidate even for an authorized staff actor", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    await expect(rpc(admin,"submit_candidate",{requestId:created.id,candidateId:candidateForeign,relation:"submitted"})).rejects.toMatchObject({code:"22023"});
  });
  it("shows submitted/matched job applications only through client-owned jobs", async () => {
    await db.query("INSERT INTO job_applications(id,tenant_id,job_requisition_id,worker_id,source,status) VALUES($1,$2,$3,$4,'match','in_progress'),($5,$2,$6,$7,'match','in_progress')",[id(60),tenant,jobA,candidateA,id(61),jobB,candidateB]);
    expect((await rpc(clientA,"people",{view:"candidates"})).people.map(p=>p.person_id)).toEqual([candidateA]);
    expect((await rpc(clientB,"people",{view:"candidates"})).people.map(p=>p.person_id)).toEqual([candidateB]);
  });
  it("revokes access immediately when a facility grant is removed", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    await db.query("DELETE FROM facility_manager_facilities WHERE tenant_id=$1 AND user_id=$2",[tenant,clientA]);
    expect((await rpc(clientA,"list")).requests).toEqual([]);
    expect((await rpc(clientA,"people",{view:"candidates"})).people).toEqual([]);
    await expect(rpc(clientA,"read",{requestId:created.id})).rejects.toMatchObject({code:"P0002"});
  });
  it("does not transfer historical requests or job candidates when a facility moves between clients", async () => {
    const created = (await rpc(clientA,"create",input)).request;
    await rpc(admin,"submit_candidate",{requestId:created.id,candidateId:candidateA,relation:"matched"});
    await db.query("INSERT INTO job_applications(id,tenant_id,job_requisition_id,worker_id,source,status) VALUES($1,$2,$3,$4,'match','in_progress')",[id(60),tenant,jobA,candidateA]);
    await db.query("SELECT public.facility_workspace($1,$2,$3,'link_client',$4::jsonb)",[admin,tenant,facilityA,JSON.stringify({clientId:companyB,previousClientId:companyA})]);
    await db.query("INSERT INTO facility_manager_facilities(tenant_id,user_id,client_id,facility_id) VALUES($1,$2,$3,$4)",[tenant,clientB,companyB,facilityA]);
    expect((await rpc(clientB,"list")).requests.map(r=>r.id)).not.toContain(created.id);
    expect((await rpc(clientB,"people",{view:"candidates"})).people.map(p=>p.person_id)).not.toContain(candidateA);
    expect((await rpc(clientA,"people",{view:"candidates"})).people).toEqual([]);
    const owner = await db.query<{client_portal_client_id:string}>("SELECT client_portal_client_id FROM job_requisitions WHERE tenant_id=$1 AND id=$2",[tenant,jobA]);
    expect(owner.rows[0].client_portal_client_id).toBe(companyA);
  });
  it("denies suspended memberships", async () => {
    await db.query("UPDATE user_roles SET is_active=false WHERE tenant_id=$1 AND user_id=$2",[tenant,clientA]);
    await expect(rpc(clientA,"list")).rejects.toMatchObject({code:"42501"});
  });
  it("mirrors linked recruiting status without reopening a cancelled request", async () => {
    const legacy = (await rpc(clientA,"list")).requests[0];
    await db.query("UPDATE job_requisitions SET status='filled' WHERE tenant_id=$1 AND id=$2",[tenant,jobA]);
    expect((await rpc(clientA,"read",{requestId:legacy.id})).request.status).toBe("filled");
  });
  it("keeps an explicitly cancelled request cancelled when its job changes", async () => {
    const legacy = (await rpc(clientA,"list")).requests[0];
    await rpc(clientA,"cancel",{requestId:legacy.id,version:1});
    await db.query("UPDATE job_requisitions SET status='filled' WHERE tenant_id=$1 AND id=$2",[tenant,jobA]);
    expect((await rpc(clientA,"read",{requestId:legacy.id})).request.status).toBe("cancelled");
  });
  it("rejects mismatched tenant/client facilities even for direct server writes", async () => {
    await expect(db.query("INSERT INTO client_staff_requests(tenant_id,client_id,facility_id,position,workers_count) VALUES($1,$2,$3,'Nurse',1)",[tenant,companyA,facilityB])).rejects.toMatchObject({code:"23514"});
  });
  it("does not expose private audit actors in request payloads",async()=>{
    const created = await rpc(clientA,"create",input);
    expect(JSON.stringify(created)).not.toMatch(/created_by|updated_by|bill_rate|pay_rate/);
  });
  it("never grants anonymous or authenticated callers the trusted RPC",async()=>{
    const result=await db.query<{a:boolean;b:boolean}>("SELECT has_function_privilege('anon','public.client_staffing_portal(uuid,uuid,text,jsonb)','EXECUTE') AS a,has_function_privilege('authenticated','public.client_staffing_portal(uuid,uuid,text,jsonb)','EXECUTE') AS b");
    expect(result.rows[0]).toEqual({a:false,b:false});
  });
  it("enforces raw table RLS and refuses direct authenticated RPC calls with a spoofed actor", async () => {
    await rpc(clientA,"create",input);
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[clientA]);
    await db.exec("SET LOCAL ROLE authenticated");
    expect((await db.query("SELECT * FROM client_staff_requests")).rows).toEqual([]);
    expect((await db.query("SELECT * FROM client_staff_request_candidates")).rows).toEqual([]);
    expect((await db.query("SELECT * FROM worker")).rows).toEqual([]);
    await expect(rpc(admin,"list")).rejects.toMatchObject({code:"42501"});
  });
});

