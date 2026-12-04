import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "../../proxy";
afterEach(() => vi.unstubAllEnvs());
it.each(["/jobs", "/jobs/public-token"])("enforces the partner policy on the actual %s response", async path => {
  vi.stubEnv("PUBLIC_JOBS_FRAME_ANCESTORS", "*");
  const response = await proxy(new NextRequest(`https://qa.invalid${path}`));
  expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'self';");
  expect(response.headers.get("Content-Security-Policy")).not.toContain("frame-ancestors *");
});
