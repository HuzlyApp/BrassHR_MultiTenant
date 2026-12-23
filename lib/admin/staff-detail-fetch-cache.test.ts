import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchStaffDetailJson,
  invalidateStaffDetailCache,
  prefetchStaffDetail,
  prefetchCandidateProfile,
} from "./staff-detail-fetch-cache";

describe("staff detail fetch cache", () => {
  it.each(["/api/admin/worker-profile?workerId=partial", "/api/admin/jobs/partial?view=details"])("does not cache a truncated successful response for %s", async (url) => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected end of JSON input"); }})
      .mockResolvedValueOnce(Response.json({id: "recovered"}));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchStaffDetailJson(url)).rejects.toThrow("Could not read the server response. Please try again.");
    expect((await fetchStaffDetailJson(url)).payload).toEqual({id: "recovered"});
    expect((await fetchStaffDetailJson(url)).payload).toEqual({id: "recovered"});
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retains the HTTP failure status when an error response is not JSON", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Upstream unavailable", {status: 502})));
    expect(await fetchStaffDetailJson("/api/admin/error-page")).toMatchObject({ok: false, status: 502, payload: {}});
  });
  it("does not let an older profile request overwrite refreshed header data", async () => {
    const pending: Array<(response: Response) => void> = [];
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => pending.push(resolve)));
    vi.stubGlobal("fetch", fetchMock);
    const url = "/api/admin/worker-profile?workerId=changed";
    const old = fetchStaffDetailJson(url);
    invalidateStaffDetailCache(url);
    const fresh = fetchStaffDetailJson(url);
    pending[1](Response.json({ status: "Closed Application", phone: "9195550199" }));
    await fresh;
    pending[0](Response.json({ status: "In Process", phone: "old" }));
    await old;
    expect((await fetchStaffDetailJson(url)).payload).toEqual({ status: "Closed Application", phone: "9195550199" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  afterEach(() => {
    invalidateStaffDetailCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("times out stalled response bodies, clears in-flight state and permits a retry", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValueOnce({ ok: true, status: 200, json: () => new Promise(() => {}) }).mockResolvedValueOnce(Response.json({ recovered: true }));
    vi.stubGlobal("fetch", fetch);
    const pending = fetchStaffDetailJson("/api/admin/stalled", { timeoutMs: 100 });
    const failure = expect(pending).rejects.toThrow("took too long");
    await vi.advanceTimersByTimeAsync(100);
    await failure;
    expect((await fetchStaffDetailJson("/api/admin/stalled")).payload).toEqual({ recovered: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("dedupes in-flight requests for the same URL", async () => {
    let resolveFetch: ((value: Response) => void) | undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );
    vi.stubGlobal("fetch", fetchMock);

    const first = fetchStaffDetailJson<{ n: number }>("/api/admin/jobs/1?view=details");
    const second = fetchStaffDetailJson<{ n: number }>("/api/admin/jobs/1?view=details");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch?.(
      new Response(JSON.stringify({ n: 1 }), { status: 200, headers: { "Content-Type": "application/json" } })
    );
    await expect(first).resolves.toEqual({ ok: true, status: 200, payload: { n: 1 } });
    await expect(second).resolves.toEqual({ ok: true, status: 200, payload: { n: 1 } });
  });

  it("returns the cached payload on repeat opens without refetching", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ job: { id: "j1" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    await fetchStaffDetailJson("/api/admin/jobs/j1?view=details");
    await fetchStaffDetailJson("/api/admin/jobs/j1?view=details");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("busts the cache when asked", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ n: 1 }), { status: 200, headers: { "Content-Type": "application/json" } })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ n: 2 }), { status: 200, headers: { "Content-Type": "application/json" } })
      );
    vi.stubGlobal("fetch", fetchMock);

    await fetchStaffDetailJson<{ n: number }>("/api/admin/jobs/j1?view=details");
    const busted = await fetchStaffDetailJson<{ n: number }>("/api/admin/jobs/j1?view=details", {
      bust: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(busted.payload).toEqual({ n: 2 });
  });

  it("does not cache failed responses", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "nope" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ n: 1 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    await fetchStaffDetailJson("/api/admin/jobs/j1?view=details");
    const retry = await fetchStaffDetailJson<{ n: number }>("/api/admin/jobs/j1?view=details");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(retry.payload).toEqual({ n: 1 });
  });

  it("warms the applications projection used by the candidate landing tab", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>().mockResolvedValue(Response.json({ applications: [] }));
    vi.stubGlobal("fetch", fetchMock);
    prefetchCandidateProfile(" w1 ");
    await fetchStaffDetailJson("/api/admin/candidates/w1/profile?view=applications");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/candidates/w1/profile?view=applications");
  });

  it("prefetch populates the cache", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    prefetchStaffDetail("/api/admin/candidates/w1/profile");
    await fetchStaffDetailJson("/api/admin/candidates/w1/profile");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
