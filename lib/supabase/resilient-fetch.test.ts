import { afterEach, describe, expect, it, vi } from "vitest";
import { createResilientFetch } from "./resilient-fetch";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Supabase fetch cancellation and retries", () => {
  it("shares one latency budget across attempts instead of restarting the timeout", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockImplementationOnce(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); throw new TypeError("fetch failed"); })
      .mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    const pending = createResilientFetch({ timeoutMs: 100 })("https://db.test/rest/v1/jobs");
    const rejected = expect(pending).rejects.toThrow("fetch failed");
    await vi.advanceTimersByTimeAsync(500); await rejected;
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("retries transient read failures", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetch);
    const pending = createResilientFetch()("https://db.test/rest/v1/jobs");
    await vi.advanceTimersByTimeAsync(400);
    expect((await pending).ok).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(["POST", "PATCH", "DELETE", "PUT"])("never replays an uncertain %s write", async (method) => {
    const fetch = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", fetch);
    await expect(createResilientFetch()("https://db.test/rest/v1/jobs", { method }))
      .rejects.toThrow("fetch failed");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("respects the method on Request inputs", async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", fetch);
    await expect(createResilientFetch()(new Request("https://db.test/rest/v1/jobs", { method: "POST" })))
      .rejects.toThrow("fetch failed");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each(["caller", "deadline"])("does not retry %s cancellation", async (reason) => {
    const fetch = vi.fn((_input, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    vi.stubGlobal("fetch", fetch);
    const controller = new AbortController();
    const pending = createResilientFetch({ timeoutMs: 20 })("https://db.test/rest/v1/jobs", { signal: controller.signal });
    const rejected = expect(pending).rejects.toThrow("Aborted");
    if (reason === "caller") controller.abort();
    await rejected;
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the deadline active for a stalled response body after headers arrive", async () => {
    const fetch = vi.fn(async (_input, init: RequestInit) => new Response(new ReadableStream({
      start(stream) {
        init.signal!.addEventListener("abort", () => stream.error(new DOMException("Aborted", "AbortError")), {once:true});
      },
    })));
    vi.stubGlobal("fetch", fetch);
    const response = await createResilientFetch({timeoutMs:20})("https://db.test/rest/v1/jobs");
    await expect(response.json()).rejects.toThrow("Aborted");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
