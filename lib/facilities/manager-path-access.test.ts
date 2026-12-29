import { describe, expect, it } from "vitest";
import { facilityManagerPathAllows } from "./manager-path-access";
import { facilityAccessSchema } from "./access-input";

describe("facility manager boundary", () => {
  it.each(["client_portal","client_admin","facility_manager"])("admits only the narrow Time pages and routes for %s",role=>{
    for(const view of ["clock-ins","timesheets","approvals"]){
      expect(facilityManagerPathAllows(`/admin_recruiter/clients/portal/${view}`,"GET",role)).toBe(true);
      expect(facilityManagerPathAllows(`/api/admin/facility-portal/time/${view}`,"GET",role)).toBe(true);
      expect(facilityManagerPathAllows(`/api/admin/facility-portal/time/${view}`,"DELETE",role)).toBe(false);
    }
    const review="/api/admin/facility-portal/time/timesheets/11111111-1111-4111-8111-111111111111/approve";
    expect(facilityManagerPathAllows(review,"POST",role)).toBe(role !== "client_portal");
    expect(facilityManagerPathAllows(review+"/extra","POST",role)).toBe(false);
    expect(facilityManagerPathAllows("/api/v1/timesheets","GET",role)).toBe(false);
    expect(facilityManagerPathAllows("/api/admin/applicant-attendance","GET",role)).toBe(false);
    expect(facilityManagerPathAllows("/api/v1/clock-events","POST",role)).toBe(false);
  });
  it("only admits exact portal endpoints and required landing pages", () => {
    expect(facilityManagerPathAllows("/api/admin/facility-portal?facilityId=a", "GET")).toBe(true);
    expect(facilityManagerPathAllows("/api/admin/facility-portal", "DELETE")).toBe(true);
    expect(facilityManagerPathAllows("/api/admin/facility-portal/export", "GET")).toBe(false);
    expect(facilityManagerPathAllows("/api/admin/facility-portal", "PATCH")).toBe(false);
    expect(facilityManagerPathAllows("/api/admin/access", "POST")).toBe(false);
    expect(facilityManagerPathAllows("/api/admin/header-search", "GET")).toBe(false);
    const person = "/api/admin/facility-portal/people/applicant/11111111-1111-4111-8111-111111111111";
    expect(facilityManagerPathAllows(person, "GET")).toBe(true);
    expect(facilityManagerPathAllows(person, "PATCH")).toBe(false);
    expect(facilityManagerPathAllows(`${person}/edit`, "GET")).toBe(false);
    expect(facilityManagerPathAllows(person.replace("applicant", "admin"), "GET")).toBe(false);
  });
  it("allows only the read-only sign-in completion check", () => {
    expect(facilityManagerPathAllows("/api/auth/recruiter-onboarding-status?tenant=zippycorp", "GET")).toBe(true);
    expect(facilityManagerPathAllows("/api/auth/recruiter-onboarding-status", "POST")).toBe(false);
    expect(facilityManagerPathAllows("/api/auth/recruiter-onboarding-status/extra", "GET")).toBe(false);
  });
  it("rejects duplicate and malformed grants and defaults to read only", () => {
    const facilityId = "11111111-1111-4111-8111-111111111111";
    const input = { clientId: facilityId, facilities: [{ facilityId }] };
    expect(facilityAccessSchema.parse(input).facilities[0].canManageAssignments).toBe(false);
    expect(facilityAccessSchema.safeParse({ ...input, facilities: [input.facilities[0], input.facilities[0]] }).success).toBe(false);
    expect(facilityAccessSchema.safeParse({ ...input, clientId: "bad" }).success).toBe(false);
    expect(facilityAccessSchema.safeParse({ ...input, facilities: [] }).success).toBe(true);
  });
});

it("admits only read-only person profiles for Client logins", () => {
  expect(facilityManagerPathAllows("/api/admin/facility-portal/people/applicant/11111111-1111-4111-8111-111111111111", "GET", "client_portal")).toBe(true);
});

it("admits dedicated client-portal scheduling endpoints for allowed methods only", () => {
  expect(facilityManagerPathAllows("/api/client-portal/schedule", "GET", "client_admin")).toBe(true);
  expect(facilityManagerPathAllows("/api/client-portal/schedule", "POST", "client_admin")).toBe(false);
  expect(facilityManagerPathAllows("/api/client-portal/shifts", "POST", "client_admin")).toBe(true);
  expect(facilityManagerPathAllows("/api/client-portal/shifts", "PATCH", "client_admin")).toBe(true);
  expect(facilityManagerPathAllows("/api/client-portal/shifts", "DELETE", "client_admin")).toBe(false);
  expect(facilityManagerPathAllows("/api/client-portal/approvals", "GET", "client_admin")).toBe(true);
  expect(facilityManagerPathAllows("/api/client-portal/approvals", "POST", "client_admin")).toBe(true);
  expect(facilityManagerPathAllows("/api/client-portal/flags", "POST", "client_admin")).toBe(true);
  expect(facilityManagerPathAllows("/api/client-portal/flags", "GET", "client_admin")).toBe(false);
});

it.each(["POST", "PUT", "DELETE"])("denies client mutation using %s", method => {
  expect(facilityManagerPathAllows("/api/admin/facility-portal", method, "client_portal")).toBe(false);
  expect(facilityManagerPathAllows("/api/admin/facility-portal/people/applicant/11111111-1111-4111-8111-111111111111", method, "client_portal")).toBe(false);
});
