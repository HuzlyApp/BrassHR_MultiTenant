-- Cover high-traffic application relationships and referential checks.
-- Existing covering btree indexes (including reordered equality keys) are preserved.
-- Smaller-table and audit-actor FKs remain separately dispositioned in the audit ledger.
SET lock_timeout = '3s';
SET statement_timeout = '120s';
DO $audit$
DECLARE fk record;
BEGIN
  FOR fk IN
    SELECT c.conrelid, c.conkey, t.relname,
      (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
       FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS columns
    FROM (VALUES
      ('applicant_workflow_instances', 'applicant_workflow_instances_converted_worker_id_fkey'),
      ('applicant_workflow_instances', 'applicant_workflow_instances_onboarding_flow_id_fkey'),
      ('applicant_workflow_instances', 'applicant_workflow_instances_workflow_id_fkey'),
      ('job_applications', 'job_applications_applicant_auth_user_id_fkey'),
      ('job_applications', 'job_applications_applicant_profile_id_fkey'),
      ('job_applications', 'job_applications_assigned_recruiter_user_id_fkey'),
      ('job_applications', 'job_applications_job_requisition_id_fkey'),
      ('job_applications', 'job_applications_status_id_fkey'),
      ('job_applications', 'job_applications_tenant_profession_id_fkey'),
      ('job_applications', 'job_applications_worker_id_fkey'),
      ('job_applications', 'job_applications_workflow_id_fkey'),
      ('worker', 'worker_assigned_recruiter_user_id_fkey'),
      ('worker', 'worker_converted_worker_id_fkey'),
      ('worker', 'worker_onboarding_flow_id_fkey'),
      ('onboarding_flows', 'onboarding_flows_profession_id_fkey'),
      ('onboarding_flows', 'onboarding_flows_source_template_id_fkey'),
      ('onboarding_flows', 'onboarding_flows_template_id_fkey'),
      ('job_requisitions', 'job_requisitions_assigned_recruiter_user_id_fkey'),
      ('job_requisitions', 'job_requisitions_industry_key_fkey'),
      ('job_requisitions', 'job_requisitions_msp_client_id_fkey'),
      ('job_requisitions', 'job_requisitions_msp_id_fkey'),
      ('job_requisitions', 'job_requisitions_profession_id_fkey'),
      ('job_requisitions', 'job_requisitions_specialty_id_fkey'),
      ('job_requisitions', 'job_requisitions_workflow_id_fkey'),
      ('job_requisitions', 'job_requisitions_workflow_mapping_id_fkey'),
      ('application_status_history', 'application_status_history_from_status_id_fkey'),
      ('application_status_history', 'application_status_history_to_status_id_fkey')
    ) wanted(table_name, constraint_name)
    JOIN pg_class t ON t.relname = wanted.table_name
    JOIN pg_namespace n ON n.oid = t.relnamespace AND n.nspname = 'public'
    JOIN pg_constraint c ON c.conrelid = t.oid AND c.conname = wanted.constraint_name AND c.contype = 'f'
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_index i JOIN pg_class ix ON ix.oid = i.indexrelid
      JOIN pg_am am ON am.oid = ix.relam
      WHERE i.indrelid = c.conrelid AND i.indisvalid AND i.indisready
        AND i.indpred IS NULL AND i.indexprs IS NULL AND am.amname = 'btree'
        AND (i.indkey::smallint[])[0:cardinality(c.conkey)-1] @> c.conkey
    )
  LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (%s)',
      'audit_fk_' || substr(fk.relname, 1, 32) || '_' || substr(md5(fk.columns), 1, 10),
      fk.relname, fk.columns);
  END LOOP;
END
$audit$;
;

