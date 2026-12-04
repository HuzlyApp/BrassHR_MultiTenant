import { expect, it } from "vitest";
import { parseImportCsv } from "./csv";
it("reads BOM, commas, escaped quotes and multiline resume text", () => {
  expect(parseImportCsv('\uFEFFname,resumeText\r\nCarl,"Nurse, R&D\nHe said ""hello"""\r\n')).toEqual([{ name: 'Carl', resumeText: 'Nurse, R&D\nHe said "hello"' }]);
});
it.each(['a,a\n1,2', 'a,b\n1', 'a\n"unfinished', 'a\n1\n2'])('rejects malformed or oversized batches: %s', text => {
  expect(() => parseImportCsv(text, 1)).toThrow();
});
