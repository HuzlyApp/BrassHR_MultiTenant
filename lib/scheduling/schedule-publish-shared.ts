import { formatClockLabel } from "./employee-schedule";

export type PublishScope = "all" | "location" | "department" | "day";

export type PublishChangeReview = {
  id: string;
  shiftId: string | null;
  changeType: string;
  title: string;
  subtitle: string;
  workDate: string | null;
  facilityId: string | null;
  facilityName: string;
  departmentId: string | null;
  departmentName: string | null;
  notifyCount: number;
  notifyWorkerIds: string[];
  previousWorkerId?: string | null;
  synthetic: boolean;
};

export type PublishReviewPayload = {
  changes: PublishChangeReview[];
  locations: Array<{ id: string; name: string; count: number }>;
  departments: Array<{ id: string; name: string; count: number }>;
  days: Array<{ date: string; label: string; count: number }>;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatPublishDay(isoDate: string | null | undefined): string {
  const value = isoDate?.slice(0, 10) ?? "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return "Date not set";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return `${WEEKDAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

export function formatPublishClock(value: string | null | undefined): string {
  const label = formatClockLabel(value);
  const match = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(label);
  if (!match) return label;
  const suffix = match[3] === "AM" ? "a" : "p";
  return match[2] === "00" ? `${match[1]}${suffix}` : `${match[1]}:${match[2]}${suffix}`;
}

export function formatPublishRange(startTime: string | null | undefined, endTime: string | null | undefined): string {
  if (!startTime || !endTime) return "";
  return `${formatPublishClock(startTime)}–${formatPublishClock(endTime)}`;
}

export function notifyWorkerIdsForChange(input: {
  changeType: string;
  workerId?: string | null;
  previousWorkerId?: string | null;
  shiftWorkerId?: string | null;
}): string[] {
  if (input.changeType === "call_out" || input.changeType === "posted" || input.changeType === "cleared") {
    return [];
  }
  const ids = new Set<string>();
  if (input.changeType === "unassigned" || input.changeType === "removed") {
    if (input.previousWorkerId) ids.add(input.previousWorkerId);
    else if (input.workerId) ids.add(input.workerId);
    return [...ids];
  }
  if (input.workerId) ids.add(input.workerId);
  else if (input.shiftWorkerId) ids.add(input.shiftWorkerId);
  if (input.previousWorkerId && input.previousWorkerId !== input.workerId) ids.add(input.previousWorkerId);
  return [...ids];
}

export function changeMatchesScope(
  change: Pick<PublishChangeReview, "facilityId" | "departmentId" | "workDate">,
  scope: PublishScope,
  scopeValue?: string | null
): boolean {
  if (scope === "all" || !scopeValue) return scope === "all";
  if (scope === "location") return change.facilityId === scopeValue;
  if (scope === "department") return change.departmentId === scopeValue;
  if (scope === "day") return (change.workDate ?? "").slice(0, 10) === scopeValue;
  return true;
}

/** Live open-shift alerts and confirmation requests are not unpublished schedule edits. */
export function isLiveScheduleAction(summary: string, previousWorkerId?: string | null): boolean {
  const text = summary.trim();
  if (/^Notified \d+ eligible worker/i.test(text)) return true;
  if (/^Posted .+ open shift/i.test(text) && !previousWorkerId) return true;
  if (/confirmation requested/i.test(text)) return true;
  return false;
}

/**
 * Notify a person only when the published result changes their assignment.
 * Assigned and then unassigned in the same unpublished batch sends nothing.
 */
export function collapsePublishNotifications(
  changes: Array<Pick<PublishChangeReview, "shiftId" | "notifyWorkerIds" | "changeType">>,
  currentWorkerByShift: ReadonlyMap<string, string | null>,
  previousWorkerByShift: ReadonlyMap<string, string | null>
): string[] {
  const notify = new Set<string>();
  for (const change of changes) {
    for (const workerId of change.notifyWorkerIds) notify.add(workerId);
  }
  const shifts = new Set(changes.map((change) => change.shiftId).filter((id): id is string => Boolean(id)));
  for (const workerId of [...notify]) {
    let stillRelevant = false;
    for (const shiftId of shifts) {
      const before = previousWorkerByShift.get(shiftId) ?? null;
      const after = currentWorkerByShift.has(shiftId) ? currentWorkerByShift.get(shiftId) ?? null : before;
      if (after === workerId) stillRelevant = true;
      if (before === workerId && before !== after) stillRelevant = true;
    }
    const removedOnly = changes.some((change) => !change.shiftId && change.notifyWorkerIds.includes(workerId));
    if (!stillRelevant && !removedOnly) notify.delete(workerId);
  }
  return [...notify];
}

export function tallyPublishChanges(changes: Array<Pick<PublishChangeReview, "changeType">>) {
  const tally = { add: 0, assign: 0, remove: 0, other: 0 };
  for (const change of changes) {
    if (change.changeType === "added" || change.changeType === "posted" || change.changeType === "copied") tally.add += 1;
    else if (change.changeType === "assigned") tally.assign += 1;
    else if (change.changeType === "removed" || change.changeType === "unassigned" || change.changeType === "call_out") {
      tally.remove += 1;
    } else tally.other += 1;
  }
  return tally;
}
