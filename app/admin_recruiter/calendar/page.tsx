import InterviewsPageClient from "@/app/admin_recruiter/calendar/components/InterviewsPageClient";

export default async function AdminRecruiterInterviewsPage({ searchParams }: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const params = await searchParams;
  return <InterviewsPageClient initialTab={params.tab === "recent" ? "recent" : "upcoming"} />;
}
