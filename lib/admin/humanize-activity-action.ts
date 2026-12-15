/**
 * Turn audit/activity action keys (e.g. worker.profile.view) into readable labels.
 */
/** Keep the latest daily read per actor/record in history; stored audit rows remain untouched. */
export function collapseRepeatedProfileViews<T extends { action: string | null; created_at: string | null; actor_user_id?: string | null; actor_name?: string | null; entity_id?: string | null }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const action = humanizeActivityAction(row.action);
    if ((action !== "Viewed profile" && action !== "Viewed checklist") || !row.created_at) return true;
    const actor = row.actor_user_id || row.actor_name;
    // Unattributed legacy reads only collapse inside one minute, avoiding unrelated visits.
    const period = row.created_at.slice(0, actor ? 10 : 16);
    const key = JSON.stringify([action, actor ?? "", row.entity_id ?? "", period]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function humanizeActivityAction(action: string | null | undefined): string {
  const raw = String(action ?? "").trim();
  if (!raw) return "Activity";

  // Already human-readable prose.
  if (/\s/.test(raw) && !raw.includes(".")) return raw;

  const key = raw.replace(/^activity[._]/i, "").replace(/[_]+/g, ".");
  const known: Record<string, string> = {
    "worker.note.create": "Added note",
    "workflow.step.staff.complete": "Completed workflow step",
    "workflow.step.on.behalf.complete": "Completed workflow step on behalf of candidate",
    "workflow_step.on_behalf_complete": "Completed workflow step on behalf of candidate",
    "worker.profile.view": "Viewed profile",
    "worker.profile.self_view": "Viewed own profile",
    "worker.profile.field_update": "Updated profile field",
    "worker.profile.reference_update": "Updated references",
    "worker.profile.pay_rate_update": "Updated pay rate",
    "worker.profile.license_type_update": "Updated license type",
    "worker.profile.license_expires_update": "Updated license expiration",
    "worker.checklist.view": "Viewed checklist",
    "worker.checklist.update": "Updated checklist",
    "worker.resume.view": "Viewed resume",
    "worker.resume.upload": "Uploaded resume",
    "worker.attachments.view": "Viewed attachments",
    "worker.document.uploaded": "Uploaded document",
    "worker.document.replaced": "Replaced document",
    "worker.document.details_updated": "Updated document details",
    "worker.document.download_link": "Downloaded document",
    "worker.document.view": "Viewed document",
    "worker.document.viewed": "Viewed document",
    "worker.document.preview": "Viewed document",
    "workflow_step.staff_complete": "Completed workflow step",
    "workflow_step.staff_complete_on_behalf": "Completed step on candidate's behalf",
    "worker.pre_hire.view": "Viewed pre-hire",
    "worker.post_hire.view": "Viewed post-hire",
    "worker.hire_journey.view": "Viewed hire journey",
    "worker.ai_analysis.view": "Viewed AI analysis",
    "worker.status.change": "Changed status",
    "job.application.view": "Viewed application",
    "job.application.status_change": "Changed application status",
  };
  if (known[key]) return known[key];
  if (known[raw]) return known[raw];

  const parts = key.split(".").filter(Boolean);
  if (parts.length === 0) return raw;
  const last = parts[parts.length - 1] ?? raw;
  const verbMap: Record<string, string> = {
    view: "Viewed",
    self_view: "Viewed",
    update: "Updated",
    field_update: "Updated",
    create: "Created",
    delete: "Deleted",
    upload: "Uploaded",
    download: "Downloaded",
    change: "Changed",
  };
  const verb = verbMap[last] ?? null;
  const subject = parts
    .slice(0, -1)
    .join(" ")
    .replace(/\bworker\b/gi, "candidate")
    .replace(/\bprofile\b/gi, "profile")
    .replace(/[_-]+/g, " ")
    .trim();

  if (verb && subject) {
    return `${verb} ${subject}`.replace(/\s+/g, " ").trim();
  }

  return raw
    .replace(/[._]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : value != null && typeof value !== "object" ? String(value).trim() : "";
}

function formatMoneyAmount(value: unknown): string | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const formatted = Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
  return `$${formatted}`;
}

function formatPeriodSuffix(period: unknown): string {
  const normalized = cleanText(period).toLowerCase();
  if (!normalized || normalized.startsWith("hour")) return "/hr";
  if (normalized.startsWith("week")) return "/wk";
  if (normalized.startsWith("month")) return "/mo";
  if (normalized.startsWith("annual") || normalized.startsWith("year") || normalized === "salary") return "/yr";
  return `/${normalized}`;
}

/** Formats structured audit metadata (document filenames, pay-rate changes, snippets) into concise display text. */
export function formatActivityDetailSummary(
  action: string | null | undefined,
  details: unknown
): string {
  if (typeof details === "string") return details.trim();
  if (!details || typeof details !== "object" || Array.isArray(details)) return "";
  const record = details as Record<string, unknown>;

  if (record.previous_rate != null || record.new_rate != null || record.field === "pay_rate") {
    const prevAmt = formatMoneyAmount(record.previous_rate);
    const nextAmt = formatMoneyAmount(record.new_rate);
    const prevUnit = formatPeriodSuffix(record.previous_period ?? record.period);
    const nextUnit = formatPeriodSuffix(record.period);
    if (prevAmt && nextAmt) return `${prevAmt}${prevUnit} → ${nextAmt}${nextUnit}`;
    if (nextAmt) return `${nextAmt}${nextUnit}`;
  }

  const parts: string[] = [];
  const documentName =
    cleanText(record.file_name) ||
    cleanText(record.document_title) ||
    cleanText(record.document_name);
  const documentType = cleanText(record.document_type) || cleanText(record.attachment_kind) || cleanText(record.source);
  const stepTitle = cleanText(record.step_title);

  if (documentName) parts.push(documentName);
  else if (documentType && String(action ?? "").includes("document")) {
    parts.push(documentType.replace(/[_-]+/g, " "));
  }
  if (stepTitle && !documentName) parts.push(stepTitle);

  const snippet = cleanText(record.snippet) || cleanText(record.message) || cleanText(record.note) || cleanText(record.summary);
  if (snippet && !parts.includes(snippet)) parts.push(snippet);

  return parts.join(" · ");
}
