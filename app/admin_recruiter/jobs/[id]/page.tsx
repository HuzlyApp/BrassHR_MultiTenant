import JobDetailsClient from "@/app/admin_recruiter/jobs/JobDetailsClient";
import { notFound } from "next/navigation";
import { isUuid } from "@/lib/validation/uuid";

export default async function JobDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  return <JobDetailsClient jobId={id} />;
}
