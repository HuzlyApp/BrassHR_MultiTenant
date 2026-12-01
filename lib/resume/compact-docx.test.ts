import { Document, Packer, Paragraph } from "docx";
import { expect, it } from "vitest";
import { extractResumeTextFromUpload } from "@/lib/jobs/match-analysis/extract-resume-text";
import { validateExtractedResumeText } from "./validate-resume-upload";

it("extracts and accepts a real compact DOCX resume with summary and skills", async () => {
  const document = new Document({ sections: [{ children: [
    "Jane Doe", "jane@qa.test", "912-555-0183", "Summary", "RN", "Skills", "Care",
  ].map(text => new Paragraph(text)) }] });
  const buffer = await Packer.toBuffer(document);
  const text = await extractResumeTextFromUpload(buffer, "compact-resume.docx");
  expect(text.length).toBeLessThan(80);
  expect(text).toContain("jane@qa.test");
  expect(validateExtractedResumeText(text)).toBeNull();
});
