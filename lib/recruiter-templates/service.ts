import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createAndSendFirmaSigningRequest,
  createFirmaTemplate,
  deleteFirmaTemplate,
  duplicateFirmaTemplateToSigningRequest,
  generateFirmaTemplateJwt,
  getFirmaEmbedScriptUrl,
  getFirmaEditorAppUrl,
  getFirmaTemplate,
  isFirmaConfigured,
  listFirmaTemplateFields,
  listFirmaTemplateUsers,
  replaceFirmaTemplateDocument,
  updateFirmaTemplate,
} from "@/lib/firma/client";
import { isFirmaDocumentUrlStale } from "@/lib/firma/document-access";
import { ensureBrassHrFirmaWorkspaceSigningCustomFields } from "@/lib/firma/ensure-workspace-signing-custom-fields";
import { FirmaError } from "@/lib/firma/errors";
import {
  isStoredFirmaWorkspaceMismatch,
  resolveTenantFirmaWorkspaceId,
  FirmaWorkspaceConfigError,
} from "@/lib/firma/resolve-tenant-workspace";
import {
  loadTenantBrandingRow,
  syncTenantBrandingToFirmaWorkspace,
  logFirmaWorkspaceBrandingSyncFailure,
} from "@/lib/firma/sync-workspace-branding";
import {
  buildBrassHrFirmaEmbedColorPalette,
  firmaAppearanceSettingsToEmbedPalette,
  tenantBrandingToFirmaEmbedColorPalette,
} from "@/lib/firma/embed-color-palette";
import { brandingFromTenantRow } from "@/lib/tenant/tenant-branding";
import {
  RECRUITER_TEMPLATE_DOCUMENT_BUCKET,
  buildRecruiterTemplateBuilderPath,
} from "@/lib/recruiter-templates/constants";
import { RecruiterTemplateError } from "@/lib/recruiter-templates/errors";
import type {
  ListRecruiterTemplatesFilters,
  RecruiterTemplateDetail,
  RecruiterTemplateFieldRow,
  RecruiterTemplateBuilderSession,
  RecruiterTemplateListItem,
  RecruiterTemplatePreview,
  RecruiterTemplateRoleRow,
  RecruiterTemplateRow,
  SaveRecruiterTemplateInput,
  RecruiterTemplateSyncInput,
} from "@/lib/recruiter-templates/types";
import { canPublish, validatePublishReady } from "@/lib/recruiter-templates/validation";

function assertTemplateFirmaWorkspace(
  template: RecruiterTemplateDetail,
  workspaceId: string
): void {
  if (isStoredFirmaWorkspaceMismatch(template.firma_workspace_id, workspaceId)) {
    throw new RecruiterTemplateError(
      "FIRMA_WORKSPACE_MISMATCH",
      "This template belongs to a different e-signature workspace. Re-publish the template in Template Builder to use your organization's current workspace.",
      409
    );
  }
}

async function resolveFirmaWorkspace(
  supabase: SupabaseClient,
  tenantId: string
): Promise<string> {
  try {
    return await resolveTenantFirmaWorkspaceId(supabase, tenantId);
  } catch (err) {
    if (err instanceof FirmaWorkspaceConfigError) {
      throw new RecruiterTemplateError("NOT_CONFIGURED", err.message, err.status);
    }
    throw err;
  }
}

function mapTemplateRow(row: Record<string, unknown>): RecruiterTemplateRow {
  return row as unknown as RecruiterTemplateRow;
}

function mapRoleRow(row: Record<string, unknown>): RecruiterTemplateRoleRow {
  return row as unknown as RecruiterTemplateRoleRow;
}

function mapFieldRow(row: Record<string, unknown>): RecruiterTemplateFieldRow {
  return row as unknown as RecruiterTemplateFieldRow;
}

async function loadRoles(
  supabase: SupabaseClient,
  templateId: string
): Promise<RecruiterTemplateRoleRow[]> {
  const { data, error } = await supabase
    .from("recruiter_template_roles")
    .select("*")
    .eq("template_id", templateId)
    .order("signing_order", { ascending: true });

  if (error) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to load template roles", 500, {
      detail: error.message,
    });
  }
  return (data ?? []).map((r) => mapRoleRow(r as Record<string, unknown>));
}

async function loadFields(
  supabase: SupabaseClient,
  templateId: string
): Promise<RecruiterTemplateFieldRow[]> {
  const { data, error } = await supabase
    .from("recruiter_template_fields")
    .select("*")
    .eq("template_id", templateId)
    .order("sort_order", { ascending: true });

  if (error) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to load template fields", 500, {
      detail: error.message,
    });
  }
  return (data ?? []).map((r) => mapFieldRow(r as Record<string, unknown>));
}

export async function getRecruiterTemplateDetail(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string
): Promise<RecruiterTemplateDetail> {
  const { data, error } = await supabase
    .from("recruiter_templates")
    .select("*")
    .eq("id", templateId)
    .maybeSingle();

  if (error) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to load template", 500, {
      detail: error.message,
    });
  }
  if (!data) {
    throw new RecruiterTemplateError("NOT_FOUND", "Template not found", 404);
  }

  const row = mapTemplateRow(data as Record<string, unknown>);
  if (row.tenant_id !== tenantId) {
    throw new RecruiterTemplateError(
      "TENANT_MISMATCH",
      "This template belongs to another company. Switch tenants using the header switcher, then open the template again.",
      404
    );
  }

  const [roles, fields] = await Promise.all([
    loadRoles(supabase, templateId),
    loadFields(supabase, templateId),
  ]);

  return { ...row, roles, fields };
}

export async function listRecruiterTemplates(
  supabase: SupabaseClient,
  tenantId: string,
  filters: ListRecruiterTemplatesFilters = {}
): Promise<RecruiterTemplateListItem[]> {
  let query = supabase
    .from("recruiter_templates")
    .select(
      "id, name, description, category, status, firma_template_id, document_file_name, created_at, updated_at, published_at"
    )
    .eq("tenant_id", tenantId)
    .order("updated_at", { ascending: false });

  if (filters.status) query = query.eq("status", filters.status);
  if (filters.category) query = query.eq("category", filters.category);
  if (filters.search) {
    const term = `%${filters.search}%`;
    query = query.or(`name.ilike.${term},description.ilike.${term}`);
  }

  const { data, error } = await query;
  if (error) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to list templates", 500, {
      detail: error.message,
    });
  }

  return (data ?? []) as RecruiterTemplateListItem[];
}

async function replaceRolesAndFields(
  supabase: SupabaseClient,
  templateId: string,
  input: SaveRecruiterTemplateInput
): Promise<void> {
  const { error: deleteRolesError } = await supabase
    .from("recruiter_template_roles")
    .delete()
    .eq("template_id", templateId);
  if (deleteRolesError) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to update roles", 500, {
      detail: deleteRolesError.message,
    });
  }

  const { error: deleteFieldsError } = await supabase
    .from("recruiter_template_fields")
    .delete()
    .eq("template_id", templateId);
  if (deleteFieldsError) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to update fields", 500, {
      detail: deleteFieldsError.message,
    });
  }

  if (input.roles.length > 0) {
    const { error: rolesError } = await supabase.from("recruiter_template_roles").insert(
      input.roles.map((role) => ({
        template_id: templateId,
        role_key: role.role_key,
        label: role.label,
        designation: role.designation ?? "Signer",
        signing_order: role.signing_order,
      }))
    );
    if (rolesError) {
      throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to save roles", 500, {
        detail: rolesError.message,
      });
    }
  }

  if (input.fields.length > 0) {
    const { error: fieldsError } = await supabase.from("recruiter_template_fields").insert(
      input.fields.map((field, index) => ({
        template_id: templateId,
        variable_name: field.variable_name,
        label: field.label,
        field_type: field.field_type ?? "text",
        app_data_source: field.app_data_source,
        assigned_role_key: field.assigned_role_key ?? null,
        required: field.required ?? false,
        sort_order: field.sort_order ?? index,
      }))
    );
    if (fieldsError) {
      throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to save fields", 500, {
        detail: fieldsError.message,
      });
    }
  }
}

export async function createRecruiterTemplate(
  supabase: SupabaseClient,
  tenantId: string,
  input: SaveRecruiterTemplateInput,
  userId: string
): Promise<RecruiterTemplateDetail> {
  const { data, error } = await supabase
    .from("recruiter_templates")
    .insert({
      tenant_id: tenantId,
      name: input.name,
      description: input.description ?? null,
      category: input.category,
      status: "draft",
      expiration_hours: input.expiration_hours ?? 168,
      document_file_name: input.document_file_name ?? null,
      document_storage_path: input.document_storage_path ?? null,
      created_by: userId,
      updated_by: userId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to create template", 500, {
      detail: error?.message,
    });
  }

  const templateId = (data as RecruiterTemplateRow).id;
  await replaceRolesAndFields(supabase, templateId, input);
  return getRecruiterTemplateDetail(supabase, tenantId, templateId);
}

export async function updateRecruiterTemplate(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  input: SaveRecruiterTemplateInput,
  userId: string
): Promise<RecruiterTemplateDetail> {
  const existing = await getRecruiterTemplateDetail(supabase, tenantId, templateId);
  if (existing.status === "archived") {
    throw new RecruiterTemplateError("VALIDATION_ERROR", "Archived templates cannot be edited", 400);
  }

  const { error } = await supabase
    .from("recruiter_templates")
    .update({
      name: input.name,
      description: input.description ?? null,
      category: input.category,
      expiration_hours: input.expiration_hours ?? existing.expiration_hours,
      document_file_name: input.document_file_name ?? existing.document_file_name,
      document_storage_path: input.document_storage_path ?? existing.document_storage_path,
      updated_by: userId,
    })
    .eq("id", templateId)
    .eq("tenant_id", tenantId);

  if (error) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to update template", 500, {
      detail: error.message,
    });
  }

  await replaceRolesAndFields(supabase, templateId, input);
  return getRecruiterTemplateDetail(supabase, tenantId, templateId);
}

async function readDocumentBase64(
  supabase: SupabaseClient,
  storagePath: string
): Promise<string> {
  const { data, error } = await supabase.storage
    .from(RECRUITER_TEMPLATE_DOCUMENT_BUCKET)
    .download(storagePath);

  if (error || !data) {
    throw new RecruiterTemplateError(
      "VALIDATION_ERROR",
      "Could not read uploaded document for publishing",
      400,
      { detail: error?.message }
    );
  }

  const buffer = Buffer.from(await data.arrayBuffer());
  return buffer.toString("base64");
}

function getFirmaSyncedDocumentStoragePath(template: RecruiterTemplateDetail): string | null {
  const value = template.firma_settings?.synced_document_storage_path;
  return typeof value === "string" ? value : null;
}

function buildFirmaSettingsWithSyncedDocument(
  template: RecruiterTemplateDetail,
  documentUrlExpiresAt?: string | null
): Record<string, unknown> {
  return {
    ...template.firma_settings,
    synced_document_storage_path: template.document_storage_path,
    ...(documentUrlExpiresAt !== undefined
      ? { synced_document_url_expires_at: documentUrlExpiresAt }
      : {}),
  };
}

async function ensureFirmaTemplateDocumentUrlFresh(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  userId: string,
  template: RecruiterTemplateDetail,
  firmaTemplateId: string,
  workspaceId: string,
  options: { forceRefresh?: boolean } = {}
): Promise<RecruiterTemplateDetail> {
  if (!template.document_storage_path) {
    return template;
  }

  const firmaTemplate = await getFirmaTemplate(firmaTemplateId, workspaceId);
  if (!options.forceRefresh && !isFirmaDocumentUrlStale(firmaTemplate)) {
    return template;
  }

  const document = await readDocumentBase64(supabase, template.document_storage_path);
  const updated = await replaceFirmaTemplateDocument(firmaTemplateId, document, workspaceId);

  const { error } = await supabase
    .from("recruiter_templates")
    .update({
      firma_settings: buildFirmaSettingsWithSyncedDocument(
        template,
        updated.document_url_expires_at ?? null
      ),
      firma_workspace_id: workspaceId,
      updated_by: userId,
    })
    .eq("id", templateId)
    .eq("tenant_id", tenantId);

  if (error) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to save Firma document state", 500, {
      detail: error.message,
    });
  }

  return getRecruiterTemplateDetail(supabase, tenantId, templateId);
}

function isMissingFirmaTemplateError(err: unknown): boolean {
  if (!(err instanceof FirmaError)) return false;
  if (err.code === "NOT_FOUND") return true;
  const message = err.message.trim().toLowerCase();
  return (
    message.includes("template not found") ||
    message.includes("does not belong to this workspace")
  );
}

async function ensureFirmaTemplateForBuilder(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  userId: string,
  options: { forceRecreate?: boolean; refreshDocument?: boolean } = {}
): Promise<RecruiterTemplateDetail> {
  const template = await getRecruiterTemplateDetail(supabase, tenantId, templateId);
  const workspaceId = await resolveFirmaWorkspace(supabase, tenantId);
  const workspaceMismatch =
    Boolean(template.firma_template_id) &&
    isStoredFirmaWorkspaceMismatch(template.firma_workspace_id, workspaceId);

  if (template.status === "archived") {
    throw new RecruiterTemplateError("VALIDATION_ERROR", "Archived templates cannot be edited", 400);
  }

  if (!isFirmaConfigured()) {
    throw new RecruiterTemplateError("NOT_CONFIGURED", "Firma API is not configured", 503);
  }

  async function createAndPersistFirmaTemplate() {
    if (!template.document_storage_path) {
      throw new RecruiterTemplateError(
        "PUBLISH_BLOCKED",
        "Upload a PDF or DOCX before opening the signature template builder",
        400
      );
    }

    const document = await readDocumentBase64(supabase, template.document_storage_path);
    const created = await createFirmaTemplate(
      {
        name: template.name,
        description: template.description ?? undefined,
        document,
        expiration_hours: template.expiration_hours,
        settings: {
          allow_editing_before_sending: true,
          attach_pdf_on_finish: true,
          allow_download: true,
        },
      },
      workspaceId
    );

    if (!created.id) {
      throw new RecruiterTemplateError(
        "FIRMA_ERROR",
        "Firma did not return a template id after document upload",
        502
      );
    }

    const { error } = await supabase
      .from("recruiter_templates")
      .update({
        firma_template_id: created.id,
        firma_workspace_id: workspaceId,
        firma_settings: buildFirmaSettingsWithSyncedDocument(
          template,
          created.document_url_expires_at ?? null
        ),
        updated_by: userId,
      })
      .eq("id", templateId)
      .eq("tenant_id", tenantId);

    if (error) {
      throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to save signature template", 500, {
        detail: error.message,
      });
    }

    return getRecruiterTemplateDetail(supabase, tenantId, templateId);
  }

  async function recreateFirmaTemplate(existingFirmaTemplateId: string): Promise<RecruiterTemplateDetail> {
    if (!workspaceMismatch) {
      try {
        await deleteFirmaTemplate(existingFirmaTemplateId, workspaceId);
      } catch (err) {
        if (!(err instanceof FirmaError && err.code === "NOT_FOUND")) {
          throw err;
        }
      }
    }
    return createAndPersistFirmaTemplate();
  }

  try {
    if (template.firma_template_id) {
      if (options.forceRecreate || workspaceMismatch) {
        return recreateFirmaTemplate(template.firma_template_id);
      }

      try {
        if (options.refreshDocument) {
          try {
            return await ensureFirmaTemplateDocumentUrlFresh(
              supabase,
              tenantId,
              templateId,
              userId,
              template,
              template.firma_template_id,
              workspaceId,
              { forceRefresh: true }
            );
          } catch (err) {
            if (
              err instanceof FirmaError &&
              (err.code === "VALIDATION_ERROR" || isMissingFirmaTemplateError(err))
            ) {
              return recreateFirmaTemplate(template.firma_template_id);
            }
            throw err;
          }
        }

        if (
          template.document_storage_path &&
          getFirmaSyncedDocumentStoragePath(template) !== template.document_storage_path
        ) {
          const document = await readDocumentBase64(supabase, template.document_storage_path);
          try {
            const updated = await replaceFirmaTemplateDocument(
              template.firma_template_id,
              document,
              workspaceId
            );
            await supabase
              .from("recruiter_templates")
              .update({
                firma_settings: buildFirmaSettingsWithSyncedDocument(
                  template,
                  updated.document_url_expires_at ?? null
                ),
                firma_workspace_id: workspaceId,
                updated_by: userId,
              })
              .eq("id", templateId)
              .eq("tenant_id", tenantId);
            return getRecruiterTemplateDetail(supabase, tenantId, templateId);
          } catch (err) {
            if (
              err instanceof FirmaError &&
              (err.code === "VALIDATION_ERROR" || isMissingFirmaTemplateError(err))
            ) {
              return recreateFirmaTemplate(template.firma_template_id);
            }
            throw err;
          }
        }

        return ensureFirmaTemplateDocumentUrlFresh(
          supabase,
          tenantId,
          templateId,
          userId,
          template,
          template.firma_template_id,
          workspaceId
        );
      } catch (err) {
        if (isMissingFirmaTemplateError(err)) {
          console.warn("[firma-template-builder] provider template missing; recreating", {
            tenantId,
            templateId,
            firmaTemplateId: template.firma_template_id,
            workspaceId,
            message: err instanceof Error ? err.message : String(err),
          });
          return createAndPersistFirmaTemplate();
        }
        throw err;
      }
    }

    return createAndPersistFirmaTemplate();
  } catch (err) {
    if (err instanceof RecruiterTemplateError) throw err;
    if (err instanceof FirmaError) {
      // Last-chance heal: some Firma endpoints surface missing templates as generic API errors.
      if (
        template.firma_template_id &&
        !options.forceRecreate &&
        isMissingFirmaTemplateError(err)
      ) {
        console.warn("[firma-template-builder] recreating after outer missing-template error", {
          tenantId,
          templateId,
          firmaTemplateId: template.firma_template_id,
          message: err.message,
        });
        try {
          return await createAndPersistFirmaTemplate();
        } catch (recreateErr) {
          if (recreateErr instanceof RecruiterTemplateError) throw recreateErr;
          if (recreateErr instanceof FirmaError) {
            throw new RecruiterTemplateError(
              "FIRMA_ERROR",
              recreateErr.message,
              recreateErr.status,
              recreateErr.details
            );
          }
          throw recreateErr;
        }
      }
      throw new RecruiterTemplateError("FIRMA_ERROR", err.message, err.status, err.details);
    }
    throw err;
  }
}

export async function createRecruiterTemplateBuilderSession(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  userId: string,
  options: { forceRecreate?: boolean; refreshDocument?: boolean } = {}
): Promise<RecruiterTemplateBuilderSession> {
  async function openSession(
    template: RecruiterTemplateDetail,
    firmaTemplateId: string,
    workspaceId: string
  ): Promise<RecruiterTemplateBuilderSession> {
    const editorAppUrl = getFirmaEditorAppUrl();

    // Always resolve palette from tenant DB first (same as signing). Workspace PUT is
    // best-effort — if it fails (e.g. missing workspace api_key), keep tenant colors
    // instead of falling back to BrassHR gold defaults.
    let embedColorPalette = buildBrassHrFirmaEmbedColorPalette();
    try {
      const brandingRow = await loadTenantBrandingRow(supabase, tenantId);
      if (brandingRow) {
        embedColorPalette = tenantBrandingToFirmaEmbedColorPalette(
          brandingFromTenantRow(brandingRow)
        );
      }
    } catch (paletteErr) {
      logFirmaWorkspaceBrandingSyncFailure(
        "template builder session tenant palette load failed",
        { tenantId, workspaceId, templateId },
        paletteErr
      );
    }

    try {
      const brandingSync = await syncTenantBrandingToFirmaWorkspace(
        supabase,
        tenantId,
        workspaceId
      );
      if (brandingSync.synced) {
        embedColorPalette = firmaAppearanceSettingsToEmbedPalette(brandingSync.colors);
        console.info("[firma-template-builder] workspace branding synced", {
          tenantId,
          workspaceId,
          color_primary: brandingSync.colors.color_primary,
          color_accent: brandingSync.colors.color_accent,
        });
      }
    } catch (brandingErr) {
      logFirmaWorkspaceBrandingSyncFailure(
        "template builder session branding sync failed",
        {
          tenantId,
          workspaceId,
          templateId,
          embed_primary: embedColorPalette.primary,
        },
        brandingErr
      );
    }

    // Best-effort: seed Field Types palette options (First Name, address, pay, etc.)
    // before minting the editor JWT so they appear when the embed loads.
    try {
      const customFields = await ensureBrassHrFirmaWorkspaceSigningCustomFields(workspaceId);
      if (customFields.created > 0 || customFields.skippedConflict > 0) {
        console.info("[firma-template-builder] workspace signing custom fields ensured", {
          tenantId,
          workspaceId,
          templateId,
          existing: customFields.existing,
          created: customFields.created,
          skippedConflict: customFields.skippedConflict,
        });
      }
    } catch (customFieldsErr) {
      console.error("[firma-template-builder] workspace signing custom fields ensure failed", {
        tenantId,
        workspaceId,
        templateId,
        error:
          customFieldsErr instanceof Error ? customFieldsErr.message : customFieldsErr,
      });
    }

    await updateFirmaTemplate(
      firmaTemplateId,
      {
        name: template.name,
        description: template.description ?? undefined,
        expiration_hours: template.expiration_hours,
      },
      workspaceId
    );
    const jwt = await generateFirmaTemplateJwt(firmaTemplateId, workspaceId);
    // Firma has no hosted /template-editor?token= page (404 on app.firma.dev).
    // Open our in-app embed route instead; JWT is used by FirmaTemplateEditor JS.
    const editorUrl = buildRecruiterTemplateBuilderPath(templateId);

    await supabase
      .from("recruiter_templates")
      .update({
        firma_builder_session_id: jwt.jwt_record_id ?? null,
        updated_by: userId,
      })
      .eq("id", templateId)
      .eq("tenant_id", tenantId);

    return {
      template,
      firma_template_id: firmaTemplateId,
      builder_session_id: jwt.jwt_record_id ?? null,
      jwt: jwt.token,
      editor_url: editorUrl,
      editor_app_url: editorAppUrl,
      embed_script_url: getFirmaEmbedScriptUrl(),
      expires_at: jwt.expires_at,
      embed_color_palette: embedColorPalette,
    };
  }

  let template = await ensureFirmaTemplateForBuilder(
    supabase,
    tenantId,
    templateId,
    userId,
    options
  );
  let firmaTemplateId = template.firma_template_id;
  if (!firmaTemplateId) {
    throw new RecruiterTemplateError("FIRMA_ERROR", "Signature template was not created", 502);
  }

  const workspaceId = await resolveFirmaWorkspace(supabase, tenantId);

  try {
    return await openSession(template, firmaTemplateId, workspaceId);
  } catch (err) {
    if (!options.forceRecreate && isMissingFirmaTemplateError(err)) {
      template = await ensureFirmaTemplateForBuilder(supabase, tenantId, templateId, userId, {
        ...options,
        forceRecreate: true,
      });
      firmaTemplateId = template.firma_template_id;
      if (!firmaTemplateId) {
        throw new RecruiterTemplateError("FIRMA_ERROR", "Signature template was not created", 502);
      }
      return await openSession(template, firmaTemplateId, workspaceId);
    }

    if (err instanceof FirmaError) {
      throw new RecruiterTemplateError("FIRMA_ERROR", err.message, err.status, err.details);
    }
    throw err;
  }
}

export async function syncRecruiterTemplateFromFirma(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  input: RecruiterTemplateSyncInput,
  userId: string
): Promise<RecruiterTemplateDetail> {
  const template = await getRecruiterTemplateDetail(supabase, tenantId, templateId);
  const firmaTemplateId = input.firma_template_id ?? template.firma_template_id;

  if (input.firma_template_id && template.firma_template_id !== input.firma_template_id) {
    throw new RecruiterTemplateError("TENANT_MISMATCH", "Signature template mismatch", 403);
  }

  const status = input.event === "editor.published" || input.draft === false ? "active" : template.status;
  const patch: Record<string, unknown> = {
    status,
    last_synced_at: new Date().toISOString(),
    updated_by: userId,
  };

  if (firmaTemplateId) {
    patch.firma_template_id = firmaTemplateId;
  }
  if (status === "active" && !template.published_at) {
    patch.published_at = input.updated_at ?? new Date().toISOString();
  }

  const { error } = await supabase
    .from("recruiter_templates")
    .update(patch)
    .eq("id", templateId)
    .eq("tenant_id", tenantId);

  if (error) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to sync signature template", 500, {
      detail: error.message,
    });
  }

  if (
    (input.event === "editor.saved" || input.event === "editor.published") &&
    firmaTemplateId &&
    isFirmaConfigured()
  ) {
    try {
      const workspaceId = await resolveFirmaWorkspace(supabase, tenantId);
      const firmaFields = await listFirmaTemplateFields(firmaTemplateId, workspaceId);
      await supabase.from("recruiter_template_fields").delete().eq("template_id", templateId);
      if (firmaFields.length > 0) {
        await supabase.from("recruiter_template_fields").insert(
          firmaFields.map((field, index) => ({
            template_id: templateId,
            variable_name: (field.variable_name ?? field.id ?? `field_${index + 1}`).trim(),
            label: (field.variable_name ?? field.type ?? `Field ${index + 1}`).trim(),
            field_type: field.type ?? "text",
            app_data_source: null,
            assigned_role_key: null,
            required: field.required === true,
            sort_order: index,
            firma_field_id: field.id ?? null,
          }))
        );
      }
    } catch (fieldSyncErr) {
      console.warn("[recruiter-templates] Firma field sync after save", fieldSyncErr);
    }
  }

  return getRecruiterTemplateDetail(supabase, tenantId, templateId);
}

export async function publishRecruiterTemplate(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  userId: string
): Promise<RecruiterTemplateDetail> {
  if (!isFirmaConfigured()) {
    throw new RecruiterTemplateError(
      "NOT_CONFIGURED",
      "Firma API is not configured on the server",
      503
    );
  }

  let template = await getRecruiterTemplateDetail(supabase, tenantId, templateId);
  const publishCheck = validatePublishReady({
    name: template.name,
    category: template.category,
    roles: template.roles,
    fields: template.fields,
    document_storage_path: template.document_storage_path,
    firma_template_id: template.firma_template_id,
  });

  if (!publishCheck.ok) {
    throw new RecruiterTemplateError("PUBLISH_BLOCKED", "Template is not ready to publish", 400, {
      issues: publishCheck.issues,
    });
  }

  try {
    template = await ensureFirmaTemplateForBuilder(supabase, tenantId, templateId, userId);
    const firmaTemplateId = template.firma_template_id;
    if (!firmaTemplateId) {
      throw new RecruiterTemplateError("FIRMA_ERROR", "Signature template was not created", 502);
    }

    const signingFields = await listFirmaTemplateFields(
      firmaTemplateId,
      await resolveFirmaWorkspace(supabase, tenantId)
    );
    if (!signingFields.some(field => field.required && field.assigned_to_user_id &&
      ["signature", "initial", "initials"].includes(String(field.type).toLowerCase()))) {
      throw new RecruiterTemplateError(
        "PUBLISH_BLOCKED",
        "Add a required signature or initials field assigned to a signer before publishing.",
        409
      );
    }

    const { error: updateError } = await supabase
      .from("recruiter_templates")
      .update({
        firma_template_id: firmaTemplateId,
        firma_workspace_id: await resolveFirmaWorkspace(supabase, tenantId),
        status: "active",
        published_at: new Date().toISOString(),
        last_synced_at: new Date().toISOString(),
        updated_by: userId,
      })
      .eq("id", templateId)
      .eq("tenant_id", tenantId);

    if (updateError) {
      throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to finalize publish", 500, {
        detail: updateError.message,
      });
    }
  } catch (err) {
    if (err instanceof RecruiterTemplateError) throw err;
    if (err instanceof FirmaError) {
      throw new RecruiterTemplateError("FIRMA_ERROR", err.message, err.status, err.details);
    }
    throw err;
  }

  return getRecruiterTemplateDetail(supabase, tenantId, templateId);
}

/** System actor when no template editor user is recorded (applicant signing auto-heal). */
const APPLICANT_SIGNING_ACTOR_USER_ID = "00000000-0000-0000-0000-000000000001";

/**
 * Ensures a published recruiter template's Firma copy exists in the tenant's current workspace.
 * Used when applicants sign and the stored Firma template id/workspace is stale.
 */
export async function ensureRecruiterTemplateForApplicantSigning(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  options: { forceRecreate?: boolean } = {}
): Promise<RecruiterTemplateDetail> {
  const template = await getRecruiterTemplateDetail(supabase, tenantId, templateId);
  const userId = template.updated_by ?? template.created_by ?? APPLICANT_SIGNING_ACTOR_USER_ID;
  const workspaceId = await resolveFirmaWorkspace(supabase, tenantId);
  const workspaceMismatch = isStoredFirmaWorkspaceMismatch(template.firma_workspace_id, workspaceId);

  return ensureFirmaTemplateForBuilder(supabase, tenantId, templateId, userId, {
    forceRecreate: options.forceRecreate === true || workspaceMismatch,
  });
}

export async function archiveRecruiterTemplate(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  userId: string
): Promise<RecruiterTemplateDetail> {
  await getRecruiterTemplateDetail(supabase, tenantId, templateId);

  const { error } = await supabase
    .from("recruiter_templates")
    .update({ status: "archived", updated_by: userId })
    .eq("id", templateId)
    .eq("tenant_id", tenantId);

  if (error) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to archive template", 500, {
      detail: error.message,
    });
  }

  return getRecruiterTemplateDetail(supabase, tenantId, templateId);
}

export async function duplicateRecruiterTemplate(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  userId: string,
  name?: string
): Promise<RecruiterTemplateDetail> {
  const source = await getRecruiterTemplateDetail(supabase, tenantId, templateId);

  return createRecruiterTemplate(
    supabase,
    tenantId,
    {
      name: name?.trim() || `${source.name} (Copy)`,
      description: source.description,
      category: source.category,
      expiration_hours: source.expiration_hours,
      document_file_name: source.document_file_name,
      document_storage_path: source.document_storage_path,
      roles: source.roles.map((r) => ({
        role_key: r.role_key,
        label: r.label,
        designation: r.designation,
        signing_order: r.signing_order,
      })),
      fields: source.fields.map((f) => ({
        variable_name: f.variable_name,
        label: f.label,
        field_type: f.field_type,
        app_data_source: f.app_data_source,
        assigned_role_key: f.assigned_role_key,
        required: f.required,
        sort_order: f.sort_order,
      })),
    },
    userId
  );
}

export async function deleteRecruiterTemplateHard(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string
): Promise<void> {
  const template = await getRecruiterTemplateDetail(supabase, tenantId, templateId);

  if (template.firma_template_id && isFirmaConfigured()) {
    const workspaceId = await resolveFirmaWorkspace(supabase, tenantId);
    try {
      await deleteFirmaTemplate(template.firma_template_id, workspaceId);
    } catch (err) {
      if (!(err instanceof FirmaError && err.code === "NOT_FOUND")) {
        throw new RecruiterTemplateError(
          "FIRMA_ERROR",
          err instanceof FirmaError ? err.message : "Failed to delete signature template",
          err instanceof FirmaError ? err.status : 502
        );
      }
    }
  }

  if (template.document_storage_path) {
    await supabase.storage
      .from(RECRUITER_TEMPLATE_DOCUMENT_BUCKET)
      .remove([template.document_storage_path]);
  }

  const { error } = await supabase
    .from("recruiter_templates")
    .delete()
    .eq("id", templateId)
    .eq("tenant_id", tenantId);

  if (error) {
    throw new RecruiterTemplateError("INTERNAL_ERROR", "Failed to delete template", 500, {
      detail: error.message,
    });
  }
}

export async function buildRecruiterTemplatePreview(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  options: { readOnly?: boolean } = {}
): Promise<RecruiterTemplatePreview> {
  const template = await getRecruiterTemplateDetail(supabase, tenantId, templateId);
  const preview: RecruiterTemplatePreview = {
    template,
    editor: {
      embed_script_url: getFirmaEmbedScriptUrl(),
      editor_app_url: getFirmaEditorAppUrl(),
    },
  };

  if (template.firma_template_id && isFirmaConfigured()) {
    const workspaceId = await resolveFirmaWorkspace(supabase, tenantId);
    assertTemplateFirmaWorkspace(template, workspaceId);

    try {
      await syncTenantBrandingToFirmaWorkspace(supabase, tenantId, workspaceId);
    } catch (brandingErr) {
      logFirmaWorkspaceBrandingSyncFailure(
        "template preview branding sync failed",
        { tenantId, workspaceId, templateId },
        brandingErr
      );
    }

    try {
      const [firmaTemplate, users, fields] = await Promise.all([
        getFirmaTemplate(template.firma_template_id, workspaceId),
        listFirmaTemplateUsers(template.firma_template_id, workspaceId),
        listFirmaTemplateFields(template.firma_template_id, workspaceId),
      ]);

      preview.firma = {
        document_url: firmaTemplate.document_url,
        document_url_expires_at: firmaTemplate.document_url_expires_at,
        users: users.map((u) => ({
          id: u.id,
          label: [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email || u.id,
          designation: u.designation,
          order: u.order,
        })),
        fields: fields.map((f) => ({
          id: f.id,
          variable_name: f.variable_name,
          type: f.type,
          required: f.required,
        })),
      };

      if (!options.readOnly || template.status === "active") {
        const jwt = await generateFirmaTemplateJwt(template.firma_template_id, workspaceId);
        preview.editor = {
          ...preview.editor,
          jwt: jwt.token,
          expires_at: jwt.expires_at,
          embed_script_url: getFirmaEmbedScriptUrl(),
          editor_app_url: getFirmaEditorAppUrl(),
        };
      }
    } catch (err) {
      if (err instanceof FirmaError) {
        throw new RecruiterTemplateError("FIRMA_ERROR", err.message, err.status, err.details);
      }
      throw err;
    }
  }

  return preview;
}

export async function createRecruiterTemplateSigningRequest(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  input: { name?: string; recipients: Array<Record<string, unknown>> }
): Promise<{ signing_request_id: string; firma_template_id: string }> {
  const template = await getRecruiterTemplateDetail(supabase, tenantId, templateId);

  if (template.status !== "active" || !template.firma_template_id) {
    throw new RecruiterTemplateError(
      "PUBLISH_BLOCKED",
      "Publish the template before creating signing requests",
      400
    );
  }

  if (!isFirmaConfigured()) {
    throw new RecruiterTemplateError("NOT_CONFIGURED", "Firma API is not configured", 503);
  }

  const workspaceId = await resolveFirmaWorkspace(supabase, tenantId);
  assertTemplateFirmaWorkspace(template, workspaceId);

  try {
    const signingRequest = await createAndSendFirmaSigningRequest(
      {
        template_id: template.firma_template_id,
        name: input.name ?? template.name,
        recipients: input.recipients,
      },
      workspaceId
    );

    return {
      signing_request_id: signingRequest.id,
      firma_template_id: template.firma_template_id,
    };
  } catch (err) {
    if (err instanceof FirmaError) {
      throw new RecruiterTemplateError("FIRMA_ERROR", err.message, err.status, err.details);
    }
    throw err;
  }
}

export async function createSigningRequestFromDuplicate(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  name?: string
): Promise<{ signing_request_id: string }> {
  const template = await getRecruiterTemplateDetail(supabase, tenantId, templateId);
  if (!template.firma_template_id) {
    throw new RecruiterTemplateError("PUBLISH_BLOCKED", "Template must be published first", 400);
  }

  const workspaceId = await resolveFirmaWorkspace(supabase, tenantId);
  assertTemplateFirmaWorkspace(template, workspaceId);

  try {
    const result = await duplicateFirmaTemplateToSigningRequest(
      template.firma_template_id,
      workspaceId,
      name ?? template.name
    );
    return { signing_request_id: result.id };
  } catch (err) {
    if (err instanceof FirmaError) {
      throw new RecruiterTemplateError("FIRMA_ERROR", err.message, err.status, err.details);
    }
    throw err;
  }
}

export { canPublish };
