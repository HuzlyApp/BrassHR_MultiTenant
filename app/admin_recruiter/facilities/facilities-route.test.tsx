import { beforeEach, expect, it, vi } from "vitest";
import FacilitiesPage from "./page";
import FacilitiesPageClient from "./FacilitiesPageClient";
import FacilityManagerFacilities from "./FacilityManagerFacilities";
const state = vi.hoisted(() => ({ role: "facility_manager", godAdmin: false }));
vi.mock("@/lib/auth/cached-staff-auth", () => ({ getCachedStaffApiSession: async () => state }));
vi.mock("./FacilitiesPageClient", () => ({ default: () => null }));
vi.mock("./FacilityManagerFacilities", () => ({ default: () => null }));
beforeEach(() => { state.role = "facility_manager"; state.godAdmin = false; });
it("uses the scoped manager view at the existing Facilities route", async () => {
  expect((await FacilitiesPage()).type).toBe(FacilityManagerFacilities);
});
it("preserves the staff Facilities screen", async () => {
  state.role = "admin";
  expect((await FacilitiesPage()).type).toBe(FacilitiesPageClient);
});
it("preserves god admin facilities controls", async () => {
  state.godAdmin = true;
  expect((await FacilitiesPage()).type).toBe(FacilitiesPageClient);
});

it("uses only facility details for a Client login", async () => {
  state.role = "client_portal";
  const page = await FacilitiesPage();
  expect(page.type).toBe(FacilityManagerFacilities);
  expect(page.props.clientOnly).toBe(true);
});
