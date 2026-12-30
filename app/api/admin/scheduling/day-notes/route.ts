import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  assertFacilityInScope,
  isFacilityAllowedByScope,
  resolveScheduleManagerScope,
} from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ScheduleDayNote {
  id: string;
  tenantId: string;
  noteDate: string;
  facilityId: string | null;
  noteText: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

interface DayNoteRow {
  id: string;
  tenant_id: string;
  note_date: string;
  facility_id: string | null;
  note_text: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

function mapDayNote(row: DayNoteRow): ScheduleDayNote {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    noteDate: row.note_date,
    facilityId: row.facility_id,
    noteText: row.note_text,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function isMissingNotesTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: string }).code;
  const msg = String((error as { message?: string }).message ?? "");
  return code === "42P01" || code === "PGRST205" || /schedule_day_notes/i.test(msg) && /does not exist|schema cache/i.test(msg);
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const start = req.nextUrl.searchParams.get("start")?.trim() ?? "";
    const end = req.nextUrl.searchParams.get("end")?.trim() ?? "";
    if (!DATE_RE.test(start) || !DATE_RE.test(end) || start > end) {
      return NextResponse.json({ error: "Valid start and end dates are required." }, { status: 400 });
    }

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ notes: [] });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const facilityId = req.nextUrl.searchParams.get("facilityId")?.trim() || null;
    if (facilityId) {
      const check = parseRequiredUuid(facilityId, "facilityId");
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (facilityId) {
      assertFacilityInScope(managerScope, facilityId);
    }

    let query = supabase
      .from("schedule_day_notes")
      .select("id, tenant_id, note_date, facility_id, note_text, created_by, created_at, updated_at")
      .eq("tenant_id", scope.tenantId)
      .gte("note_date", start)
      .lte("note_date", end)
      .order("note_date", { ascending: true })
      .order("created_at", { ascending: true });

    if (facilityId) {
      query = query.or(`facility_id.is.null,facility_id.eq.${facilityId}`);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingNotesTableError(error)) {
        return NextResponse.json({ notes: [], migrationPending: true });
      }
      throw error;
    }

    const rows = ((data ?? []) as DayNoteRow[]).filter((row) =>
      !managerScope.isScoped || row.facility_id === null || isFacilityAllowedByScope(managerScope, row.facility_id),
    );

    return NextResponse.json({
      notes: rows.map(mapDayNote),
    });
  } catch (err) {
    console.error("[admin/scheduling/day-notes GET]", err);
    if (err instanceof SchedulingError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load day notes." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before saving a day note." }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const body = (await req.json().catch(() => null)) as {
      noteDate?: string;
      noteText?: string;
      facilityId?: string | null;
    } | null;

    const noteDate = body?.noteDate?.trim() ?? "";
    if (!DATE_RE.test(noteDate)) {
      return NextResponse.json({ error: "Valid note date is required." }, { status: 400 });
    }

    const noteText = body?.noteText?.trim() ?? "";
    if (!noteText || noteText.length > 500) {
      return NextResponse.json({ error: "Note text must be between 1 and 500 characters." }, { status: 400 });
    }

    let facilityId: string | null = null;
    if (body?.facilityId && body.facilityId.trim()) {
      const check = parseRequiredUuid(body.facilityId.trim(), "facilityId");
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
      facilityId = check.value;
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (managerScope.isScoped) {
      if (facilityId) {
        assertFacilityInScope(managerScope, facilityId);
      } else if (managerScope.facilityIds.length === 0) {
        assertFacilityInScope(managerScope, null);
      } else if (managerScope.facilityIds.length === 1) {
        facilityId = managerScope.facilityIds[0];
      } else {
        throw new SchedulingError("Select an assigned location for this day note.", "FORBIDDEN", 403);
      }
    }

    const { data, error } = await supabase
      .from("schedule_day_notes")
      .insert({
        tenant_id: scope.tenantId,
        note_date: noteDate,
        facility_id: facilityId,
        note_text: noteText,
        created_by: auth.authUser.id,
      })
      .select("id, tenant_id, note_date, facility_id, note_text, created_by, created_at, updated_at")
      .single();

    if (error) {
      if (isMissingNotesTableError(error)) {
        return NextResponse.json(
          { error: "Day notes table is not migrated yet. Run the scheduling migration first." },
          { status: 503 },
        );
      }
      if (/does not belong/i.test(error.message)) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      throw error;
    }

    return NextResponse.json({ note: mapDayNote(data as DayNoteRow) }, { status: 201 });
  } catch (err) {
    console.error("[admin/scheduling/day-notes POST]", err);
    if (err instanceof SchedulingError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to save day note." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before deleting a day note." }, { status: 400 });
    }

    const body = (await req.json().catch(() => null)) as { id?: string } | null;
    const idCheck = parseRequiredUuid(typeof body?.id === "string" ? body.id : "", "note id");
    if (!idCheck.ok) {
      return NextResponse.json({ error: idCheck.error }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (managerScope.isScoped) {
      const { data: existing, error: lookupError } = await supabase
        .from("schedule_day_notes")
        .select("id, facility_id, created_by")
        .eq("id", idCheck.value)
        .eq("tenant_id", scope.tenantId)
        .maybeSingle();
      if (lookupError) {
        if (isMissingNotesTableError(lookupError)) {
          return NextResponse.json({ error: "Day notes table is not migrated yet." }, { status: 503 });
        }
        throw lookupError;
      }
      if (!existing) {
        return NextResponse.json({ error: "Note not found." }, { status: 404 });
      }
      const existingRow = existing as { facility_id?: string | null; created_by?: string | null };
      if (existingRow.facility_id) {
        assertFacilityInScope(managerScope, existingRow.facility_id);
      } else if (existingRow.created_by !== auth.authUser.id) {
        throw new SchedulingError(
          "Global day notes can only be deleted by their author or an Admin.",
          "FORBIDDEN",
          403,
        );
      }
    }

    const { data, error } = await supabase
      .from("schedule_day_notes")
      .delete()
      .eq("id", idCheck.value)
      .eq("tenant_id", scope.tenantId)
      .select("id");

    if (error) {
      if (isMissingNotesTableError(error)) {
        return NextResponse.json(
          { error: "Day notes table is not migrated yet." },
          { status: 503 },
        );
      }
      throw error;
    }

    if (!data || data.length === 0) {
      return NextResponse.json({ error: "Note not found." }, { status: 404 });
    }

    return NextResponse.json({ deleted: true });
  } catch (err) {
    console.error("[admin/scheduling/day-notes DELETE]", err);
    if (err instanceof SchedulingError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to delete day note." }, { status: 500 });
  }
}
