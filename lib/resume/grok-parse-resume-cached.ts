import "server-only";

import { createHash } from "node:crypto";
import { getOrSetCache } from "@/lib/cache";
import { grokParseResume } from "@/lib/resume/grok-parse-resume";
import type { ResumeFieldExtractOptions } from "@/lib/resume/normalize-resume-text";
import type { NormalizedParsedResume } from "@/lib/resumeParseQuality";

/** Long enough for a recruiter to review the parse preview and submit the candidate. */
const RESUME_PARSE_CACHE_TTL_SECONDS = 30 * 60;

/** Bump when parse post-processing changes so stale empty city/state caches are not reused. */
const RESUME_PARSE_CACHE_VERSION = "v6-page-marker-identity";

function resumeTextKey(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/**
 * Grok resume parse memoized on the resume text, so previewing a resume and then creating
 * the candidate from it costs a single AI call.
 */
export async function grokParseResumeCached(
  text: string,
  opts?: ResumeFieldExtractOptions & { timeoutMs?: number },
): Promise<NormalizedParsedResume> {
  return getOrSetCache(
    `resume:grok-parse:${RESUME_PARSE_CACHE_VERSION}:${resumeTextKey(`${text}\nfilename:${opts?.fileName ?? ""}`)}`,
    async () => (await grokParseResume(text, opts)).normalized,
    RESUME_PARSE_CACHE_TTL_SECONDS
  );
}
