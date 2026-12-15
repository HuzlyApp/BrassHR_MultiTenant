import type { SupabaseClient } from "@supabase/supabase-js";

export type ClientMergeFieldCheck = {
  hasClientMergeFields: boolean;
  matchedFields: string[];
};

const BLOCKED_EXACT_TOKENS = new Set([
  "client",
  "client_id",
  "clientid",
  "client_name",
  "clientname",
  "client_contact",
  "clientcontact",
  "client_email",
  "clientemail",
  "client_address",
  "clientaddress",
  "contract_group",
  "contractgroup",
  "msp",
  "msp_name",
  "mspname",
  "msp_client",
  "mspclient",
  "msp_client_name",
  "mspclientname",
  "source_job_id",
  "sourcejobid",
  "external_requisition_id",
  "externalrequisitionid",
  "external_req_id",
  "externalreqid",
  "facility",
  "facility_id",
  "facilityid",
  "facility_name",
  "facilityname",
  "bill_rate",
  "billrate",
  "bill_code",
  "billcode",
  "eor_type",
  "eortype",
]);

const BLOCKED_PREFIX_RE = /^(client|msp|facility|bill_rate|billrate|contract_group|source_job|eor_)(_|$)/i;
const MUSTACHE_RE = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

function normalizeToken(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
}

export function isClientMergeFieldToken(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const norm = normalizeToken(trimmed);
  const compact = norm.replace(/_/g, "");
  return BLOCKED_EXACT_TOKENS.has(norm) || BLOCKED_EXACT_TOKENS.has(compact) || BLOCKED_PREFIX_RE.test(norm);
}

export function extractMergeTokens(text: string | null | undefined): string[] {
  if (!text) return [];
  const found: string[] = [];
  for (const match of text.matchAll(MUSTACHE_RE)) {
    const token = match[1]?.trim();
    if (token) found.push(token);
  }
  return found;
}

export function findClientMergeFieldsInText(
  ...parts: Array<string | null | undefined>
): ClientMergeFieldCheck {
  const matched = new Set<string>();
  for (const part of parts) {
    for (const token of extractMergeTokens(part)) {
      if (isClientMergeFieldToken(token)) matched.add(token);
    }
  }
  const matchedFields = [...matched];
  return { hasClientMergeFields: matchedFields.length > 0, matchedFields };
}

export function findClientMergeFieldsInEmailTemplate(input: {
  subject?: string | null;
  body_html?: string | null;
  body_text?: string | null;
  variables?: Array<{ key?: string | null }> | null;
}): ClientMergeFieldCheck {
  const matched = new Set<string>(
    findClientMergeFieldsInText(input.subject, input.body_html, input.body_text).matchedFields
  );
  for (const variable of input.variables ?? []) {
    const key = variable?.key?.trim();
    if (key && isClientMergeFieldToken(key)) matched.add(key);
  }
  const matchedFields = [...matched];
  return { hasClientMergeFields: matchedFields.length > 0, matchedFields };
}

export function findClientMergeFieldsInRecruiterTemplate(input: {
  name?: string | null;
  description?: string | null;
  fields?: Array<{
    variable_name?: string | null;
    app_data_source?: string | null;
    label?: string | null;
  }> | null;
}): ClientMergeFieldCheck {
  const matched = new Set<string>(
    findClientMergeFieldsInText(input.name, input.description).matchedFields
  );
  for (const field of input.fields ?? []) {
    const varName = field.variable_name?.trim() ?? "";
    const dataSource = field.app_data_source?.trim() ?? "";
    if (isClientMergeFieldToken(varName)) matched.add(varName);
    if (isClientMergeFieldToken(dataSource)) matched.add(dataSource);
    for (const token of extractMergeTokens(field.label)) {
      if (isClientMergeFieldToken(token)) matched.add(token);
    }
  }
  const matchedFields = [...matched];
  return { hasClientMergeFields: matchedFields.length > 0, matchedFields };
}

type StarterSpec = {
  name: string;
  description: string;
  category: "offer_letter" | "contractor_agreement";
  roles: Array<{
    role_key: "candidate" | "hiring_manager" | "hr_admin";
    label: string;
    designation: "Signer";
    signing_order: number;
  }>;
  fields: Array<{
    variable_name: string;
    label: string;
    field_type: "text" | "date" | "signature";
    app_data_source:
      | "candidate_name"
      | "position_title"
      | "department"
      | "location"
      | "pay_rate"
      | "start_date"
      | "company_name"
      | "employment_type";
    assigned_role_key: "candidate" | "hr_admin";
    required: boolean;
  }>;
};

const SMB_STARTER_TEMPLATES: readonly StarterSpec[] = [
  {
    name: "SMB Offer Letter (Standard Direct Hire)",
    description:
      "Standard direct-hire offer letter for SMB employees with department, location, start date, and pay rate (no client merge fields).",
    category: "offer_letter",
    roles: [
      { role_key: "candidate", label: "Candidate", designation: "Signer", signing_order: 1 },
      { role_key: "hr_admin", label: "HR / Hiring Manager", designation: "Signer", signing_order: 2 },
    ],
    fields: [
      { variable_name: "candidate_name", label: "Employee Name", field_type: "text", app_data_source: "candidate_name", assigned_role_key: "candidate", required: true },
      { variable_name: "company_name", label: "Company Name", field_type: "text", app_data_source: "company_name", assigned_role_key: "hr_admin", required: true },
      { variable_name: "position_title", label: "Position Title", field_type: "text", app_data_source: "position_title", assigned_role_key: "hr_admin", required: true },
      { variable_name: "department", label: "Department", field_type: "text", app_data_source: "department", assigned_role_key: "hr_admin", required: true },
      { variable_name: "location", label: "Work Location", field_type: "text", app_data_source: "location", assigned_role_key: "hr_admin", required: true },
      { variable_name: "pay_rate", label: "Pay Rate", field_type: "text", app_data_source: "pay_rate", assigned_role_key: "hr_admin", required: true },
      { variable_name: "start_date", label: "Start Date", field_type: "date", app_data_source: "start_date", assigned_role_key: "hr_admin", required: true },
    ],
  },
  {
    name: "SMB Employment Agreement (W2 Direct Hire)",
    description:
      "Direct-hire W2 employment agreement for SMB tenants using company, department, and location fields without client/MSP terms.",
    category: "contractor_agreement",
    roles: [
      { role_key: "candidate", label: "Employee", designation: "Signer", signing_order: 1 },
      { role_key: "hr_admin", label: "Company Representative", designation: "Signer", signing_order: 2 },
    ],
    fields: [
      { variable_name: "candidate_name", label: "Employee Name", field_type: "text", app_data_source: "candidate_name", assigned_role_key: "candidate", required: true },
      { variable_name: "company_name", label: "Employer Name", field_type: "text", app_data_source: "company_name", assigned_role_key: "hr_admin", required: true },
      { variable_name: "employment_type", label: "Employment Type", field_type: "text", app_data_source: "employment_type", assigned_role_key: "hr_admin", required: true },
      { variable_name: "department", label: "Department", field_type: "text", app_data_source: "department", assigned_role_key: "hr_admin", required: true },
      { variable_name: "location", label: "Location", field_type: "text", app_data_source: "location", assigned_role_key: "hr_admin", required: true },
      { variable_name: "start_date", label: "Effective Date", field_type: "date", app_data_source: "start_date", assigned_role_key: "hr_admin", required: true },
    ],
  },
];

/**
 * Ensure an SMB tenant has the default SMB Offer & Agreement starter templates (FSD P13).
 * Staffing tenants never receive SMB starter templates.
 */
export async function ensureSmbOfferAgreementStarterTemplates(
  supabase: SupabaseClient,
  tenantId: string,
  actorUserId?: string | null
): Promise<void> {
  try {
    const { data: existing, error: checkError } = await supabase
      .from("recruiter_templates")
      .select("id, name, edition_scope")
      .eq("tenant_id", tenantId)
      .in("name", SMB_STARTER_TEMPLATES.map((t) => t.name));

    if (checkError) return;
    const existingNames = new Set(
      ((existing ?? []) as Array<{ name?: string | null }>).map((r) => String(r.name ?? ""))
    );

    for (const spec of SMB_STARTER_TEMPLATES) {
      if (existingNames.has(spec.name)) continue;
      const { data: inserted, error: insertError } = await supabase
        .from("recruiter_templates")
        .insert({
          tenant_id: tenantId,
          name: spec.name,
          description: spec.description,
          category: spec.category,
          status: "draft",
          expiration_hours: 168,
          edition_scope: "smb",
          created_by: actorUserId ?? null,
          updated_by: actorUserId ?? null,
        })
        .select("id")
        .single();

      if (insertError || !inserted?.id) continue;
      const templateId = String(inserted.id);
      await supabase.from("recruiter_template_roles").insert(
        spec.roles.map((role) => ({
          template_id: templateId,
          role_key: role.role_key,
          label: role.label,
          designation: role.designation,
          signing_order: role.signing_order,
        }))
      );
      await supabase.from("recruiter_template_fields").insert(
        spec.fields.map((field, index) => ({
          template_id: templateId,
          variable_name: field.variable_name,
          label: field.label,
          field_type: field.field_type,
          app_data_source: field.app_data_source,
          assigned_role_key: field.assigned_role_key,
          required: field.required,
          sort_order: index,
        }))
      );
    }
  } catch {
    /* Non-blocking starter template seed */
  }
}
