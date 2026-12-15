import OpenAI from "openai"
import {
  extractJsonObjectFromModelText,
  normalizeParsedResume,
  type NormalizedParsedResume,
} from "@/lib/resumeParseQuality"
import {
  buildGrokResumeSnippet,
  extractLocationFromResumeText,
  grokSnippetIsReduced,
  preExtractResumeFields,
  sanitizeParsedIdentityFields,
  type ResumeFieldExtractOptions,
} from "@/lib/resume/normalize-resume-text"
import { createTimer, logResumeTiming } from "@/lib/resume/timing"

export const GROK_RESUME_MODEL = "grok-4.3"
/** Applicant resume parse — 15s was too short and surfaced "Request timed out." with empty fields. */
export const GROK_RESUME_DEFAULT_TIMEOUT_MS = 45_000

let client: OpenAI | null = null

function getGrokClient(): OpenAI {
  if (!client) {
    client = new OpenAI({
      apiKey: process.env.XAI_API_KEY,
      baseURL: "https://api.x.ai/v1",
      timeout: GROK_RESUME_DEFAULT_TIMEOUT_MS,
      maxRetries: 0,
    })
  }
  return client
}

function emptyNormalizedResume(): NormalizedParsedResume {
  return {
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    address1: "",
    address2: "",
    city: "",
    state: "",
    zip: "",
    job_role: "",
    summary: "",
    skills: [],
    experience: [],
    education: [],
  }
}

function finalizeParsedResume(
  fullText: string,
  parsed: NormalizedParsedResume,
  opts?: ResumeFieldExtractOptions,
): NormalizedParsedResume {
  let normalized = sanitizeParsedIdentityFields(normalizeParsedResume(parsed), fullText, opts)
  if (!normalized.city.trim() || !normalized.state.trim()) {
    const fromText = extractLocationFromResumeText(fullText)
    normalized = sanitizeParsedIdentityFields(
      {
        ...normalized,
        city: normalized.city.trim() || fromText.city,
        state: normalized.state.trim() || fromText.state,
      },
      fullText,
      opts,
    )
  }
  return normalized
}

function mergeParsedFields(
  pre: Partial<NormalizedParsedResume>,
  fromGrok: NormalizedParsedResume,
): NormalizedParsedResume {
  const pick = (grokVal: string, preVal?: string) =>
    grokVal.trim() || (preVal?.trim() ?? "")

  return {
    ...fromGrok,
    summary: fromGrok.summary?.trim() || pre.summary || "",
    skills: fromGrok.skills?.length ? fromGrok.skills : pre.skills ?? [],
    first_name: pick(fromGrok.first_name, pre.first_name),
    last_name: pick(fromGrok.last_name, pre.last_name),
    email: pick(fromGrok.email, pre.email),
    phone: pick(fromGrok.phone, pre.phone),
    address1: pick(fromGrok.address1, pre.address1),
    address2: pick(fromGrok.address2, pre.address2),
    city: pick(fromGrok.city, pre.city),
    state: pick(fromGrok.state, pre.state),
    zip: pick(fromGrok.zip, pre.zip),
    job_role: pick(fromGrok.job_role, pre.job_role),
  }
}

function buildSystemPrompt(pre: Partial<NormalizedParsedResume>): string {
  const known = Object.entries(pre)
    .filter(([, v]) => typeof v === "string" && v.trim())
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n")

  return `
You are an ATS resume parser.

Extract contact/profile information and the professional summary, skills, work experience and education from the resume. Preserve facts from the text; do not invent missing details.

Return JSON ONLY (no markdown, no commentary).

Schema:
{
  "first_name": "",
  "last_name": "",
  "address1": "",
  "address2": "",
  "city": "",
  "state": "",
  "zip": "",
  "phone": "",
  "email": "",
  "job_role": "",
  "summary": "",
  "skills": [],
  "experience": [{ "company": "", "position": "", "start_date": null, "end_date": null, "location": null, "description": null }],
  "education": [{ "institution": "", "degree": "", "field": null, "start_date": null, "end_date": null, "gpa": null }]
}

Rules:
- Ignore page numbers and page headers/footers such as "Page 1" or "1 of 3" when extracting the person's name.
- first_name and last_name are the person's name only. Never put a job title, email, phone, LinkedIn URL, or pipe-separated contact line in last_name.
- "Sr SAP Consultant", "Senior Engineer", and similar phrases are job_role, not last_name. A last initial such as "K" is a valid last_name.
- City and state are geographic locations from the header or contact block (City, ST or City, State). Never use software/ERP module codes (MM, SD, FI, CO, PP, QM) as city or state.
- Prefer an explicit home/current location near the name/contact lines. If none is there, use a clear location only when the snippet states where the person currently lives or is based.
- Extract ZIP / postal code into zip when present.
- job_role is the current or most recent title (any industry, not only healthcare). Return the title only, never a summary sentence: "Software Developer with six years of Python and SQL experience" means job_role "Software Developer".
- Repair obvious OCR/PDF typos in emails (gmail.cor → gmail.com, .con → .com on well-known providers).
- If a field is already known below, only change it when the snippet clearly contradicts it; otherwise return the known value or fill missing fields.
- Use an empty array for missing skills/experience/education and an empty string for missing scalar fields. Dates and optional experience/education attributes may be null. Never use a resume filename, heading or document title as a person's name.

${known ? `Already extracted (prefer keeping unless snippet contradicts):\n${known}` : ""}
`.trim()
}

export type GrokParseResumeResult = {
  normalized: NormalizedParsedResume
  grokSnippet: string
  grokSnippetReduced: boolean
  aiParseMs: number
  preExtracted: Partial<NormalizedParsedResume>
}

/** Parse resume text with regex pre-extraction + reduced Grok payload. */
export async function grokParseResume(
  fullText: string,
  opts?: ResumeFieldExtractOptions & { timeoutMs?: number },
): Promise<GrokParseResumeResult> {
  const preExtracted = preExtractResumeFields(fullText, opts)
  const grokSnippet = buildGrokResumeSnippet(fullText, 12000)
  const grokSnippetReduced = grokSnippetIsReduced(fullText, grokSnippet)

  logResumeTiming("process-resume", "grok-request", {
    fullTextLength: fullText.length,
    grokSnippetLength: grokSnippet.length,
    grokSnippetReduced,
    preEmail: preExtracted.email ?? null,
    prePhone: preExtracted.phone ?? null,
  })

  const timer = createTimer()
  const timeoutMs = opts?.timeoutMs ?? GROK_RESUME_DEFAULT_TIMEOUT_MS
  let completion: Awaited<ReturnType<OpenAI["chat"]["completions"]["create"]>>
  try {
    completion = await getGrokClient().chat.completions.create(
      {
        model: GROK_RESUME_MODEL,
        // Extraction does not need reasoning; legacy aliases now enable it by default.
        reasoning_effort: "none",
        messages: [
          { role: "system", content: buildSystemPrompt(preExtracted) },
          { role: "user", content: grokSnippet },
        ],
      },
      { timeout: timeoutMs, maxRetries: 0 },
    )
  } catch (err) {
    const aiParseMs = timer.elapsedMs()
    const message = err instanceof Error ? err.message : String(err)
    logResumeTiming("process-resume", "grok-fallback-preextract", {
      aiParseMs,
      parseError: message.slice(0, 200),
    })
    // Keep profile-review usable when the model times out — regex already extracted contact fields.
    return {
      normalized: finalizeParsedResume(
        fullText,
        mergeParsedFields(preExtracted, emptyNormalizedResume()),
        opts,
      ),
      grokSnippet,
      grokSnippetReduced,
      aiParseMs,
      preExtracted,
    }
  }

  const aiParseMs = timer.elapsedMs()
  const result =
    "choices" in completion ? completion.choices?.[0]?.message?.content || "" : ""
  const extracted = extractJsonObjectFromModelText(result)
  const fromGrok = normalizeParsedResume(extracted ?? {})
  const normalized = finalizeParsedResume(
    fullText,
    mergeParsedFields(preExtracted, fromGrok),
    opts,
  )

  logResumeTiming("process-resume", "grok-response", { aiParseMs })

  return {
    normalized,
    grokSnippet,
    grokSnippetReduced,
    aiParseMs,
    preExtracted,
  }
}

/** Test hook: inject a mock OpenAI client. */
export function __setGrokClientForTests(mock: OpenAI | null): void {
  client = mock
}
