import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  NOTIFICATION_CATEGORIES,
  createDefaultNotificationSettings,
} from "./settings-catalog";

describe("PostgreSQL notification migration", () => {
  let db: {
    exec: (sql: string) => Promise<unknown>;
    query: (
      sql: string,
      values?: unknown[],
    ) => Promise<{ rows: Record<string, unknown>[] }>;
    close: () => Promise<void>;
  };
  const tenant = "10000000-0000-4000-8000-000000000001";
  const other = "10000000-0000-4000-8000-000000000002";
  const user = "20000000-0000-4000-8000-000000000001";
  const otherUser = "20000000-0000-4000-8000-000000000002";
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.tenants(id uuid PRIMARY KEY);
      CREATE TABLE public.users(id uuid PRIMARY KEY, tenant_id uuid, role text, is_active boolean);
      CREATE TABLE public.user_roles(user_id uuid, tenant_id uuid, role text, is_active boolean);
      CREATE TABLE public.staff_roles(storage_key text, is_staff boolean, key text, aliases text[] DEFAULT '{}', is_active boolean DEFAULT true);
      CREATE TABLE public.notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,user_id uuid,type text,title text,body text,link text,is_read boolean,sent_at timestamptz DEFAULT now());
      CREATE TABLE public.account_settings(user_id uuid PRIMARY KEY,timezone text);
      CREATE TABLE public.applicant_workflow_instances(id uuid PRIMARY KEY,tenant_id uuid,worker_id uuid);
      GRANT SELECT ON public.users,public.user_roles TO authenticated;
      INSERT INTO public.tenants VALUES ('${tenant}'),('${other}');
      INSERT INTO auth.users VALUES ('${user}'),('${otherUser}');
      INSERT INTO public.users VALUES ('${user}','${tenant}','admin',true),('${otherUser}','${other}','admin',true);
      INSERT INTO public.staff_roles(storage_key,is_staff,key) VALUES ('admin',true,'admin'),('candidate',false,'candidate');
    `);
    for (const name of [
      "job_applications",
      "application_status_history",
      "interview_schedules",
      "workers",
      "employee_schedule_shifts",
      "applicant_attendance_logs",
      "worker_requests",
      "worker_onboarding_step_progress",
      "worker_shift_assignments",
      "clients",
      "facility",
      "job_requisitions",
      "compliance_checks",
      "worker_credentials",
      "worker_portal_documents",
      "worker_profession_document_uploads",
    ]) {
      await db.exec(
        `CREATE TABLE public.${name}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, status text, submitted_at text, conversion_status text, worker_id uuid, updated_at text);`,
      );
    }
    await db.exec(
      readFileSync(
        resolve(
          "supabase/migrations/20261202134414_notification_preferences.sql",
        ),
        "utf8",
      ),
    );
    await db.exec(`
        CREATE TABLE public.candidate_communications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,worker_id uuid,created_at timestamptz);
        CREATE TABLE public.applicant_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,worker_id uuid,created_at timestamptz);
        CREATE TABLE public.applicant_workflow_step_records(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,workflow_instance_id uuid);
        CREATE TABLE public.legal_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,is_published boolean);
        CREATE TABLE public.worker_license_records(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,worker_id uuid,expires_at date,certification_name text,license_type text,status text);
        ALTER TABLE public.users ADD COLUMN email text;
        ALTER TABLE public.workers ADD COLUMN candidate_id uuid;
        ALTER TABLE public.worker_credentials ADD COLUMN expiry_date date, ADD COLUMN license_name text;
        ALTER TABLE public.worker_profession_document_uploads ADD COLUMN expiry_date date, ADD COLUMN original_file_name text;
        ALTER TABLE public.employee_schedule_shifts ADD COLUMN work_date date, ADD COLUMN start_time time, ADD COLUMN end_time time, ADD COLUMN facility_id uuid, ADD COLUMN title text;
        ALTER TABLE public.applicant_attendance_logs ADD COLUMN clock_in_at timestamptz, ADD COLUMN facility_id uuid;
        ALTER TABLE public.worker_shift_assignments ADD COLUMN start_date date, ADD COLUMN end_date date;
      `);
    await db.exec(
      readFileSync(
        resolve(
          "supabase/migrations/20261202145120_notification_delivery_completion.sql",
        ),
        "utf8",
      ),
    );
  }, 30_000);
  afterAll(async () => {
    if (db) await db.close();
  });

  it.each(
    NOTIFICATION_CATEGORIES.flatMap((category) =>
      category.events.map((event) => ({
        category: category.id,
        event: event.id,
      })),
    ),
  )(
    "filters $event independently for each channel",
    async ({ category, event }) => {
      const settings = createDefaultNotificationSettings();
      settings.inApp.events[event] = false;
      await db.query(
        "INSERT INTO notification_preferences(tenant_id,user_id,settings) VALUES ($1,$2,$3) ON CONFLICT(tenant_id,user_id) DO UPDATE SET settings=excluded.settings",
        [tenant, user, JSON.stringify(settings)],
      );
      let result = await db.query(
        "INSERT INTO notifications(tenant_id,user_id,type) VALUES ($1,$2,$3) RETURNING in_app_enabled,desktop_enabled",
        [tenant, user, event],
      );
      expect(result.rows[0]).toEqual({
        in_app_enabled: false,
        desktop_enabled: true,
      });
      settings.inApp.events[event] = true;
      settings.push.categoriesEnabled[category] = false;
      await db.query(
        "UPDATE notification_preferences SET settings=$1 WHERE tenant_id=$2 AND user_id=$3",
        [JSON.stringify(settings), tenant, user],
      );
      result = await db.query(
        "INSERT INTO notifications(tenant_id,user_id,type) VALUES ($1,$2,$3) RETURNING in_app_enabled,desktop_enabled",
        [tenant, user, event],
      );
      expect(result.rows[0]).toEqual({
        in_app_enabled: true,
        desktop_enabled: false,
      });
      result = await db.query(
        "INSERT INTO notifications(tenant_id,user_id,type) VALUES ($1,$2,$3) RETURNING in_app_enabled,desktop_enabled",
        [other, otherUser, event],
      );
      expect(result.rows[0]).toEqual({
        in_app_enabled: true,
        desktop_enabled: true,
      });
    },
  );
  it("fanout only includes active staff in the event tenant", async () => {
    await db.query("INSERT INTO clients(id,tenant_id) VALUES ($1,$2)", [
      tenant,
      tenant,
    ]);
    const result = await db.query(
      "SELECT user_id FROM notifications WHERE type='new_client_added' AND title IS NOT NULL",
    );
    expect(result.rows).toEqual([{ user_id: user }]);
  });
  it.each([
    [
      "job_applications",
      null,
      { submitted_at: "2026-12-02" },
      "new_application",
    ],
    [
      "job_applications",
      { status: "submitted" },
      { status: "withdrawn" },
      "candidate_withdrawn",
    ],
    [
      "application_status_history",
      null,
      { from_status_name: "New", to_status_name: "Screening" },
      "application_status_changed",
    ],
    ["interview_schedules", null, {}, "interview_scheduled"],
    [
      "interview_schedules",
      { status: "upcoming" },
      { status: "cancelled" },
      "interview_rescheduled_canceled",
    ],
    [
      "interview_schedules",
      { start_time: "10:00" },
      { start_time: "11:00" },
      "interview_rescheduled_canceled",
    ],
    [
      "workers",
      null,
      { conversion_status: "converted" },
      "new_worker_onboarded",
    ],
    ["employee_schedule_shifts", null, {}, "schedule_updates"],
    [
      "applicant_attendance_logs",
      {},
      { clock_out_at: "2026-12-02" },
      "clock_in_out_alerts",
    ],
    [
      "worker_requests",
      null,
      { request_type: "time_off" },
      "time_off_requests",
    ],
    [
      "worker_onboarding_step_progress",
      { data: {} },
      { data: { offer_decision: "accepted" } },
      "offer_accepted",
    ],
    [
      "worker_onboarding_step_progress",
      { data: {} },
      { data: { offer_decision: "declined" } },
      "offer_declined",
    ],
    ["worker_shift_assignments", null, {}, "assignment_start_end"],
    ["clients", null, {}, "new_client_added"],
    ["facility", null, {}, "facility_updates"],
    ["job_requisitions", null, {}, "new_job_order"],
    [
      "job_requisitions",
      { status: "draft" },
      { status: "published" },
      "job_order_status_update",
    ],
    [
      "compliance_checks",
      { status: "pending" },
      { check_type: "background", status: "passed" },
      "background_check_completed",
    ],
    ["worker_credentials", null, {}, "compliance_document_uploaded"],
  ])(
    "classifies %s row transitions",
    async (source, previous, current, event) => {
      const result = await db.query(
        "SELECT notification_private.events_for_change($1,$2,$3) AS events",
        [source, previous && JSON.stringify(previous), JSON.stringify(current)],
      );
      expect(result.rows[0].events).toEqual([event]);
    },
  );
  it("does not emit on unchanged rows or application drafts", async () => {
    for (const source of [
      "job_applications",
      "interview_schedules",
      "employee_schedule_shifts",
      "compliance_checks",
    ]) {
      const result = await db.query(
        "SELECT notification_private.events_for_change($1,$2,$2) AS events",
        [source, JSON.stringify({ status: "pending", updated_at: "today" })],
      );
      expect(result.rows[0].events).toEqual([]);
    }
  });
  it("maps filled requisitions to both status and filled preferences", async () => {
    const result = await db.query(
      "SELECT notification_private.events_for_change('job_requisitions',$1,$2) AS events",
      [
        JSON.stringify({ status: "open" }),
        JSON.stringify({ status: "filled" }),
      ],
    );
    expect(result.rows[0].events).toEqual([
      "job_order_status_update",
      "job_order_filled",
    ]);
  });
  it.each([
    [
      "job_requisitions",
      { status: "open" },
      { status: "closed", cancelled_at: "2026-12-02T10:00:00Z" },
      ["job_order_status_update", "job_order_canceled"],
    ],
    [
      "applicant_workflow_step_records",
      { status: "completed" },
      {
        step_type: "i9-section-1",
        status: "completed",
        review_decision: "complete",
      },
      ["i9_verification_completed"],
    ],
    [
      "applicant_messages",
      null,
      { client_id: tenant, sender_role: "applicant" },
      ["client_message"],
    ],
    [
      "candidate_communications",
      null,
      { client_id: tenant, direction: "inbound" },
      ["client_message"],
    ],
    [
      "legal_documents",
      null,
      { is_published: true },
      ["contract_agreement_updates"],
    ],
  ])(
    "maps remaining producer %s",
    async (source, previous, current, expected) => {
      const result = await db.query(
        "SELECT notification_private.events_for_change($1,$2,$3) AS events",
        [source, previous && JSON.stringify(previous), JSON.stringify(current)],
      );
      expect(result.rows[0].events).toEqual(expected);
    },
  );
  it("does not confuse normal closure, candidate I-9 acknowledgement or outbound client mail with completion events", async () => {
    for (const [source, current] of [
      ["job_requisitions", { status: "closed" }],
      [
        "applicant_workflow_step_records",
        { status: "completed", step_type: "i9-section-1" },
      ],
      [
        "candidate_communications",
        { client_id: tenant, direction: "outbound" },
      ],
    ]) {
      const result = await db.query(
        "SELECT notification_private.events_for_change($1,null,$2) AS events",
        [source, JSON.stringify(current)],
      );
      expect(
        (result.rows[0].events as string[]).filter((e) =>
          [
            "i9_verification_completed",
            "client_message",
            "job_order_canceled",
          ].includes(e),
        ),
      ).toEqual([]);
    }
  });
  it("schedules expiring credentials/documents, attendance, and assignment dates once per event", async () => {
    await db.exec("BEGIN");
    try {
      const worker = "30000000-0000-4000-8000-000000000001";
      await db.query(
        "INSERT INTO workers(id,tenant_id,candidate_id) VALUES ($1,$2,$1)",
        [worker, tenant],
      );
      await db.query(
        "INSERT INTO worker_credentials(tenant_id,worker_id,expiry_date,license_name,status) VALUES ($1,$2,'2026-12-05','RN license','approved')",
        [tenant, worker],
      );
      await db.query(
        "INSERT INTO worker_profession_document_uploads(tenant_id,worker_id,expiry_date,original_file_name,status) VALUES ($1,$2,'2026-12-15','Required document','uploaded')",
        [tenant, worker],
      );
      await db.query(
        "INSERT INTO employee_schedule_shifts(tenant_id,worker_id,work_date,start_time,end_time,title) VALUES ($1,$2,'2026-12-02','09:00','17:00','Day shift')",
        [tenant, worker],
      );
      await db.query(
        "INSERT INTO worker_shift_assignments(tenant_id,worker_id,start_date,end_date,status) VALUES ($1,$2,'2026-12-02','2026-12-02','assigned')",
        [tenant, worker],
      );
      await db.query(
        "SELECT enqueue_scheduled_notifications('2026-12-02T14:20Z',$1)",
        [tenant],
      );
      await db.query(
        "SELECT enqueue_scheduled_notifications('2026-12-02T15:30Z',$1)",
        [tenant],
      );
      const events = await db.query(
        "SELECT type,event_key FROM notifications WHERE tenant_id=$1 AND event_key IS NOT NULL",
        [tenant],
      );
      expect(new Set(events.rows.map((r) => r.type))).toEqual(
        new Set([
          "certification_expiring",
          "certification_expiring_soon",
          "document_expiring",
          "no_show_late_alerts",
          "assignment_start_end",
        ]),
      );
      expect(
        events.rows.filter((r) => r.type === "no_show_late_alerts"),
      ).toHaveLength(2);
      const again = await db.query(
        "SELECT enqueue_scheduled_notifications('2026-12-02T15:35Z',$1) AS created",
        [tenant],
      );
      expect(again.rows[0].created).toBe(0);
    } finally {
      await db.exec("ROLLBACK");
    }
  });
  it("queues background push independently of desktop banners and claims each job once", async () => {
    await db.exec("BEGIN");
    try {
      const settings = createDefaultNotificationSettings();
      settings.desktopPush = false;
      await db.query(
        "UPDATE notification_preferences SET settings=$1 WHERE tenant_id=$2 AND user_id=$3",
        [JSON.stringify(settings), tenant, user],
      );
      await db.query(
        'INSERT INTO notification_push_subscriptions(tenant_id,user_id,endpoint,keys) VALUES($1,$2,\'https://fcm.googleapis.com/test\',\'{"auth":"a","p256dh":"b"}\')',
        [tenant, user],
      );
      const notice = await db.query(
        "INSERT INTO notifications(tenant_id,user_id,type) VALUES($1,$2,'new_application') RETURNING push_enabled,desktop_enabled",
        [tenant, user],
      );
      expect(notice.rows[0]).toEqual({
        push_enabled: true,
        desktop_enabled: false,
      });
      const jobs = await db.query(
        "SELECT * FROM claim_notification_delivery_jobs(50,$1)",
        [tenant],
      );
      expect(jobs.rows).toHaveLength(1);
      expect(
        (
          await db.query(
            "SELECT * FROM claim_notification_delivery_jobs(50,$1)",
            [tenant],
          )
        ).rows,
      ).toHaveLength(0);
    } finally {
      await db.exec("ROLLBACK");
    }
  });
  it("does not let authenticated users invoke the delivery worker or read subscriptions", async () => {
    await db.exec("SET ROLE authenticated");
    try {
      await expect(
        db.query("SELECT * FROM claim_notification_delivery_jobs()"),
      ).rejects.toThrow(/permission denied/);
      await expect(
        db.query("SELECT * FROM notification_push_subscriptions"),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("RESET ROLE");
    }
  });
  it("RLS hides other users and tenants, and direct writes are forbidden", async () => {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [
      otherUser,
    ]);
    await db.exec("SET ROLE authenticated");
    try {
      const result = await db.query("SELECT * FROM notification_preferences");
      expect(result.rows).toEqual([]);
      await expect(
        db.query(
          "INSERT INTO notification_preferences(tenant_id,user_id,settings) VALUES ($1,$2,'{}')",
          [tenant, otherUser],
        ),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("RESET ROLE");
    }
  });
});
