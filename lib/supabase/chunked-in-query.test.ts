import { describe, expect, it, vi } from "vitest";
import { queryInChunks } from "./chunked-in-query";

describe("queryInChunks (BUG-533)", () => {
  it("skips null ids instead of calling trim on them", async () => {
    const fetchChunk = vi.fn(async (chunk: string[]) => ({
      data: chunk.map((id) => ({ id })),
      error: null,
    }));

    const result = await queryInChunks(
      [" worker-1 ", null, undefined, "", "worker-1"],
      fetchChunk
    );

    expect(fetchChunk).toHaveBeenCalledOnce();
    expect(fetchChunk).toHaveBeenCalledWith(["worker-1"]);
    expect(result).toEqual({ data: [{ id: "worker-1" }], error: null });
  });
});
