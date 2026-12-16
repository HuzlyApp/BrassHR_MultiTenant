/**
 * NEW-SMB-2 one-time backfill: copy the company details an SMB owner entered at signup
 * (industry, company size, address, city, state, phone, email, ZIP) into Company Profile
 * for SMB workspaces provisioned before the Dec 15 2026 fix.
 *
 * Only empty tenant columns are filled, and only with values the Company Profile form accepts
 * (lib/signup/smb-company-profile-backfill.ts). Existing values are never overwritten.
 * Staffing tenants are never touched. Safe to run more than once.
 *
 * Dry run by default; pass --apply to write. Optionally limit to one tenant:
 *
 *   npx tsx scripts/backfill-smb-company-profile.ts
 *   npx tsx scripts/backfill-smb-company-profile.ts --tenant=<tenant uuid or slug>
 *   npx tsx scripts/backfill-smb-company-profile.ts --tenant=<tenant uuid or slug> --apply
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildSmbCompanyProfileBackfill,
  type TenantCompanyProfileRow,
} from "../lib/signup/smb-company-profile-backfill";
import { resolveBusinessInfoValidationContext } from "../lib/tenant/resolve-business-info-context";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

function loadEnvFile(name: string) {
  const envPath = resolve(root, name);
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

const TENANT_COLUMNS =
  "id, slug, name, industry, company_size, city, state, address_line_1, phone, email, postal_code";

type TenantRow = TenantCompanyProfileRow & { id: string; slug: string | null; name: string | null };

async function smbTenantIds(svc: SupabaseClient): Promise<string[]> {
  const { data, error } = await svc.from("tenant_categories").select("tenant_id, category");
  if (error) throw error;
  return (data ?? [])
    .filter((row) => String(row.category ?? "").trim().toLowerCase() === "smb")
    .map((row) => String(row.tenant_id));
}

/** Earliest admin who completed signup for this tenant (the workspace owner). */
async function loadOwner(svc: SupabaseClient, tenantId: string) {
  const { data, error } = await svc
    .from("users")
    .select("id, email, phone, address_line1, city, state, zip_code, signup_completed_at")
    .eq("tenant_id", tenantId)
    .eq("role", "admin")
    .not("signup_completed_at", "is", null)
    .order("signup_completed_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: authUser } = await svc.auth.admin.getUserById(String(data.id));
  return { ...data, metadata: (authUser?.user?.user_metadata ?? {}) as Record<string, unknown> };
}

async function main() {
  loadEnvFile(".env.local");
  loadEnvFile(".env");
  const apply = process.argv.includes("--apply");
  const tenantArg = process.argv.find((arg) => arg.startsWith("--tenant="))?.slice("--tenant=".length).trim();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  const svc = createClient(url, key, { auth: { persistSession: false } });

  const smbIds = new Set(await smbTenantIds(svc));
  const { data: tenants, error } = await svc.from("tenants").select(TENANT_COLUMNS).in("id", [...smbIds]);
  if (error) throw error;
  const targets = ((tenants ?? []) as TenantRow[]).filter(
    (tenant) => !tenantArg || tenant.id === tenantArg || tenant.slug === tenantArg
  );
  if (tenantArg && targets.length === 0) {
    throw new Error(`No SMB tenant matches --tenant=${tenantArg} (Staffing tenants are never backfilled).`);
  }

  console.log(`${apply ? "APPLY" : "DRY RUN"}: ${targets.length} SMB tenant(s)`);
  let changed = 0;
  for (const tenant of targets) {
    const owner = await loadOwner(svc, tenant.id);
    if (!owner) {
      console.log(`- ${tenant.slug ?? tenant.id}: no signup owner found, skipped`);
      continue;
    }
    const stateName = tenant.state?.trim() || owner.state?.trim() || String(owner.metadata.state ?? "").trim();
    const context = await resolveBusinessInfoValidationContext(svc, stateName);
    const patch = buildSmbCompanyProfileBackfill(tenant, owner, context);
    const fields = Object.keys(patch);
    if (fields.length === 0) {
      console.log(`- ${tenant.slug ?? tenant.id}: nothing to fill`);
      continue;
    }
    changed += 1;
    console.log(`- ${tenant.slug ?? tenant.id}: fill ${fields.join(", ")}`);
    if (!apply) continue;
    const { error: updateError } = await svc
      .from("tenants")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", tenant.id);
    if (updateError) throw updateError;
  }
  console.log(`${apply ? "Updated" : "Would update"} ${changed} tenant(s).${apply ? "" : " Re-run with --apply to write."}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
