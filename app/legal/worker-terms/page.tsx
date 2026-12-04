import LegalDocumentPage from "@/app/components/legal/LegalDocumentPage"
import { loadSystemLegalDocument } from "@/lib/legal/load-document"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Worker Terms of Use | BrassHR",
  description: "BrassHR worker portal terms of use.",
}

type PageProps = {
  searchParams: Promise<{ tenant?: string; returnTo?: string }>
}

export default async function WorkerTermsPage({ searchParams }: PageProps) {
  const params = await searchParams
  const document = await loadSystemLegalDocument("applicant_terms", params.tenant ?? null)
  return <LegalDocumentPage document={document} fallbackHref="/worker-signin" />
}