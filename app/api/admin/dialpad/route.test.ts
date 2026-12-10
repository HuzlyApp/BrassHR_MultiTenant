import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const requireStaffApiSession = vi.fn();
const enforceRateLimit = vi.fn();
const listDialpadUsers = vi.fn();
const listDialpadCalls = vi.fn();
const initiateDialpadCall = vi.fn();
const resolveTenant = vi.hoisted(() => vi.fn());
const listEvents = vi.hoisted(() => vi.fn());
const transcript = vi.hoisted(() => vi.fn());
const saveEvent = vi.hoisted(() => vi.fn());
const linkPerson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/dialpad/contacts", () => ({
  attachDialpadPeople: async (_tenant: string, events: unknown[]) => events,
  linkDialpadPerson: linkPerson,
  searchDialpadPeople: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({ resolveEffectiveAdminTenantId: resolveTenant }));
vi.mock("@/lib/dialpad/config", () => ({ dialpadConfig: () => ({ apiKey: "test-key", webhookSecret: "secret" }) }));
vi.mock("@/lib/dialpad/events", () => ({ listDialpadEvents: listEvents, saveDialpadEvent: saveEvent }));

vi.mock("@/lib/auth/api-session", () => ({
  requireStaffApiSession: (...args: unknown[]) => requireStaffApiSession(...args),
}));

vi.mock("@/lib/security/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => enforceRateLimit(...args),
}));

vi.mock("@/lib/dialpad/client", () => ({
  DialpadError: class DialpadError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
  listDialpadUsers: (...args: unknown[]) => listDialpadUsers(...args),
  listDialpadCalls: (...args: unknown[]) => listDialpadCalls(...args),
  initiateDialpadCall: (...args: unknown[]) => initiateDialpadCall(...args),
  getDialpadTranscript: transcript,
  parseDialpadCall: () => null,
}));

const auth = {
  userId: "staff-1",
  email: "alex@example.com",
  role: "admin",
  godAdmin: false,
};

const callers = [
  {
    id: "4943251099926528",
    name: "Alex Recruiter",
    emails: ["alex@example.com"],
    phones: ["+14155550100"],
    online: true,
  },
];

describe("/api/admin/dialpad", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    requireStaffApiSession.mockResolvedValue(auth);
    resolveTenant.mockResolvedValue("tenant-a");
    listEvents.mockResolvedValue([]);
    enforceRateLimit.mockResolvedValue(null);
    listDialpadUsers.mockResolvedValue(callers);
    listDialpadCalls.mockResolvedValue([
      {
        id: "6206773687132160",
        direction: "outbound",
        state: "hangup",
        startedAt: "2026-11-06T12:00:00.000Z",
        durationSeconds: 45,
        externalNumber: "+19194519662",
        contactName: null,
        targetName: "ZipStaff Main Ops",
      },
    ]);
    initiateDialpadCall.mockResolvedValue({ callId: "99" });
  });

  it("reads saved history without calling Dialpad", async () => {
    listEvents.mockResolvedValue([{ kind: "call", external_id: "123", payload: { brasshr_call: { id: "123", startedAt: "2026-12-10", externalNumber: "+19194519662" } } }]);
    const { GET } = await import("./route");
    const response = await GET(new NextRequest("http://localhost/api/admin/dialpad"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      configured: true,
      calls: [expect.objectContaining({ externalNumber: "+19194519662" })],
      callsError: null,
    });
    expect(listDialpadUsers).not.toHaveBeenCalled();
    expect(listDialpadCalls).not.toHaveBeenCalled();
  });

  it("persists call history on explicit sync", async () => {
    const { GET } = await import("./route");
    const response = await GET(new NextRequest("http://localhost/api/admin/dialpad?sync=1"));
    expect(response.status).toBe(200);
    expect(saveEvent).toHaveBeenCalledWith("tenant-a", expect.objectContaining({ kind: "call", external_id: "6206773687132160" }));
    expect(listDialpadUsers).not.toHaveBeenCalled();
  });

  it("rejects a contact outside the tenant", async () => {
    linkPerson.mockRejectedValue(new Error("Applicant or worker not found in this company"));
    const { PATCH } = await import("./route");
    const response = await PATCH(new NextRequest("http://localhost/api/admin/dialpad", { method: "PATCH", body: JSON.stringify({ personId: "00000000-0000-0000-0000-000000000001" }) }));
    expect(response.status).toBe(400);
    expect(linkPerson).toHaveBeenCalledWith("tenant-a", "00000000-0000-0000-0000-000000000001");
  });

  it("rings the selected user with an E.164 number", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      new NextRequest("http://localhost/api/admin/dialpad", {
        method: "POST",
        body: JSON.stringify({ phoneNumber: "(415) 555-0134", userId: "4943251099926528" }),
      })
    );
    expect(response.status).toBe(200);
    expect(initiateDialpadCall).toHaveBeenCalledWith("test-key", {
      phoneNumber: "+14155550134",
      userId: "4943251099926528",
    });
  });

  it("rejects a number that cannot be dialed", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      new NextRequest("http://localhost/api/admin/dialpad", {
        method: "POST",
        body: JSON.stringify({ phoneNumber: "555", userId: "4943251099926528" }),
      })
    );
    expect(response.status).toBe(400);
    expect(initiateDialpadCall).not.toHaveBeenCalled();
  });

  it("returns the staff auth response unchanged", async () => {
    const denied = NextResponse.json({ error: "Forbidden" }, { status: 403 });
    requireStaffApiSession.mockResolvedValue(denied);
    const { POST } = await import("./route");
    const response = await POST(new NextRequest("http://localhost/api/admin/dialpad", { method: "POST" }));
    expect(response.status).toBe(403);
  });

  it("rejects unvalidated tenant context before calling Dialpad", async () => {
    resolveTenant.mockResolvedValue(null);
    const { GET } = await import("./route");
    const response = await GET(new NextRequest("http://localhost/api/admin/dialpad"));
    expect(response.status).toBe(403);
    expect(listDialpadUsers).not.toHaveBeenCalled();
  });

  it("does not retrieve an arbitrary call transcript from the company key", async () => {
    const { GET } = await import("./route");
    const response = await GET(new NextRequest("http://localhost/api/admin/dialpad?callId=123&sync=1"));
    expect(response.status).toBe(404);
    expect(listEvents).toHaveBeenCalledWith("tenant-a", "123");
    expect(transcript).not.toHaveBeenCalled();
  });

  it("keeps the captured recap readable when transcript retrieval fails", async () => {
    listEvents.mockResolvedValue([
      { kind: "call", external_id: "123", payload: { state: "call_transcription" } },
      { kind: "call", external_id: "123", payload: { state: "recap_summary", recap_summary: "Discussed availability" } },
    ]);
    transcript.mockRejectedValue(new Error("Permission denied"));
    const { GET } = await import("./route");
    const response = await GET(new NextRequest("http://localhost/api/admin/dialpad?callId=123&sync=1"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      events: expect.arrayContaining([expect.objectContaining({ payload: { state: "recap_summary", recap_summary: "Discussed availability" } })]),
      transcriptError: expect.stringContaining("refresh"),
    });
  });

  it("does not retry missing transcripts just by viewing an AI log", async () => {
    listEvents.mockResolvedValue([{ kind: "call", external_id: "123", payload: { state: "call_transcription" } }]);
    const { GET } = await import("./route");
    expect((await GET(new NextRequest("http://localhost/api/admin/dialpad?callId=123"))).status).toBe(200);
    expect(transcript).not.toHaveBeenCalled();
    expect(listDialpadCalls).not.toHaveBeenCalled();
    expect(listDialpadUsers).not.toHaveBeenCalled();
  });
});
