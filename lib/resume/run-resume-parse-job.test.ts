import { beforeEach, describe, expect, it, vi } from "vitest"

const grokParseResumeMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/resume/grok-parse-resume", () => ({
  grokParseResume: (...args: unknown[]) => grokParseResumeMock(...args),
}))

import { runResumeParseJob } from "@/lib/resume/run-resume-parse-job"

function createSupabaseMock(initialRow: Record<string, unknown>) {
  const row = { ...initialRow }
  return {
    from: () => ({
      update: (patch: Record<string, unknown>) => ({
        eq: async () => {
          Object.assign(row, patch)
          return { error: null }
        },
      }),
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: row, error: null }),
        }),
      }),
    }),
    row,
  }
}

describe("runResumeParseJob", () => {
  beforeEach(() => {
    grokParseResumeMock.mockReset()
  })

  it("completes compact DOCX extraction when contact details were parsed but no address was supplied (BUG-514)", async () => {
    grokParseResumeMock.mockResolvedValue({
      normalized: { first_name: "Jane", last_name: "Doe", email: "jane@qa.test", phone: "912-555-0183", summary: "RN", skills: ["Care"] },
      preExtracted: {}, aiParseMs: 25,
    })
    const supabase = createSupabaseMock({ id: "compact-docx", original_file_name: "compact-resume.docx" })
    const result = await runResumeParseJob({ supabase: supabase as never, resumeId: "compact-docx", text: "Jane Doe\njane@qa.test\n912-555-0183\nSummary\nRN\nSkills\nCare" })
    expect(result.parsingStatus).toBe("completed")
    expect(result.parseError).toBeNull()
    expect(result.parsedJson).toMatchObject({ first_name: "Jane", last_name: "Doe", email: "jane@qa.test", address1: "", city: "", state: "" })
    expect(supabase.row.parsing_status).toBe("completed")
  })

  it("recovers a compact resume after an AI timeout without requiring an address (BUG-514)", async () => {
    grokParseResumeMock.mockRejectedValue(new Error("Request timed out."))
    const supabase = createSupabaseMock({ id: "compact-timeout", original_file_name: "Jane_Doe.docx" })
    const result = await runResumeParseJob({ supabase: supabase as never, resumeId: "compact-timeout", text: "Jane Doe\njane@qa.test\n912-555-0183\nSummary\nRN\nSkills\nCare" })
    expect(result.parsingStatus).toBe("completed")
    expect(result.parsedJson).toMatchObject({ email: "jane@qa.test", address1: "" })
  })

  it("stores parsed_json in Supabase when Grok parse succeeds quality gate", async () => {
    grokParseResumeMock.mockResolvedValue({
      normalized: {
        first_name: "Alex",
        last_name: "Lee",
        email: "alex@example.com",
        phone: "555-0100",
        address1: "1 Main St",
        address2: "",
        city: "Denver",
        state: "CO",
        zip: "80202",
        job_role: "CNA",
      },
      preExtracted: { email: "alex@example.com" },
      aiParseMs: 120,
      grokSnippet: "snippet",
      grokSnippetReduced: true,
    })

    const supabase = createSupabaseMock({
      id: "resume-1",
      parsing_status: "processing",
      original_file_name: "Resume (8).pdf",
    })
    const result = await runResumeParseJob({
      supabase: supabase as never,
      resumeId: "resume-1",
      text: "Alex Lee resume text",
    })

    expect(result.parsingStatus).toBe("completed")
    expect(result.parsedJson?.email).toBe("alex@example.com")
    expect(supabase.row.parsed_json).toMatchObject({ email: "alex@example.com" })
    expect(supabase.row.parsing_status).toBe("completed")
    expect(supabase.row.original_file_name).toBe("Alex_Lee_resume.pdf")
    expect(supabase.row.file_name).toBe("Alex_Lee_resume.pdf")
  })

  it("does not block upload when quality gate fails — marks failed with parse_error", async () => {
    grokParseResumeMock.mockResolvedValue({
      normalized: {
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
      },
      preExtracted: {},
      aiParseMs: 90,
      grokSnippet: "snippet",
      grokSnippetReduced: false,
    })

    const supabase = createSupabaseMock({ id: "resume-2", parsing_status: "processing" })
    const result = await runResumeParseJob({
      supabase: supabase as never,
      resumeId: "resume-2",
      text: " unreadable resume ",
    })

    expect(result.parsingStatus).toBe("failed")
    expect(result.parseError).toBeTruthy()
    expect(supabase.row.parsing_status).toBe("failed")
    expect(supabase.row.parse_error).toBeTruthy()
  })

  it("recovers contact fields when Grok throws a timeout", async () => {
    grokParseResumeMock.mockRejectedValue(new Error("Request timed out."))

    const supabase = createSupabaseMock({
      id: "resume-timeout",
      parsing_status: "processing",
      original_file_name: "Jane_Doe.pdf",
    })
    const result = await runResumeParseJob({
      supabase: supabase as never,
      resumeId: "resume-timeout",
      text: "Jane Doe\njane.timeout@example.com\n(303) 555-0199\nDenver, CO 80202",
    })

    expect(result.parsedJson?.email).toBe("jane.timeout@example.com")
    expect(supabase.row.parsed_json).toMatchObject({ email: "jane.timeout@example.com" })
    expect(result.parsingStatus === "completed" || result.parsingStatus === "failed").toBe(true)
    if (result.parsingStatus === "failed") {
      expect(result.parseError).toMatch(/took too long|filled what we could/i)
    }
  })

  it("strips NUL bytes before writing extracted_text and parsed_data", async () => {
    grokParseResumeMock.mockResolvedValue({
      normalized: {
        first_name: "Almog",
        last_name: "Arazi",
        email: "almog@example.com",
        phone: "555-0100",
        address1: "1 Main St",
        address2: "",
        city: "Denver",
        state: "CO",
        zip: "80202",
        job_role: "Engineer",
      },
      preExtracted: { first_name: "Almog\u0000" },
      aiParseMs: 80,
      grokSnippet: "snippet",
      grokSnippetReduced: false,
    })

    const supabase = createSupabaseMock({ id: "resume-nul", parsing_status: "processing" })
    await runResumeParseJob({
      supabase: supabase as never,
      resumeId: "resume-nul",
      text: "Almog\u0000 Arazi resume",
    })

    expect(supabase.row.extracted_text).toBe("Almog Arazi resume")
    expect(JSON.stringify(supabase.row.parsed_data)).not.toContain("\\u0000")
    expect((supabase.row.parsed_data as { text: string }).text).toBe("Almog Arazi resume")
  })
})
