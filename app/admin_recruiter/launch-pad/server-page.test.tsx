import { beforeEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
const mocks = vi.hoisted(() => ({ context: vi.fn(), progress: vi.fn(), interests: vi.fn() }));
vi.mock("@/lib/launch-pad/server", () => ({ requireLaunchPadContext: mocks.context, loadLaunchPadProgress: mocks.progress, loadLaunchPadInterests: mocks.interests }));
vi.mock("./LaunchPadClient", () => ({ default: () => null }));
import Page from "./page";
beforeEach(() => { vi.resetAllMocks(); mocks.context.mockResolvedValue({ tenantId: "tenant-a" }); mocks.progress.mockResolvedValue({ logo: true }); mocks.interests.mockResolvedValue({ keys: [], skipped: true, answeredAt: "2026-12-16" }); });
it("starts both tenant-scoped reads before either resolves", async () => {
  let finish!: (value: unknown) => void;
  mocks.progress.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const pending = Page();
  await vi.waitFor(() => expect(mocks.interests).toHaveBeenCalledWith({ tenantId: "tenant-a" }));
  finish({ logo: true });
  const element = await pending;
  expect(element.props.initialData).toMatchObject({ tenantId: "tenant-a", progress: { logo: true } });
});
it("does not read setup data after admin access is denied", async () => {
  mocks.context.mockResolvedValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
  expect((await Page()).props.initialData).toBeNull();
  expect(mocks.progress).not.toHaveBeenCalled(); expect(mocks.interests).not.toHaveBeenCalled();
});
it("keeps the client retry path when either server read fails", async () => {
  mocks.interests.mockRejectedValue(new Error("Unavailable"));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect((await Page()).props.initialData).toBeNull();
  warn.mockRestore();
});
