import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMock = vi.fn();

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: sendMock };
    constructor(_apiKey: string) {}
  },
}));

vi.mock("@/lib/communication/env", () => ({
  requireResendConfig: () => ({
    apiKey: "re_test",
    fromHeader: "Brass HR <notifications@brasshr.com>",
    replyTo: "support@brasshr.com",
  }),
}));

import { sendCandidateEmail } from "@/lib/communication/send-candidate-email";

describe("sendCandidateEmail", () => {
  it("keeps thrown transport errors private and reports actionable retry guidance", async () => {
    sendMock.mockRejectedValue(new Error("provider internal token and connection details"));
    const result = await sendCandidateEmail({ to: "qa@brasshr.com", subject: "QA", body: "QA message" });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Check the recipient address") });
    expect(JSON.stringify(result)).not.toContain("internal token");
  });
  it("rejects a reserved test recipient before calling the provider", async () => {
    const result = await sendCandidateEmail({ to: "qa@example.com", subject: "QA", body: "QA message" });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("real inbox you control") });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("returns actionable feedback without exposing raw provider errors", async () => {
    sendMock.mockResolvedValue({ data: null, error: { name: "validation_error", message: "Provider internals" } });
    const result = await sendCandidateEmail({ to: "qa@brasshr.com", subject: "QA", body: "QA message" });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Check the recipient address") });
    expect(JSON.stringify(result)).not.toContain("Provider internals");
  });
  beforeEach(() => {
    vi.clearAllMocks();
    sendMock.mockResolvedValue({ data: { id: "msg-1" }, error: null });
  });

  it("delivers to migrated @brasshr.com address", async () => {
    const result = await sendCandidateEmail({
      to: "john@brasshr.com",
      subject: "Welcome",
      body: "Hello John",
    });

    expect(result).toEqual({ ok: true, messageId: "msg-1" });
    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "john@brasshr.com",
        from: "Brass HR <notifications@brasshr.com>",
        subject: "Welcome",
      })
    );
  });

  it("does not alter unrelated recipient domains", async () => {
    await sendCandidateEmail({
      to: "jane@gmail.com",
      subject: "Hello",
      body: "Hi",
    });

    expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ to: "jane@gmail.com" }));
  });
});
