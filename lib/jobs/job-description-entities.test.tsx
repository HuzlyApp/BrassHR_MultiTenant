// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { JobDescriptionEditor, JobDescriptionHtml as ReviewDescription, jobDescriptionPlainText as editorText } from "@/app/admin_recruiter/jobs/JobDescriptionEditor";
import { JobDescriptionHtml, formatStoredJobDescriptionHtml, jobDescriptionPlainText } from "./job-description-html";
import { normalizeJobDescriptionInput } from "./generate-job-description/sanitize-html";
import { formatPublicJobDescriptionHtml } from "./public-jobs-board";

const descriptions = [
  "R&D", "R&amp;D", "R&amp;amp;D", "R&amp;amp;amp;D",
  "<p>R&amp;D</p>", "<p>R&amp;amp;D</p>",
  "R&#38;D", "R&#x26;D", "<p>R&amp;#38;D</p>",
];

describe("BUG-213 description paths", () => {
  it.each(descriptions)("renders %s consistently through save, edit, review and public display", (input) => {
    const saved = normalizeJobDescriptionInput(input)!;
    expect(saved).toBe("<p>R&amp;D</p>");
    expect(normalizeJobDescriptionInput(saved)).toBe(saved);
    expect(jobDescriptionPlainText(input)).toBe("R&D");
    expect(editorText(input)).toBe("R&D");
    for (const html of [input, saved, formatStoredJobDescriptionHtml(input), formatPublicJobDescriptionHtml(input, false)]) {
      for (const Component of [JobDescriptionHtml, ReviewDescription]) {
        const view = render(<Component html={html} />);
        expect(view.container.textContent).toBe("R&D");
        view.unmount();
      }
    }
    const change = vi.fn();
    const editor = render(<JobDescriptionEditor value={input} onChange={change} />);
    const editable = editor.container.querySelector('[contenteditable="true"]')!;
    expect(editable.textContent).toBe("R&D");
    fireEvent.input(editable);
    expect(change).toHaveBeenLastCalledWith(saved);
    editor.unmount();
  });

  it.each(["&nbsp;Care &amp; support", "<p>&amp;nbsp;Care &amp;amp; support</p>"])("removes legacy nonbreaking-space entities: %s", (input) => {
    const html = formatStoredJobDescriptionHtml(input);
    const view = render(<ReviewDescription html={html} />);
    expect(view.container.textContent?.trim()).toBe("Care & support");
    expect(jobDescriptionPlainText(input)).toBe("Care & support");
  });

  it("keeps encoded markup inert and removes active script and event attributes", () => {
    for (const input of [
      '&amp;lt;img src=x onerror=alert(1)&amp;gt; R&amp;amp;D',
      '<p onclick="alert(1)">R&amp;amp;D</p><script>alert(1)</script>',
    ]) {
      const view = render(<JobDescriptionHtml html={formatStoredJobDescriptionHtml(input)} />);
      expect(view.container.querySelector("script,img,[onclick],[onerror]")).toBeNull();
      expect(view.container.textContent).toContain("R&D");
      view.unmount();
    }
  });
});
