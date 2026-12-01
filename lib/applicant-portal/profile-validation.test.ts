import { describe, expect, it } from "vitest";
import { validateApplicantProfileInput } from "./profile-validation";
const valid = { first_name: "QA", last_name: "Worker", email: "qa@example.invalid", phone: "(919) 555-0100", address1: "100 Main St", city: "Raleigh", state: "NC", zip: "27601" };
describe("BUG-427 worker profile validation", () => {
  it.each(["abc", "123", "letters9195550100", "123456789012"])("rejects phone %s", phone => {
    expect(validateApplicantProfileInput({ ...valid, phone })).toMatchObject({ ok: false, errors: { phone: expect.any(String) } });
  });
  it.each(["ABCDE", "1", "2760", "276010000"])("rejects ZIP %s", zip => {
    expect(validateApplicantProfileInput({ ...valid, zip })).toMatchObject({ ok: false, errors: { zip: expect.any(String) } });
  });
  it.each(["27601", "27601-1234"])("accepts ZIP %s and a formatted US phone", zip => {
    expect(validateApplicantProfileInput({ ...valid, zip, phone: "+1 (919) 555-0100" }).ok).toBe(true);
  });
  it("rejects an overlong address line 2", () => {
    expect(validateApplicantProfileInput({ ...valid, address2: "x".repeat(300) })).toMatchObject({ ok: false, errors: { address2: expect.any(String) } });
  });
});
