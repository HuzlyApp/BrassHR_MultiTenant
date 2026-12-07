import { redirect } from "next/navigation";

/**
 * Legacy hire-journey URL from older handoff docs.
 * Canonical surface is the chrome-wrapped pre-hire journey.
 */
export default async function HireJourneyPage({
  params,
  searchParams,
}: {
  params: Promise<{ workerId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workerId } = await params;
  const id = workerId?.trim();
  if (!id) {
    redirect("/admin_recruiter/applications");
  }
  const sp = await searchParams;
  const forward = new URLSearchParams();
  for (const key of ["from", "jobId", "jobTitle", "tab"] as const) {
    const val = sp[key];
    const first = Array.isArray(val) ? val[0] : val;
    if (first?.trim()) forward.set(key, first.trim());
  }
  const query = forward.toString();
  redirect(`/admin_recruiter/new/pre-hire/${encodeURIComponent(id)}${query ? `?${query}` : ""}`);
}
