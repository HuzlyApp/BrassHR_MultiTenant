/**
 * Shared resume upload gates — same spirit as /application/add-resume + /api/upload-resume.
 * Accepts PDF and DOCX only (legacy .doc is not supported), then verifies the file looks like a résumé
 * (not a license, W-2, authorization form, etc.).
 */

export const MAX_RESUME_UPLOAD_BYTES = 5 * 1024 * 1024;

const ACCEPTED_RESUME_EXTENSIONS = [".pdf", ".docx"] as const;

const ALLOWED_RESUME_MIME = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const PHONE_RE =
  /(?:\+?1[\s.-]?)?(?:\(\s*\d{3}\s*\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/;

const RESUME_SECTION_HINTS = [
  /\b(experience|employment\s*history|work\s*history|(?:professional\s*)?summary|objective|profile)\b/i,
  /\b(education|university|college|degree|bachelor|associate|diploma)\b/i,
  /\b(skills|certifications?|licen[sc]es?|qualifications?)\b/i,
  /\b(references?|achievements?|accomplishments?)\b/i,
  /\b(CNA|RN|LPN|LVN|Caregiver|Medical\s*Assistant|Nurse|Nursing\s*Assistant|Home\s*Health)\b/i,
];

const STRONG_NON_RESUME_DOCUMENT_HINTS =
  /\b(form\s*w-?2|w-?2\s+wage\s+and\s+tax|form\s*i-?9|i-?9\s+employment\s+eligibility)\b/i;

const WEAK_NON_RESUME_DOCUMENT_HINTS =
  /\b(driver'?s?\s*licen[sc]e|social\s*security\s*card|ssn\s*card|pay\s*stub)\b/i;

export class ResumeUploadValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResumeUploadValidationError";
  }
}

export function isResumeUploadValidationError(error: unknown): boolean {
  if (error instanceof ResumeUploadValidationError) return true;
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return (
    message.includes("does not look like a resume") ||
    message.includes("not a resume") ||
    message.includes("please upload a resume") ||
    message.includes("pdf, doc, or docx") ||
    message.includes("pdf or docx") ||
    message.includes("max file size") ||
    message.includes("choose a resume") ||
    message.includes("legacy .doc") ||
    message.includes("only pdf") ||
    message.includes("another document") ||
    message.includes("select a job") ||
    message.includes("select a valid job") ||
    message.includes("up to 5 times")
  );
}

function countResumeSignals(text: string): number {
  let signals = 0;
  if (EMAIL_RE.test(text)) signals += 1;
  if (PHONE_RE.test(text)) signals += 1;
  for (const hint of RESUME_SECTION_HINTS) {
    if (hint.test(text)) signals += 1;
  }
  return signals;
}

export function isAcceptedResumeFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return ACCEPTED_RESUME_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function isAcceptedResumeMime(mime: string): boolean {
  return ALLOWED_RESUME_MIME.has((mime || "").toLowerCase());
}

/** curl often sends a generic MIME type; use the filename before storage validation. */
export function resolveResumeContentType(file: { name: string; type?: string }): string {
  const mime = (file.type ?? "").trim().toLowerCase();
  if (mime && mime !== "application/octet-stream") return mime;
  const extension = file.name.toLowerCase().split(".").pop();
  const byExtension: Record<string, string> = {
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    doc: "application/msword",
    txt: "text/plain",
    rtf: "application/rtf",
  };
  return byExtension[extension ?? ""] ?? "application/octet-stream";
}

/** Client + server format gate (PDF / DOCX, max 5MB). */
export function validateResumeUploadFile(input: {
  name: string;
  type?: string;
  size: number;
  maxBytes?: number;
}): string | null {
  if (!Number.isFinite(input.size) || input.size <= 0) {
    return "This resume file is empty. Please choose a non-empty PDF or DOCX file.";
  }
  const maxBytes = input.maxBytes ?? MAX_RESUME_UPLOAD_BYTES;
  const mime = (input.type || "").toLowerCase();
  const lowerName = input.name.toLowerCase();
  if (lowerName.endsWith(".doc") && !lowerName.endsWith(".docx")) {
    return "Legacy .doc files are not supported. Please save the resume as .docx or PDF.";
  }
  if (!isAcceptedResumeFileName(input.name) && !isAcceptedResumeMime(mime)) {
    return "Please upload a resume in PDF or DOCX format.";
  }
  if (input.size > maxBytes) {
    return `Max file size is ${maxBytes / (1024 * 1024)} MB.`;
  }
  return null;
}

/** Client helper: format gate plus PDF/DOCX magic-byte check. */
export async function validateResumeUploadFileContents(file: File): Promise<string | null> {
  const formatError = validateResumeUploadFile(file);
  if (formatError) return formatError;
  return validateResumeUploadBytes(file.name, new Uint8Array(await file.arrayBuffer()));
}

/** Reject renamed files whose bytes are not a real PDF or DOCX. */
export function validateResumeUploadBytes(name: string, bytes: Uint8Array): string | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) {
    const pdf =
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d;
    return pdf ? null : "This file is not a valid PDF. Please upload a real PDF or DOCX resume.";
  }
  if (lower.endsWith(".docx")) {
    const zip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
    return zip ? null : "This file is not a valid DOCX. Please upload a real PDF or DOCX resume.";
  }
  return "Please upload a resume in PDF or DOCX format.";
}

/**
 * Content gate after text extraction.
 * Rejects empty / unreadable files and obvious non-resume documents.
 */
export function validateExtractedResumeText(text: string): string | null {
  const trimmed = text.trim();
  const compactResume = trimmed.length >= 40 && EMAIL_RE.test(trimmed) && PHONE_RE.test(trimmed) &&
    /^\s*(?:professional\s+summary|summary|objective|experience|education|skills|qualifications)\s*:?\s*$/im.test(trimmed);
  if (trimmed.length < 80 && !compactResume) {
    return "This file does not look like a resume. Please upload a readable resume (PDF or DOCX).";
  }

  const signals = countResumeSignals(trimmed);

  if (STRONG_NON_RESUME_DOCUMENT_HINTS.test(trimmed) && signals < 3) {
    return "This file looks like another document, not a resume. Please upload the candidate’s resume only.";
  }

  if (WEAK_NON_RESUME_DOCUMENT_HINTS.test(trimmed) && signals < 2) {
    return "This file looks like another document, not a resume. Please upload the candidate’s resume only.";
  }

  if (signals < 2) {
    return "This file does not look like a resume. Please upload a resume with work history or contact details.";
  }

  return null;
}

export function resolveResumeFileType(file: { name: string; type?: string }): "pdf" | "docx" | "doc" | "unknown" {
  const lower = file.name.toLowerCase();
  const mime = (file.type || "").toLowerCase();
  if (mime === "application/pdf" || lower.endsWith(".pdf")) return "pdf";
  if (
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lower.endsWith(".docx")
  ) {
    return "docx";
  }
  if (mime === "application/msword" || lower.endsWith(".doc")) return "doc";
  return "unknown";
}
