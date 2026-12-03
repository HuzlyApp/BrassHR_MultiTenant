import { expect, it } from "vitest";
import { saveRecruiterTemplateSchema } from "./validation";
import { handleRecruiterTemplateRouteError } from "./api-helpers";
it.each(["<b>Agreement</b>", "<script>alert(1)</script>", "<img src=x onerror=alert(1)>"])("rejects markup in template name %s with an actionable API error", async (name) => {
  const result = saveRecruiterTemplateSchema.shape.name.safeParse(name);
  if (result.success) throw new Error("Expected validation failure");
  const response = handleRecruiterTemplateRouteError(result.error);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({error: "Template name must be plain text without HTML tags."});
});
it.each(["R&D Agreement", "Nexus – W2", "Pay < 100 > 50"])("preserves plain text name %s", (name) => {
  expect(saveRecruiterTemplateSchema.shape.name.parse(name)).toBe(name);
});
it("returns an actionable name limit in the API error even when clients only display error", async () => {
  const result = saveRecruiterTemplateSchema.shape.name.safeParse("x".repeat(308));
  expect(result.success).toBe(false);
  if (result.success) throw new Error("Expected validation failure");
  const response = handleRecruiterTemplateRouteError(result.error);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({error: "Template name must be 200 characters or fewer.", code: "VALIDATION_ERROR"});
  expect(saveRecruiterTemplateSchema.shape.name.safeParse("x".repeat(200)).success).toBe(true);
});
