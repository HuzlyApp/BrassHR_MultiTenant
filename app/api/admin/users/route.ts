import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { requireUserManagement } from "@/lib/auth/user-management";
import { inviteStaff, listStaffDirectory, staffDirectoryErrorResponse } from "@/lib/admin/staff-directory";
import { isFacilityPortalRole } from "@/lib/auth/app-role";
import {
  EXTERNAL_ROLE_TYPES,
  EXTERNAL_ROLE_TYPE_LABELS,
} from "@/lib/auth/external-users";
import { isSmbTenant } from "@/lib/tenant/smb-gating";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { isAllowedAppOrigin, resolveAppOrigin } from "@/lib/resolve-app-origin";
import { enforceRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export const runtime = "nodejs";

export async function GET() {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const forbidden = await requireUserManagement(auth, "view");
  if (forbidden) return forbidden;

  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  try {
    const tenantId = await resolveStaffTenantId(supabase, auth);
    if (!tenantId) return NextResponse.json({ error: "Select a tenant before managing users." }, { status: 400 });
    const [users, { roles, isSmb, externalScopeOptions }] = await Promise.all([
      listStaffDirectory(supabase, { tenantId, actorUserId: auth.userId }),
      (async () => {
        const isSmb = await isSmbTenant(supabase, tenantId).catch(() => false);
        let roles: Array<{ key: string; label: string; isAdmin: boolean; allowExternal?: boolean }> = [];
        try {
          const { data: tenantRoles, error: tenantRoleError } = await supabase
            .from("tenant_roles")
            .select("role_key, label, is_admin, allow_external")
            .eq("tenant_id", tenantId)
            .order("label", { ascending: true });
          if (tenantRoleError) throw tenantRoleError;
          roles = ((tenantRoles ?? []) as { role_key: string; label: string; is_admin?: boolean; allow_external?: boolean | null }[])
            .filter((role) => !(isSmb && role.role_key !== "client_admin" && isFacilityPortalRole(role.role_key)))
            .map((role) => ({
              key: role.role_key,
              label: role.label,
              isAdmin: role.is_admin === true,
              allowExternal: role.allow_external !== false,
            }));
        } catch (error) {
          try {
            const { data: fallbackRoles } = await supabase
              .from("tenant_roles")
              .select("role_key, label, is_admin")
              .eq("tenant_id", tenantId)
              .order("label", { ascending: true });
            roles = ((fallbackRoles ?? []) as { role_key: string; label: string; is_admin?: boolean }[])
              .filter((role) => !(isSmb && role.role_key !== "client_admin" && isFacilityPortalRole(role.role_key)))
              .map((role) => ({
                key: role.role_key,
                label: role.label,
                isAdmin: role.is_admin === true,
              }));
          } catch {
            console.error("[admin/users] tenant roles", error instanceof Error ? error.message : error);
          }
        }

        const externalScopeOptions: {
          departments: Array<{ value: string; label: string }>;
          locations: Array<{ value: string; label: string }>;
          jobs: Array<{ value: string; label: string }>;
          professions: Array<{ value: string; label: string }>;
        } = { departments: [], locations: [], jobs: [], professions: [] };

        try {
          const [deptRes, facilityRes, jobRes, profRes] = await Promise.all([
            supabase.from("departments").select("id, name").eq("tenant_id", tenantId).order("name", { ascending: true }),
            supabase.from("facilities").select("id, name, facility_name").eq("tenant_id", tenantId).is("archived_at", null),
            supabase.from("job_requisitions").select("id, title, location").eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(200),
            supabase.from("tenant_professions").select("id, name").eq("tenant_id", tenantId).eq("is_active", true).order("name", { ascending: true }),
          ]);

          externalScopeOptions.departments = ((deptRes?.data ?? []) as Array<{ id: string; name: string }>)
            .filter((d) => d.id && d.name)
            .map((d) => ({ value: d.id, label: d.name }));

          const seenLocs = new Set<string>();
          for (const f of (facilityRes?.data ?? []) as Array<{ name?: string | null; facility_name?: string | null }>) {
            const name = (f.name ?? f.facility_name ?? "").trim();
            if (name && !seenLocs.has(name.toLowerCase())) {
              seenLocs.add(name.toLowerCase());
              externalScopeOptions.locations.push({ value: name, label: name });
            }
          }
          for (const j of (jobRes?.data ?? []) as Array<{ id: string; title?: string | null; location?: string | null }>) {
            if (j.id && j.title) {
              externalScopeOptions.jobs.push({
                value: j.id,
                label: j.location ? `${j.title} (${j.location})` : j.title,
              });
            }
            const loc = (j.location ?? "").trim();
            if (loc && !seenLocs.has(loc.toLowerCase())) {
              seenLocs.add(loc.toLowerCase());
              externalScopeOptions.locations.push({ value: loc, label: loc });
            }
          }
          externalScopeOptions.locations.sort((a, b) => a.label.localeCompare(b.label));

          externalScopeOptions.professions = ((profRes?.data ?? []) as Array<{ id: string; name: string }>)
            .filter((p) => p.id && p.name)
            .map((p) => ({ value: p.id, label: p.name }));
        } catch {
          /* Optional scope picker data in minimal mocks */
        }

        return { roles, isSmb, externalScopeOptions };
      })(),
    ]);

    return NextResponse.json({
      users,
      roles,
      canManage: true,
      edition: isSmb ? "smb" : "staffing",
      externalRoleTypes: EXTERNAL_ROLE_TYPES.map((value) => ({
        value,
        label: EXTERNAL_ROLE_TYPE_LABELS[value],
      })),
      externalScopeOptions,
    });
  } catch (error) {
    const mapped = staffDirectoryErrorResponse(error);
    return NextResponse.json({ error: mapped.error, code: mapped.code }, { status: mapped.status });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const forbidden = await requireUserManagement(auth, "edit");
  if (forbidden) return forbidden;

  const limited = await enforceRateLimit(req, {
    namespace: "staff-invite",
    key: `${auth.userId}:${getClientIp(req)}`,
    limit: Number(process.env.RATE_LIMIT_STAFF_INVITE_PER_15_MIN ?? 8),
    windowMs: 15 * 60 * 1000,
    failClosed: true,
  });
  if (limited) return limited;

  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  try {
    const tenantId = await resolveStaffTenantId(supabase, auth);
    if (!tenantId) return NextResponse.json({ error: "Select a tenant before managing users." }, { status: 400 });

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const clientOrigin = typeof body?.origin === "string" ? body.origin : null;
    const appOrigin = resolveAppOrigin(req, clientOrigin);
    if (!appOrigin || !isAllowedAppOrigin(appOrigin)) {
      return NextResponse.json({ error: "Invalid redirect origin for invitation." }, { status: 400 });
    }

    const result = await inviteStaff(supabase, {
      tenantId,
      actor: { userId: auth.userId, email: auth.email },
      appOrigin,
      input: body,
      request: req,
    });

    return NextResponse.json(
      {
        ok: true,
        user: result.row,
        existingAccount: result.existingAccount,
      },
      { status: 201 }
    );
  } catch (error) {
    const mapped = staffDirectoryErrorResponse(error);
    return NextResponse.json({ error: mapped.error, code: mapped.code }, { status: mapped.status });
  }
}
