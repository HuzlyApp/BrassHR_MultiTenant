/**
 * Step 2 Call pack unlocks when the recruiter moves the candidate into screening.
 * Catalog: Screening Complete (reviewing). Also Attempted Contact / Follow-up Needed.
 */
export function isMatchCallPackStatus(args: {
  statusName?: string | null;
  systemKey?: string | null;
}): boolean {
  const name = (args.statusName ?? "").trim().toLowerCase();
  const key = (args.systemKey ?? "").trim().toLowerCase();
  if (key === "reviewing" || key === "shortlisted" || key === "interviewing" || key === "hired") {
    return true;
  }
  if (name.includes("screen")) return true;
  if (name.includes("attempted contact")) return true;
  if (name.includes("follow-up") || name.includes("follow up")) return true;
  if (
    name.includes("interview") ||
    name.includes("qualified") ||
    name.includes("submitted") ||
    name.includes("approved") ||
    name.includes("verification") ||
    name.includes("offer")
  ) {
    return true;
  }
  return false;
}
