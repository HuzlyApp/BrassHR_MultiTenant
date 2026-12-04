import { expect, it } from "vitest";
import { privateFileHeaders } from "./private-file-headers";
it("keeps Unicode filenames safe in headers and prevents header injection", () => {
  const headers = privateFileHeaders('résumé"\r\nX-Evil: yes.pdf', 'application/pdf');
  expect(headers['Content-Disposition']).not.toMatch(/[\r\n]/);
  expect(headers['Content-Disposition']).toContain("filename*=UTF-8''r%C3%A9sum%C3%A9");
  expect(() => new Headers(headers)).not.toThrow();
  expect(headers['X-Content-Type-Options']).toBe('nosniff');
});
it("opens safe previews inline while forcing active HTML content to download", () => {
  expect(privateFileHeaders('resume.pdf', 'application/pdf')['Content-Disposition']).toMatch(/^inline/);
  expect(privateFileHeaders('resume.html', 'text/html')['Content-Disposition']).toMatch(/^attachment/);
  expect(privateFileHeaders('resume.pdf', 'application/pdf', true)['Content-Disposition']).toMatch(/^attachment/);
});
