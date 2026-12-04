// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase-env", () => ({ getSupabaseAnonKey: () => "test-anon" }));
import { putResumeToSignedUrl } from "./put-signed-resume";
afterEach(() => vi.unstubAllGlobals());
describe("BUG-514 public DOCX uploads", () => {
  it.each(["", "application/zip", "application/octet-stream"])("normalizes browser MIME %s before Storage validates the upload", async type => {
    let uploaded: File | null = null;
    class XHR {
      upload = {}; status = 200; onload = () => {};
      open() {} setRequestHeader() {}
      send(body: FormData) { uploaded = body.get("") as File; this.onload(); }
    }
    vi.stubGlobal("XMLHttpRequest", XHR);
    await putResumeToSignedUrl("https://storage.example/signed", new File(["docx-content"], "Resume.DOCX", { type }));
    expect(uploaded!.name).toBe("Resume.DOCX");
    expect(uploaded!.type).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(await uploaded!.text()).toBe("docx-content");
  });
});
