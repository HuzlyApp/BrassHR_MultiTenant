import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { GET } from "./route";

const session = vi.hoisted(() => vi.fn());
vi.mock("@/lib/applicant-portal/request", () => ({ requireApprovedApplicant: session }));

it("scopes every page and message count to the authenticated tenant and user", async () => {
  const calls: URL[] = [];
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(url);
    if (init?.method === "HEAD")
      return new Response(null, {
        headers: { "content-range": "*/" + (url.searchParams.has("type") ? "3" : "27") },
      });
    return Response.json(Array.from({ length: 21 }, (_, id) => ({ id: String(id) })));
  };
  const supabase = createClient("https://test.invalid", "test-anon", {
    global: { fetch: transport },
    auth: { persistSession: false },
  });
  session.mockResolvedValue({ supabase, applicant: { tenant_id: "company" }, user: { id: "worker" } });
  const response = await GET(
    new NextRequest("https://portal.test/api/applicant-portal/notifications?offset=20&tenant_id=other"),
  );
  const result = await response.json();
  expect(result.notifications).toHaveLength(20);
  expect(result).toMatchObject({ hasMore: true, unreadMessages: 3, unreadNotifications: 27 });
  expect(calls).toHaveLength(3);
  for (const request of calls) {
    expect(request.searchParams.get("tenant_id")).toBe("eq.company");
    expect(request.searchParams.get("user_id")).toBe("eq.worker");
  }
  const list = calls.find((request) => request.searchParams.has("order"))!;
  expect(list.searchParams.get("offset")).toBe("20");
  expect(list.searchParams.get("limit")).toBe("21");
  expect(calls.find((request) => request.searchParams.has("type"))?.searchParams.get("type")).toContain(
    "direct_message",
  );
});
