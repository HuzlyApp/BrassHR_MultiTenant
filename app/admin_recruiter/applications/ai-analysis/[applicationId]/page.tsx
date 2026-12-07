import { AiAnalysisOverviewClient } from "../AiAnalysisOverviewClient";

type AiAnalysisPageProps = {
  params: Promise<{ applicationId: string }>;
  searchParams: Promise<{ jobId?: string; jobTitle?: string; from?: string }>;
};

export default async function AiAnalysisPage({ params, searchParams }: AiAnalysisPageProps) {
  const { applicationId } = await params;
  const { jobId, jobTitle } = await searchParams;
  const trimmedJobId = jobId?.trim();
  const backHref = trimmedJobId
    ? `/admin_recruiter/applications?jobId=${encodeURIComponent(trimmedJobId)}`
    : "/admin_recruiter/applications";

  return (
    <AiAnalysisOverviewClient
      applicationId={applicationId}
      backHref={backHref}
      jobId={trimmedJobId || undefined}
      jobTitle={jobTitle?.trim() || undefined}
    />
  );
}
