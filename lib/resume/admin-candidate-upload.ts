import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { JobValidationError } from "@/lib/jobs/types";
import { assertResumeObjectPath, sanitizeResumeStorageFileName } from "./resume-object-path";
import { createResumeSignedUpload, readResumeObjectSize } from "./signed-resume-upload";
import { MAX_RESUME_UPLOAD_BYTES, validateResumeUploadBytes, validateResumeUploadFile } from "./validate-resume-upload";
import { WORKER_RESUMES_BUCKET } from "@/lib/supabase-storage-buckets";

export const CANDIDATE_RESUME_MAX_BYTES = MAX_RESUME_UPLOAD_BYTES;

function uploadFolder(tenantId: string, userId: string) {
  return `admin-candidate-uploads/${tenantId}/${userId}`;
}

function validate(file: { name: string; type: string; size: number }) {
  const error = validateResumeUploadFile({ ...file, maxBytes: CANDIDATE_RESUME_MAX_BYTES });
  if (error || /\.doc$/i.test(file.name)) {
    throw new JobValidationError(error || "Please use a PDF or DOCX resume.", {}, "INVALID_RESUME_FORMAT");
  }
}

export async function prepareAdminCandidateUpload(
  supabase: SupabaseClient, tenantId: string, userId: string,
  file: { name: string; type: string; size: number },
) {
  validate(file);
  const path = `${uploadFolder(tenantId, userId)}/${randomUUID()}/${sanitizeResumeStorageFileName(file.name)}`;
  return createResumeSignedUpload(supabase, path);
}

/** Both preview and submit re-check the current staff member's staged object. */
export async function readAdminCandidateUpload(
  supabase: SupabaseClient, tenantId: string, userId: string, path: string,
): Promise<File> {
  try {
    assertResumeObjectPath(path, [uploadFolder(tenantId, userId)]);
  } catch {
    throw new JobValidationError("Invalid resume upload.", {}, "INVALID_RESUME_FORMAT");
  }
  const size = await readResumeObjectSize(supabase, path);
  const name = path.split("/").pop() || "resume.pdf";
  const type = /\.pdf$/i.test(name) ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  validate({ name, type, size: size ?? 0 });
  const { data, error } = await supabase.storage.from(WORKER_RESUMES_BUCKET).download(path);
  if (error || !data) throw new JobValidationError("Could not read the uploaded resume. Please retry.", {}, "STORAGE_UNAVAILABLE");
  validate({ name, type, size: data.size });
  const bytes = new Uint8Array(await data.arrayBuffer());
  const bytesError = validateResumeUploadBytes(name, bytes);
  if (bytesError) throw new JobValidationError(bytesError, {}, "INVALID_RESUME_FORMAT");
  return new File([bytes], name, { type });
}
