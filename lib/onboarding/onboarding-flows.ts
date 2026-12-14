import type { OnboardingDbClient } from "@/lib/onboarding/load-tenant-config";
import {
  isSerializableWorkflowState,
  type SerializableWorkflowState,
} from "@/lib/onboarding/workflow-builder-serialization";
import {
  workflowTemplateDraft,
  getWorkflowTemplateById,
  presetEdition,
} from "@/lib/onboarding/workflow-templates";
import {
  loadFlowBuilderDraft,
  replaceFlowStepsFromDraft,
} from "@/lib/onboarding/flow-steps-sync";
import { normalizeFlowNameKey } from "@/lib/onboarding/validate-flow-name";
import { resolveOnboardingLibraryForFlows } from "@/lib/onboarding/onboarding-libraries";
import type { WorkflowTemplateRow } from "@/lib/onboarding/workflow-templates";
import { createDefaultWorkflowState } from "@/lib/onboarding/default-workflow";
import { requireProfessionForEmploymentFlow } from "@/lib/professions/service";
import type { Edition } from "@/lib/tenant/edition-features";
import { getTenantEdition } from "@/lib/tenant/smb-gating";

export type OnboardingFlowStatus = "draft" | "published" | "unpublished";

export type OnboardingFlowRow = {
  id: string;
  tenant_id: string;
  library_id: string | null;
  template_id: string | null;
  name: string;
  status: OnboardingFlowStatus;
  created_as_blank: boolean;
  builder_draft: SerializableWorkflowState;
  published_builder_draft?: SerializableWorkflowState | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type OnboardingFlowListItem = {
  id: string;
  name: string;
  status: OnboardingFlowStatus;
  libraryId: string | null;
  templateId: string | null;
  createdAsBlank: boolean;
  createdAt: string;
  updatedAt: string;
};

export type OnboardingFlowDetail = OnboardingFlowListItem & {
  builderDraft: SerializableWorkflowState;
  hasPendingDraft?: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  professionId: string | null;
  professionName: string | null;
  employmentType: string | null;
};

type OnboardingFlowRowWithProfession = OnboardingFlowRow & {
  profession_id?: string | null;
  employment_type?: string | null;
  tenant_professions?: { name: string } | { name: string }[] | null;
};

const FLOW_DETAIL_SELECT =
  "id, tenant_id, library_id, template_id, name, status, created_as_blank, builder_draft, published_builder_draft, created_by, updated_by, created_at, updated_at, profession_id, employment_type, tenant_professions(name)";

function parseDraft(raw: unknown): SerializableWorkflowState {
  if (isSerializableWorkflowState(raw)) return raw;
  return { nodes: [], edges: [] };
}

function professionNameFromJoin(
  joined: OnboardingFlowRowWithProfession["tenant_professions"]
): string | null {
  if (!joined) return null;
  const row = Array.isArray(joined) ? joined[0] : joined;
  const name = row?.name?.trim();
  return name || null;
}

function toListItem(row: OnboardingFlowRow): OnboardingFlowListItem {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    libraryId: row.library_id,
    templateId: row.template_id,
    createdAsBlank: row.created_as_blank,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toDetail(row: OnboardingFlowRowWithProfession): OnboardingFlowDetail {
  return {
    ...toListItem(row),
    builderDraft: parseDraft(row.builder_draft),
    hasPendingDraft: Boolean(pendingFlowDraft(row.builder_draft)),
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    professionId: row.profession_id ? String(row.profession_id) : null,
    professionName: professionNameFromJoin(row.tenant_professions),
    employmentType: row.employment_type?.trim() || null,
  };
}

export function isPublishedFlowStatus(status: OnboardingFlowStatus): boolean {
  return status === "published";
}

export async function findDuplicateOnboardingFlowName(
  supabase: OnboardingDbClient,
  tenantId: string,
  name: string,
  opts?: { excludeFlowId?: string }
): Promise<string | null> {
  const normalized = normalizeFlowNameKey(name);
  if (!normalized) return "Flow name is required.";

  const { data, error } = await supabase
    .from("onboarding_flows")
    .select("id, name")
    .eq("tenant_id", tenantId);

  if (error) throw error;

  for (const row of data ?? []) {
    if (opts?.excludeFlowId && String(row.id) === opts.excludeFlowId) continue;
    if (normalizeFlowNameKey(String(row.name)) === normalized) {
      return `A flow named "${name.trim()}" already exists. Please choose another name.`;
    }
  }

  return null;
}

export type OnboardingFlowsListResult = {
  flows: OnboardingFlowListItem[];
  publishedCount: number;
  unpublishedCount: number;
  library: { id: string; name: string; slug: string } | null;
};

/**
 * Default applicant-facing onboarding flow for all job applications.
 * Job tokens still bind applications to a job; stepper steps always come from this flow.
 */
export const DEFAULT_ONBOARDING_FLOW_NAME = "Worker Onboarding";

export const DEFAULT_W2_FLOW_NAME = "W2 Employee Workflow";
export const DEFAULT_1099_FLOW_NAME = "1099 Contractor Workflow";
export const DEFAULT_RNR_FLOW_NAME = "RNR Worker Workflow";
/** Legacy flow name for Recruit and Release before RNR became first-class. */
export const DEFAULT_RR_FLOW_NAME = "R&R Workflow";

export const DEFAULT_W2_PRESET_NAME = "Default W2 Employee Workflow";
export const DEFAULT_1099_PRESET_NAME = "Default 1099 Contractor Workflow";
export const DEFAULT_RNR_PRESET_NAME = "Default RNR Worker Workflow";
/** Legacy preset name; prefer DEFAULT_RNR_PRESET_NAME. */
export const DEFAULT_RR_PRESET_NAME = "Default R&R Workflow";

type EmploymentFlowSeed = {
  presetName: string;
  fallbackPresetNames?: readonly string[];
  flowName: string;
  legacyFlowNames?: readonly string[];
  employmentType: "W2" | "1099" | "RNR";
  sortOrder: number;
  optional?: boolean;
};

const DEFAULT_EMPLOYMENT_FLOW_SEEDS: readonly EmploymentFlowSeed[] = [
  {
    presetName: DEFAULT_W2_PRESET_NAME,
    flowName: DEFAULT_W2_FLOW_NAME,
    employmentType: "W2",
    sortOrder: 2,
  },
  {
    presetName: DEFAULT_1099_PRESET_NAME,
    flowName: DEFAULT_1099_FLOW_NAME,
    employmentType: "1099",
    sortOrder: 3,
  },
  {
    presetName: DEFAULT_RNR_PRESET_NAME,
    fallbackPresetNames: [DEFAULT_RR_PRESET_NAME],
    flowName: DEFAULT_RNR_FLOW_NAME,
    legacyFlowNames: [DEFAULT_RR_FLOW_NAME],
    employmentType: "RNR",
    sortOrder: 4,
    optional: true,
  },
];

async function findOnboardingFlowRowByName(
  supabase: OnboardingDbClient,
  tenantId: string,
  flowName: string
): Promise<OnboardingFlowRow | null> {
  const target = normalizeFlowNameKey(flowName);
  const { data, error } = await supabase
    .from("onboarding_flows")
    .select(
      "id, tenant_id, library_id, template_id, name, status, created_as_blank, builder_draft, created_by, updated_by, created_at, updated_at"
    )
    .eq("tenant_id", tenantId);

  if (error) throw error;

  for (const row of data ?? []) {
    if (normalizeFlowNameKey(String(row.name ?? "")) === target) {
      return row as OnboardingFlowRow;
    }
  }
  return null;
}

/**
 * Ensures a published "Worker Onboarding" flow exists for the tenant.
 * Creates it from the platform default 6-step canvas when missing.
 */
export async function ensureWorkerOnboardingFlow(
  supabase: OnboardingDbClient,
  tenantId: string,
  createdBy?: string | null
): Promise<OnboardingFlowDetail> {
  const existing = await findOnboardingFlowRowByName(
    supabase,
    tenantId,
    DEFAULT_ONBOARDING_FLOW_NAME
  );

  if (existing) {
    const detail = await getOnboardingFlowById(supabase, tenantId, existing.id);
    if (!detail) {
      throw new Error(`Worker Onboarding flow ${existing.id} could not be loaded.`);
    }
    return detail;
  }

  const library = await resolveOnboardingLibraryForFlows(supabase, tenantId, {
    librarySlug: "onboarding",
  });
  if (!library) {
    throw new Error("Onboarding library is missing for this organization.");
  }

  const builderDraft = createDefaultWorkflowState();
  const { data, error } = await supabase
    .from("onboarding_flows")
    .insert({
      tenant_id: tenantId,
      library_id: library.id,
      template_id: null,
      name: DEFAULT_ONBOARDING_FLOW_NAME,
      status: "published",
      created_as_blank: false,
      builder_draft: builderDraft,
      published_builder_draft: builderDraft,
      sort_order: 1,
      created_by: createdBy ?? null,
      updated_by: createdBy ?? null,
    })
    .select("id")
    .single();

  if (error) throw error;
  if (!data?.id) {
    throw new Error("Failed to create Worker Onboarding flow.");
  }

  if (builderDraft.nodes.length) {
    await replaceFlowStepsFromDraft(supabase, String(data.id), builderDraft);
  }

  const created = await getOnboardingFlowById(supabase, tenantId, String(data.id));
  if (!created) {
    throw new Error("Failed to load Worker Onboarding flow after create.");
  }
  return created;
}

/**
 * Resolve the published Worker Onboarding flow used for all applicant job applications.
 */
export async function resolvePublishedWorkerOnboardingFlow(
  supabase: OnboardingDbClient,
  tenantId: string,
  createdBy?: string | null
): Promise<OnboardingFlowDetail> {
  const ensured = await ensureWorkerOnboardingFlow(supabase, tenantId, createdBy);
  const flow = await getOnboardingFlowById(supabase, tenantId, ensured.id, { publishedOnly: true });
  if (!flow) throw new Error("Worker Onboarding is not published for this organization.");
  if (flow.status !== "published") {
    throw new Error("Worker Onboarding is not published for this organization.");
  }
  if (!isSerializableWorkflowState(flow.builderDraft) || !flow.builderDraft.nodes.length) {
    throw new Error("Worker Onboarding has no applicant steps configured.");
  }
  return flow;
}

async function loadPublishedPresetByName(
  supabase: OnboardingDbClient,
  presetName: string
): Promise<WorkflowTemplateRow | null> {
  const { data, error } = await supabase
    .from("onboarding_templates")
    .select(
      "id, tenant_id, name, description, type, status, employment_type, template_type, is_system_preset, is_editable, version, builder_draft, flow_name, created_by, updated_by, created_at, updated_at"
    )
    .eq("type", "preset")
    .eq("status", "published")
    .eq("name", presetName)
    .maybeSingle();

  if (error) throw error;
  return (data as WorkflowTemplateRow | null) ?? null;
}

async function loadPublishedPresetForSeed(
  supabase: OnboardingDbClient,
  seed: EmploymentFlowSeed
): Promise<WorkflowTemplateRow | null> {
  const names = [seed.presetName, ...(seed.fallbackPresetNames ?? [])];
  for (const name of names) {
    const preset = await loadPublishedPresetByName(supabase, name);
    if (preset) return preset;
  }
  return null;
}

async function loadIndustryPresetForEmployment(
  supabase: OnboardingDbClient,
  tenantId: string,
  employmentType: "W2" | "1099" | "RNR",
  edition: Edition = "staffing"
): Promise<WorkflowTemplateRow | null> {
  const { data: tenant, error: tenantError } = await supabase
    .from("tenants")
    .select("primary_industry_key")
    .eq("id", tenantId)
    .maybeSingle();
  if (tenantError) throw tenantError;

  const preferred =
    (tenant as { primary_industry_key?: string | null } | null)?.primary_industry_key ===
    "technology"
      ? "technology"
      : "healthcare";

  const { data, error } = await supabase
    .from("onboarding_templates")
    .select(
      "id, tenant_id, name, description, type, status, employment_type, industry_key, template_type, is_system_preset, is_editable, version, edition, builder_draft, flow_name, created_by, updated_by, created_at, updated_at"
    )
    .eq("type", "preset")
    .eq("status", "published")
    .eq("is_system_preset", true)
    .eq("employment_type", employmentType);
  if (error) throw error;

  // SMB tenants seed from the SMB presets only; Staffing tenants never get an SMB preset.
  const rows = ((data ?? []) as Array<WorkflowTemplateRow & { industry_key?: string | null }>).filter(
    (row) => presetEdition(row) === edition
  );
  return (
    rows.find((row) => row.industry_key === preferred) ??
    rows.find((row) => row.industry_key === "healthcare") ??
    rows[0] ??
    null
  );
}

async function employmentTypedFlowExists(
  supabase: OnboardingDbClient,
  tenantId: string,
  seed: EmploymentFlowSeed
): Promise<boolean> {
  const names = [seed.flowName, ...(seed.legacyFlowNames ?? [])];
  for (const name of names) {
    if (await findOnboardingFlowRowByName(supabase, tenantId, name)) return true;
  }
  return false;
}

async function insertEmploymentTypedFlow(
  supabase: OnboardingDbClient,
  tenantId: string,
  libraryId: string,
  seed: EmploymentFlowSeed,
  createdBy?: string | null,
  edition: Edition = "staffing"
): Promise<void> {
  const preset =
    edition === "smb"
      ? await loadIndustryPresetForEmployment(supabase, tenantId, seed.employmentType, "smb")
      : ((await loadPublishedPresetForSeed(supabase, seed)) ??
        (await loadIndustryPresetForEmployment(supabase, tenantId, seed.employmentType)));
  if (!preset) {
    if (seed.optional) return;
    throw new Error(
      `Missing published system preset "${seed.presetName}". Cannot seed default onboarding flows.`
    );
  }

  const builderDraft = await workflowTemplateDraft(supabase, preset);
  const { data, error } = await supabase
    .from("onboarding_flows")
    .insert({
      tenant_id: tenantId,
      library_id: libraryId,
      template_id: preset.id,
      name: seed.flowName,
      status: "published",
      employment_type: seed.employmentType,
      created_as_blank: false,
      builder_draft: builderDraft,
      published_builder_draft: builderDraft,
      sort_order: seed.sortOrder,
      created_by: createdBy ?? null,
      updated_by: createdBy ?? null,
    })
    .select("id")
    .single();

  if (error) throw error;
  if (data?.id && builderDraft.nodes.length) {
    await replaceFlowStepsFromDraft(supabase, String(data.id), builderDraft);
  }
}

async function ensureMissingEmploymentTypedFlows(
  supabase: OnboardingDbClient,
  tenantId: string,
  libraryId: string,
  createdBy?: string | null
): Promise<void> {
  // If the edition cannot be read, seed as Staffing: the existing behaviour.
  const edition = await getTenantEdition(supabase, tenantId).catch(() => "staffing" as const);
  for (const seed of DEFAULT_EMPLOYMENT_FLOW_SEEDS) {
    // SMB FSD P12: RnR (and EOR) are Staffing-only worker types.
    if (edition === "smb" && seed.employmentType === "RNR") continue;
    if (await employmentTypedFlowExists(supabase, tenantId, seed)) continue;
    await insertEmploymentTypedFlow(supabase, tenantId, libraryId, seed, createdBy, edition);
  }
}

/**
 * When an onboarding library has no flows yet, seed published Worker Onboarding
 * (default applicant flow) plus W2, 1099, and RNR flows from system presets.
 * Always ensures Worker Onboarding exists even when other flows are already present.
 */
export async function ensureDefaultTenantOnboardingFlows(
  supabase: OnboardingDbClient,
  tenantId: string,
  libraryId: string,
  createdBy?: string | null
): Promise<void> {
  const { count, error: countError } = await supabase
    .from("onboarding_flows")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("library_id", libraryId);

  if (countError) throw countError;

  if (!count || count === 0) {
    const workerDraft = createDefaultWorkflowState();
    const { data: workerFlow, error: workerError } = await supabase
      .from("onboarding_flows")
      .insert({
        tenant_id: tenantId,
        library_id: libraryId,
        template_id: null,
        name: DEFAULT_ONBOARDING_FLOW_NAME,
        status: "published",
        created_as_blank: false,
        builder_draft: workerDraft,
        published_builder_draft: workerDraft,
        sort_order: 1,
        created_by: createdBy ?? null,
        updated_by: createdBy ?? null,
      })
      .select("id")
      .single();

    if (workerError) throw workerError;
    if (workerFlow?.id && workerDraft.nodes.length) {
      await replaceFlowStepsFromDraft(supabase, String(workerFlow.id), workerDraft);
    }

    await ensureMissingEmploymentTypedFlows(supabase, tenantId, libraryId, createdBy);

    try {
      const { ensureEmploymentTypeDefaultMappings } = await import(
        "@/lib/workflow-mappings/service"
      );
      await ensureEmploymentTypeDefaultMappings(supabase as never, tenantId, createdBy);
    } catch {
      // Mapping seed is best-effort; jobs still resolve once mappings exist.
    }
    return;
  }

  await ensureWorkerOnboardingFlow(supabase, tenantId, createdBy);
  await ensureMissingEmploymentTypedFlows(supabase, tenantId, libraryId, createdBy);

  try {
    const { ensureEmploymentTypeDefaultMappings } = await import(
      "@/lib/workflow-mappings/service"
    );
    await ensureEmploymentTypeDefaultMappings(supabase as never, tenantId, createdBy);
  } catch {
    // best-effort
  }
}

/** @deprecated Use ensureDefaultTenantOnboardingFlows */
export async function ensureDefaultTenantOnboardingFlow(
  supabase: OnboardingDbClient,
  tenantId: string,
  libraryId: string,
  createdBy?: string | null
): Promise<void> {
  return ensureDefaultTenantOnboardingFlows(supabase, tenantId, libraryId, createdBy);
}

export async function listOnboardingFlows(
  supabase: OnboardingDbClient,
  tenantId: string,
  opts?: { libraryId?: string; librarySlug?: string; status?: "published" | "unpublished" }
): Promise<OnboardingFlowsListResult> {
  const library = await resolveOnboardingLibraryForFlows(supabase, tenantId, {
    libraryId: opts?.libraryId,
    librarySlug: opts?.librarySlug,
  });

  if (!library) {
    return { flows: [], publishedCount: 0, unpublishedCount: 0, library: null };
  }

  // Listing a folder must not provision or recreate workflows. Default creation
  // belongs to the explicit onboarding setup/assignment paths.

  const baseQuery = supabase
    .from("onboarding_flows")
    .select(
      "id, tenant_id, library_id, template_id, name, status, created_as_blank, created_at, updated_at, sort_order"
    )
    .eq("tenant_id", tenantId)
    .eq("library_id", library.id)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });

  const { data: allRows, error: allError } = await baseQuery;
  if (allError) throw allError;

  const rows = (allRows ?? []) as (OnboardingFlowRow & { sort_order: number })[];
  let publishedCount = 0;
  let unpublishedCount = 0;
  for (const row of rows) {
    if (row.status === "published") publishedCount += 1;
    else unpublishedCount += 1;
  }

  let filtered = rows;
  if (opts?.status === "published") {
    filtered = rows.filter((r) => r.status === "published");
  } else if (opts?.status === "unpublished") {
    filtered = rows.filter((r) => r.status === "unpublished" || r.status === "draft");
  }

  return {
    flows: filtered.map(toListItem),
    publishedCount,
    unpublishedCount,
    library: { id: library.id, name: library.name, slug: library.slug },
  };
}

export async function getOnboardingFlowById(
  supabase: OnboardingDbClient,
  tenantId: string,
  flowId: string,
  options?: { includePendingDraft?: boolean; publishedOnly?: boolean }
): Promise<OnboardingFlowDetail | null> {
  const { data, error } = await supabase
    .from("onboarding_flows")
    .select(FLOW_DETAIL_SELECT)
    .eq("id", flowId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const row = data as OnboardingFlowRowWithProfession;
  if (options?.publishedOnly) {
    if (row.status !== "published" || !isSerializableWorkflowState(row.published_builder_draft)) return null;
    return { ...toDetail(row), builderDraft: row.published_builder_draft };
  }
  const pendingDraft = pendingFlowDraft(row.builder_draft);
  const builderDraft = options?.includePendingDraft && pendingDraft
    ? pendingDraft
    : await loadFlowBuilderDraft(supabase, flowId, row.builder_draft);
  return { ...toDetail(row), builderDraft };
}

/** Top-level nodes/edges remain published; only the editor reads pending edits. */
function pendingFlowDraft(raw: unknown): SerializableWorkflowState | null {
  const pending = raw && typeof raw === "object" ? (raw as Record<string, unknown>).pending_builder_draft : null;
  return isSerializableWorkflowState(pending) ? pending : null;
}

/** BUG-466: published readers must never hydrate pending_builder_draft as canvas state. */
export function publishedBuilderDraft(raw: unknown): SerializableWorkflowState {
  if (!raw || typeof raw !== "object") return { nodes: [], edges: [] };
  const record = raw as Record<string, unknown>;
  const nodes = Array.isArray(record.nodes) ? record.nodes : [];
  const edges = Array.isArray(record.edges) ? record.edges : [];
  return { nodes, edges } as SerializableWorkflowState;
}

/** Copy only configuration. Candidate instances, progress and mappings remain on the source. */
export async function duplicateOnboardingFlow(supabase: OnboardingDbClient, tenantId: string, flowId: string, createdBy: string): Promise<OnboardingFlowDetail> {
  const source = await getOnboardingFlowById(supabase, tenantId, flowId);
  if (!source) throw new Error("Flow not found");
  const { data: names, error: namesError } = await supabase.from("onboarding_flows").select("name").eq("tenant_id", tenantId);
  if (namesError) throw namesError;
  const used = new Set((names ?? []).map((row: { name: string }) => normalizeFlowNameKey(row.name)));
  let name = "";
  for (let n = 1; n <= 1000; n += 1) {
    const suffix = n === 1 ? " (copy)" : ` (copy ${n})`;
    const candidate = `${source.name.slice(0, 120 - suffix.length).trimEnd()}${suffix}`;
    if (!used.has(normalizeFlowNameKey(candidate))) { name = candidate; break; }
  }
  if (!name) throw new Error("Choose a different workflow name before duplicating.");
  const { data, error } = await supabase.from("onboarding_flows").insert({
    tenant_id: tenantId, library_id: source.libraryId, template_id: source.templateId,
    name, status: "unpublished", created_as_blank: source.createdAsBlank, builder_draft: source.builderDraft,
    profession_id: source.professionId, employment_type: source.employmentType,
    created_by: createdBy, updated_by: createdBy,
  }).select(FLOW_DETAIL_SELECT).single();
  if (error) throw error;
  const detail = toDetail(data as OnboardingFlowRowWithProfession);
  if (source.builderDraft.nodes.length) await replaceFlowStepsFromDraft(supabase, detail.id, source.builderDraft);
  return { ...detail, builderDraft: source.builderDraft };
}

export async function createOnboardingFlow(
  supabase: OnboardingDbClient,
  tenantId: string,
  input: {
    name: string;
    libraryId?: string | null;
    templateId?: string | null;
    createAsBlank?: boolean;
    status?: OnboardingFlowStatus;
    createdBy: string;
    employmentType?: string | null;
    professionId?: string | null;
  }
): Promise<OnboardingFlowDetail> {
  const duplicate = await findDuplicateOnboardingFlowName(supabase, tenantId, input.name);
  if (duplicate) throw new Error(duplicate);
  requireProfessionForEmploymentFlow({
    employmentType: input.employmentType,
    professionId: input.professionId,
  });

  let libraryId = input.libraryId ?? null;
  if (!libraryId) {
    const library = await resolveOnboardingLibraryForFlows(supabase, tenantId, {
      librarySlug: "onboarding",
    });
    libraryId = library?.id ?? null;
  }

  let builderDraft: SerializableWorkflowState = { nodes: [], edges: [] };
  const templateId: string | null = input.templateId ?? null;
  const createAsBlank = input.createAsBlank === true || !templateId;

  if (!createAsBlank && templateId) {
    const template = await getWorkflowTemplateById(supabase, tenantId, templateId);
    if (!template) throw new Error("Template not found");
    builderDraft = await workflowTemplateDraft(supabase, template);
  }

  const status: OnboardingFlowStatus = input.status ?? "unpublished";

  let sortOrder = 0;
  if (libraryId) {
    const { data: maxRow } = await supabase
      .from("onboarding_flows")
      .select("sort_order")
      .eq("tenant_id", tenantId)
      .eq("library_id", libraryId)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    sortOrder = (maxRow?.sort_order ?? 0) + 1;
  }

  const { data, error } = await supabase
    .from("onboarding_flows")
    .insert({
      tenant_id: tenantId,
      library_id: libraryId,
      template_id: templateId,
      name: input.name.trim(),
      status,
      created_as_blank: createAsBlank,
      builder_draft: builderDraft,
      published_builder_draft: status === "published" ? builderDraft : null,
      sort_order: sortOrder,
      employment_type: input.employmentType?.trim() || null,
      profession_id: input.professionId?.trim() || null,
      created_by: input.createdBy,
      updated_by: input.createdBy,
    })
    .select(FLOW_DETAIL_SELECT)
    .single();

  if (error) {
    const message = [error.message, error.details, error.hint].filter(Boolean).join(" — ");
    throw new Error(message || "Failed to create onboarding flow");
  }

  const detail = toDetail(data as OnboardingFlowRowWithProfession);
  if (builderDraft.nodes.length) {
    await replaceFlowStepsFromDraft(supabase, detail.id, builderDraft);
  }
  return { ...detail, builderDraft };
}

export class OnboardingFlowConflictError extends Error {
  constructor() { super("This workflow changed in another tab. Reload before saving to keep the latest changes."); }
}

export async function updateOnboardingFlow(
  supabase: OnboardingDbClient,
  tenantId: string,
  flowId: string,
  input: {
    name?: string;
    status?: OnboardingFlowStatus;
    libraryId?: string | null;
    employmentType?: "W2" | "1099" | "RNR" | null;
    builderDraft?: SerializableWorkflowState;
    publish?: boolean;
    updatedBy: string;
    expectedUpdatedAt?: string;
  }
): Promise<OnboardingFlowDetail> {
  const existing = await getOnboardingFlowById(supabase, tenantId, flowId);
  if (!existing) throw new Error("Flow not found");
  if (input.expectedUpdatedAt && input.expectedUpdatedAt !== existing.updatedAt) throw new OnboardingFlowConflictError();

  if (input.name !== undefined) {
    const duplicate = await findDuplicateOnboardingFlowName(supabase, tenantId, input.name, {
      excludeFlowId: flowId,
    });
    if (duplicate) throw new Error(duplicate);
  }

  const patch: Record<string, unknown> = {
    updated_by: input.updatedBy,
    updated_at: new Date().toISOString(),
  };

  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.status !== undefined) patch.status = input.status;
  if (input.libraryId !== undefined) patch.library_id = input.libraryId;
  // BUG-377: allow Staffing workflows to set RnR / W2 / 1099 employment type.
  if (input.employmentType !== undefined) {
    patch.employment_type = input.employmentType;
  }
  const publishing = input.publish === true || input.status === "published";
  const nextDraft = input.builderDraft ?? (publishing
    ? (await getOnboardingFlowById(supabase, tenantId, flowId, { includePendingDraft: true }))?.builderDraft
    : undefined);
  if (publishing) patch.published_builder_draft = nextDraft ?? existing.builderDraft;
  const savePendingOnly = existing.status === "published" && !publishing;
  if (nextDraft !== undefined) {
    if (savePendingOnly) {
      // Nest under the published JSON canvas (strip any prior pending envelope).
      const { data: rawDraftRow } = await supabase
        .from("onboarding_flows")
        .select("builder_draft")
        .eq("id", flowId)
        .eq("tenant_id", tenantId)
        .maybeSingle();
      const fromRaw = publishedBuilderDraft(rawDraftRow?.builder_draft);
      const published =
        fromRaw.nodes.length > 0
          ? fromRaw
          : { nodes: existing.builderDraft.nodes, edges: existing.builderDraft.edges };
      patch.builder_draft = { ...published, pending_builder_draft: nextDraft };
    } else {
      patch.builder_draft = nextDraft;
    }
  }

  const { data, error } = await supabase
    .from("onboarding_flows")
    .update(patch)
    .eq("id", flowId)
    .eq("tenant_id", tenantId)
    .eq("updated_at", existing.updatedAt)
    .select(FLOW_DETAIL_SELECT)
    .single();

  if (error) {
    if (error.code === "PGRST116") throw new OnboardingFlowConflictError();
    throw new Error(
      [error.message, error.details, error.hint].filter(Boolean).join(" — ") ||
        "Failed to update onboarding flow"
    );
  }

  const detail = toDetail(data as OnboardingFlowRowWithProfession);
  if (nextDraft) {
    if (!savePendingOnly) await replaceFlowStepsFromDraft(supabase, flowId, nextDraft);
    detail.builderDraft = nextDraft;
  } else {
    detail.builderDraft = pendingFlowDraft((data as OnboardingFlowRow).builder_draft) ?? await loadFlowBuilderDraft(
      supabase,
      flowId,
      detail.builderDraft
    );
  }
  return detail;
}

export class OnboardingFlowDeleteError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "OnboardingFlowDeleteError";
    this.status = status;
  }
}

export function workflowDeleteBlockedMessage(usage: {
  jobs: number;
  applications: number;
  mappings: number;
  applicants: number;
}): string | null {
  const parts = [
    usage.jobs ? `${usage.jobs} job${usage.jobs === 1 ? "" : "s"}` : "",
    usage.applications
      ? `${usage.applications} application${usage.applications === 1 ? "" : "s"}`
      : "",
    usage.mappings ? `${usage.mappings} mapping${usage.mappings === 1 ? "" : "s"}` : "",
    usage.applicants
      ? `${usage.applicants} applicant workflow${usage.applicants === 1 ? "" : "s"}`
      : "",
  ].filter(Boolean);

  if (!parts.length) return null;
  return `This workflow is still used by ${parts.join(", ")}. Reassign those before deleting it.`;
}

async function countFlowReferences(
  supabase: OnboardingDbClient,
  tenantId: string,
  flowId: string,
  table:
    | "workflow_mappings"
    | "job_requisitions"
    | "job_applications"
    | "applicant_workflow_instances"
): Promise<number> {
  const { count, error } = await supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("workflow_id", flowId);

  if (error) {
    throw new Error(error.message || "Failed to check whether this workflow is in use");
  }
  return count ?? 0;
}

export async function deleteOnboardingFlow(
  supabase: OnboardingDbClient,
  tenantId: string,
  flowId: string
): Promise<void> {
  const existing = await getOnboardingFlowById(supabase, tenantId, flowId);
  if (!existing) {
    throw new OnboardingFlowDeleteError("Workflow not found", 404);
  }

  const [jobs, applications, mappings, applicants] = await Promise.all([
    countFlowReferences(supabase, tenantId, flowId, "job_requisitions"),
    countFlowReferences(supabase, tenantId, flowId, "job_applications"),
    countFlowReferences(supabase, tenantId, flowId, "workflow_mappings"),
    countFlowReferences(supabase, tenantId, flowId, "applicant_workflow_instances"),
  ]);

  const blocked = workflowDeleteBlockedMessage({ jobs, applications, mappings, applicants });
  if (blocked) {
    throw new OnboardingFlowDeleteError(blocked, 409);
  }

  const { error } = await supabase
    .from("onboarding_flows")
    .delete()
    .eq("id", flowId)
    .eq("tenant_id", tenantId);

  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "23503") {
      throw new OnboardingFlowDeleteError(
        "This workflow is still used by a job, application, or mapping. Reassign those before deleting it.",
        409
      );
    }
    throw new Error(error.message || "Failed to delete workflow");
  }
}

export async function saveOnboardingFlowAsTemplate(
  supabase: OnboardingDbClient,
  tenantId: string,
  flowId: string,
  input: { templateName: string; createdBy: string }
): Promise<{ templateId: string }> {
  const flow = await getOnboardingFlowById(supabase, tenantId, flowId);
  if (!flow) throw new Error("Flow not found");

  const { createWorkflowTemplate } = await import("@/lib/onboarding/workflow-templates");
  const template = await createWorkflowTemplate(supabase, tenantId, {
    name: input.templateName,
    folder: "saved-templates",
    builderDraft: flow.builderDraft,
    flowName: flow.name,
    createdBy: input.createdBy,
  });

  return { templateId: template.id };
}
