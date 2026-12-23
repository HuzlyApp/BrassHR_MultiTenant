/**
 * Calm Week / 2-Week cell model (FSD VIEW-006, VIEW-009, VIEW-010).
 * Pure helpers so the grid can bind live shift, unpublished, and open-shift data.
 */
import {
  effectiveShiftStatus,
  shiftAccentColor,
  shiftHasUnpublishedChange,
  type EmployeeScheduleShift,
} from "@/lib/scheduling/employee-schedule";
import { isShiftFilled, shortShiftRange } from "@/lib/scheduling/schedule-coverage";

export type OpenShiftDotState = "claimed" | "notified" | "posted" | "draft" | "expired";

export type OpenShiftDot = {
  state: OpenShiftDotState;
  title: string;
  color: string;
};

export type CalmWeekLine = {
  key: string;
  kind: "assigned" | "open";
  label: string;
  time: string;
  unconfirmed: boolean;
  color: string | null;
};

const OPEN_STATE_PRIORITY: OpenShiftDotState[] = ["claimed", "notified", "posted", "draft", "expired"];

export const OPEN_SHIFT_DOT_COLOR: Record<OpenShiftDotState, string> = {
  claimed: "#BC8B41",
  notified: "#3B82F6",
  posted: "#3B82F6",
  draft: "#94A3B8",
  expired: "#94A3B8",
};

function sortShifts(shifts: ReadonlyArray<EmployeeScheduleShift>): EmployeeScheduleShift[] {
  return shifts
    .slice()
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id));
}

export function openSlotState(
  shift: Pick<EmployeeScheduleShift, "workerId" | "openShift" | "pendingClaims">,
): OpenShiftDotState | null {
  if (isShiftFilled(shift)) return null;
  if (shift.pendingClaims?.some((claim) => claim.status === "pending")) return "claimed";
  const state = shift.openShift?.state;
  if (state === "filled") return null;
  if (state === "claimed" || state === "notified" || state === "posted" || state === "draft" || state === "expired") {
    return state;
  }
  return "draft";
}

export function openShiftDotForCell(
  shifts: ReadonlyArray<Pick<EmployeeScheduleShift, "workerId" | "openShift" | "pendingClaims">>,
): OpenShiftDot | null {
  const openSlots = shifts
    .map((shift) => ({ shift, state: openSlotState(shift) }))
    .filter((item): item is { shift: (typeof shifts)[number]; state: OpenShiftDotState } => item.state != null);
  if (!openSlots.length) return null;

  const winning = OPEN_STATE_PRIORITY.find((state) => openSlots.some((item) => item.state === state));
  if (!winning) return null;

  const matching = openSlots.filter((item) => item.state === winning);
  const openCount = openSlots.length;
  const claimCount = matching.reduce(
    (total, item) => total + (item.shift.pendingClaims?.filter((claim) => claim.status === "pending").length ?? 0),
    0,
  );
  const notifiedCount = matching.reduce(
    (total, item) => total + (item.shift.openShift?.notifiedWorkerIds?.length ?? 0),
    0,
  );

  const title =
    winning === "claimed"
      ? `${Math.max(claimCount, matching.length)} claim${Math.max(claimCount, matching.length) === 1 ? "" : "s"} to review`
      : winning === "notified"
        ? `${openCount} open · ${notifiedCount || matching.length} notified`
        : winning === "posted"
          ? `${openCount} open · posted`
          : winning === "expired"
            ? "Expired"
            : `${matching.length} draft`;

  return { state: winning, title, color: OPEN_SHIFT_DOT_COLOR[winning] };
}

export function calmWeekCellLines(
  shifts: ReadonlyArray<EmployeeScheduleShift>,
  firstNameById: Map<string, string>,
): CalmWeekLine[] {
  const ordered = sortShifts(shifts);
  const lines: CalmWeekLine[] = [];
  let index = 0;
  while (index < ordered.length) {
    const shift = ordered[index];
    const time = shortShiftRange(shift.startTime, shift.endTime);
    if (isShiftFilled(shift)) {
      lines.push({
        key: shift.id,
        kind: "assigned",
        label: firstNameById.get(shift.workerId) ?? "Assigned",
        time,
        unconfirmed: effectiveShiftStatus(shift) === "unconfirmed",
        color: shiftAccentColor(shift),
      });
      index += 1;
      continue;
    }

    let count = 1;
    while (
      index + count < ordered.length &&
      !isShiftFilled(ordered[index + count]) &&
      ordered[index + count].startTime === shift.startTime &&
      ordered[index + count].endTime === shift.endTime
    ) {
      count += 1;
    }
    lines.push({
      key: `${shift.id}-open-${count}`,
      kind: "open",
      label: `${count} open`,
      time,
      unconfirmed: false,
      color: null,
    });
    index += count;
  }
  return lines;
}

export function coverageCellSummary(input: {
  position: string;
  locationName: string;
  dayLabel: string;
  shifts: ReadonlyArray<EmployeeScheduleShift>;
}): string {
  const { position, locationName, dayLabel, shifts } = input;
  const need = shifts.length;
  const filled = shifts.filter(isShiftFilled).length;
  const callouts = shifts.filter(
    (shift) => effectiveShiftStatus(shift) === "callout" || /call[\s-]?out/i.test(shift.notes ?? ""),
  ).length;
  const offered = shifts.filter((shift) => effectiveShiftStatus(shift) === "offered").length;
  const unconfirmed = shifts.filter(
    (shift) => isShiftFilled(shift) && effectiveShiftStatus(shift) === "unconfirmed",
  ).length;
  const postedForPickup = shifts.filter((shift) => {
    if (isShiftFilled(shift)) return false;
    const state = openSlotState(shift);
    return state === "posted" || state === "notified" || state === "claimed";
  }).length;
  const claims = shifts.reduce(
    (total, shift) => total + (shift.pendingClaims?.filter((claim) => claim.status === "pending").length ?? 0),
    0,
  );
  const notPosted = shifts.filter((shift) => {
    if (isShiftFilled(shift)) return false;
    const state = openSlotState(shift);
    return state === "draft" || state === "expired";
  }).length;

  const parts: string[] = [];
  if (callouts) parts.push(`${callouts} call-out${callouts === 1 ? "" : "s"} need cover`);
  if (offered) parts.push(`${offered} offered, waiting for a yes`);
  if (postedForPickup) parts.push(`${postedForPickup} posted for pickup`);
  if (claims) parts.push(`${claims} claim${claims === 1 ? "" : "s"} to approve`);
  if (unconfirmed) parts.push(`${unconfirmed} not confirmed yet`);
  if (notPosted) parts.push(`${notPosted} not posted yet`);

  const place = locationName.trim() || "this Location";
  const tail = parts.length ? parts.join(" · ") : filled === need && need ? "fully covered" : "";
  return `${position} at ${place}, ${dayLabel}: ${filled} of ${need} filled${tail ? ` · ${tail}` : ""}. Right-click for actions.`;
}

export function cellHasUnpublishedChange(shifts: ReadonlyArray<EmployeeScheduleShift>): boolean {
  return shifts.some((shift) => shiftHasUnpublishedChange(shift));
}

export function cellHasCallout(shifts: ReadonlyArray<EmployeeScheduleShift>): boolean {
  return shifts.some(
    (shift) => effectiveShiftStatus(shift) === "callout" || /call[\s-]?out/i.test(shift.notes ?? ""),
  );
}

export function compactCellName(
  shifts: ReadonlyArray<EmployeeScheduleShift>,
  firstNameById: Map<string, string>,
): string {
  const assigned = sortShifts(shifts.filter(isShiftFilled));
  if (assigned.length) {
    const first = firstNameById.get(assigned[0].workerId) ?? "Assigned";
    return assigned.length > 1 ? `${first} +${assigned.length - 1}` : first;
  }
  const open = shifts.length;
  return `${open} open`;
}
