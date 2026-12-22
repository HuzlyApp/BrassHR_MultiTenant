import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { resolveStorageAccessibleUrl } from "@/lib/supabase/resolve-storage-accessible-url";
import { normalizeResumeStorageObjectPath } from "@/lib/onboarding/normalize-resume-storage-path";
import { WORKER_RESUMES_BUCKET } from "@/lib/supabase-storage-buckets";
import type { FacilityPersonDetail, RosterPerson } from "./workspace-types";

const headers = { "Cache-Control": "private, no-store" };

/** Call only after the workspace RPC has authorized this exact roster person. */
export async function facilityPersonDetailResponse(sb: SupabaseClient, tenantId: string, person: RosterPerson, fileId: string | null, section: "all" | "profile" | "resume" | "documents" = "all") {
  let candidateId = person.person_id;
  if (person.kind === "worker") {
    const employment = await sb.from("workers").select("candidate_id").eq("tenant_id", tenantId)
      .eq("id", person.person_id).is("archived_at", null).maybeSingle();
    if (employment.error) throw employment.error;
    if (!employment.data) return NextResponse.json({ error: "Person not found" }, { status: 404, headers });
    candidateId = employment.data.candidate_id;
  }
  const profile = await sb.from("worker")
    .select("first_name,last_name,email,phone,address1,address2,city,state,zip,job_role,status")
    .eq("tenant_id", tenantId).eq("id", candidateId).maybeSingle();
  if (profile.error) throw profile.error;
  if (!profile.data) return NextResponse.json({ error: "Person not found" }, { status: 404, headers });

  const includeResumes = Boolean(fileId) || section === "all" || section === "resume";
  const includeDocuments = Boolean(fileId) || section === "all" || section === "documents";

  const results = await Promise.all([
    includeResumes ? sb.from("worker_resumes").select("id,original_file_name,file_name,storage_path,file_url")
      .eq("tenant_id", tenantId).eq("worker_id", candidateId).is("deleted_at", null).order("uploaded_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    includeDocuments ? sb.from("worker_portal_documents").select("id,title,original_file_name,storage_path,file_url")
      .eq("tenant_id", tenantId).eq("worker_id", candidateId).order("uploaded_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    includeDocuments ? sb.from("worker_submitted_documents").select("id,original_file_name,file_url")
      .eq("tenant_id", tenantId).eq("worker_id", candidateId).order("uploaded_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    includeDocuments ? sb.from("worker_documents").select("nursing_license_url,tb_test_url,cpr_certification_url,drivers_license_url,document_url")
      .eq("tenant_id", tenantId).eq("worker_id", candidateId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    includeResumes ? sb.from("worker_requirements").select("resume_path")
      .eq("tenant_id", tenantId).eq("worker_id", candidateId).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  for (const result of results) if (result.error) throw result.error;
  const [resumes, portal, submitted, legacy, requirements] = results;
  const files: Array<FacilityPersonDetail["files"][number] & { path: string }> = [];
  for (const row of resumes.data ?? []) {
    const path = row.storage_path || row.file_url;
    if (path) files.push({ id: `resume:${row.id}`, name: row.original_file_name || row.file_name || "Resume", kind: "resume", path });
  }
  if (!files.length && requirements.data?.resume_path) {
    files.push({ id: "primary-resume", name: "Resume", kind: "resume", path: requirements.data.resume_path });
  }
  for (const row of portal.data ?? []) {
    const path = row.storage_path || row.file_url;
    if (path) files.push({ id: `portal:${row.id}`, name: row.original_file_name || row.title || "Document", kind: "document", path });
  }
  for (const row of submitted.data ?? []) {
    if (row.file_url) files.push({ id: `required:${row.id}`, name: row.original_file_name || "Required document", kind: "document", path: row.file_url });
  }
  for (const [key, path] of Object.entries(legacy.data ?? {})) {
    if (typeof path === "string" && path) files.push({ id: `legacy:${key}`, name: key.replace(/_url$/, "").replaceAll("_", " "), kind: "document", path });
  }
  if (fileId) {
    const file = files.find(f => f.id === fileId);
    if (!file) return NextResponse.json({ error: "File not found" }, { status: 404, headers });
    // Resolve a stored reference only; never accept a storage path from the caller.
    const url = file.kind === "resume"
      ? (await sb.storage.from(WORKER_RESUMES_BUCKET).createSignedUrl(normalizeResumeStorageObjectPath(file.path), 60)).data?.signedUrl
      : await resolveStorageAccessibleUrl(sb, file.path, { expiresIn: 60 });
    if (!url || !/^https?:\/\//i.test(url)) return NextResponse.json({ error: "File unavailable" }, { status: 404, headers });
    return new NextResponse(null, { status: 302, headers: { ...headers, Location: url, "Referrer-Policy": "no-referrer" } });
  }
  return NextResponse.json({
    profile: { ...profile.data, job_role: person.job_role, status: person.status },
    files: files.map(({ id, name, kind }) => ({ id, name, kind })),
  } satisfies FacilityPersonDetail, { headers });
}
