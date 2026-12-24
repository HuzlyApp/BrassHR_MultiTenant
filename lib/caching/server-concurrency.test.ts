import { afterEach, expect, it, vi } from "vitest";
import {
  __setCacheAdapterForTests,
  deleteByPattern,
  deleteCache,
  getCache,
  getOrSetCache,
  getCacheMetrics,
  setCache,
} from "@/lib/cache";

afterEach(() => {
  __setCacheAdapterForTests(undefined);
  vi.restoreAllMocks();
});

it("coalesces a concurrent burst including cache reads", async () => {
  const read = vi.fn(async () => null);
  __setCacheAdapterForTests({
    get: read,
    set: async () => {},
    delete: async () => {},
  });
  const load = vi.fn(async () => ({ count: 1 }));
  await Promise.all(
    Array.from({ length: 50 }, () => getOrSetCache("burst", load)),
  );
  expect(load).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(1);
});

it.each(["key", "pattern"])(
  "does not repopulate an invalidated %s from an old in-flight loader",
  async (kind) => {
    __setCacheAdapterForTests(null);
    let finish!: (value: number) => void;
    const started = vi.fn();
    const old = getOrSetCache(`race:${kind}`, () => {
      started();
      return new Promise<number>((resolve) => {
        finish = resolve;
      });
    });
    await vi.waitFor(() => expect(started).toHaveBeenCalled());
    if (kind === "key") await deleteCache(`race:${kind}`);
    else await deleteByPattern("race:*");
    const fresh = await getOrSetCache(`race:${kind}`, async () => 2);
    finish(1);
    await old;
    expect(fresh).toBe(2);
    expect(await getCache(`race:${kind}`)).toBe(2);
  },
);

it("uses Redis as the shared authority instead of a stale local mirror", async () => {
  const entries = new Map<string, string>();
  __setCacheAdapterForTests({
    get: async (key) => entries.get(key) ?? null,
    set: async (key, value) => {
      entries.set(key, value);
    },
    delete: async (key) => {
      entries.delete(key);
    },
  });
  await setCache("shared-authority", { value: 1 });
  entries.delete("shared-authority"); // A mutation invalidated this key on another replica.
  expect(await getCache("shared-authority")).toBeNull();
});

it("bounds fallback memory and rejects invalid TTLs", async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  __setCacheAdapterForTests(null);
  await Promise.all(
    Array.from({ length: 510 }, (_, i) => setCache(`capacity:${i}`, i)),
  );
  expect(getCacheMetrics().memoryEntries).toBeLessThanOrEqual(500);
  expect(await setCache("invalid-ttl", 1, 0)).toBe(false);
  expect(await setCache("invalid-ttl", 1, Infinity)).toBe(false);
  await deleteByPattern("capacity:*");
});
