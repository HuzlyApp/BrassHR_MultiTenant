import { expect, it } from "vitest";
import { detailLoadError } from "./not-found-message";
it.each(["Job", "Client", "Worker", "Candidate"])("normalizes malformed and missing %s records without hiding other errors", entity => {
  expect(detailLoadError(entity, 400, 'Invalid workerId')).toBe(`${entity} not found`);
  expect(detailLoadError(entity, 404, 'No row')).toBe(`${entity} not found`);
  expect(detailLoadError(entity, 403, 'Forbidden')).toBe('Forbidden');
  expect(detailLoadError(entity, 500, 'Service unavailable')).toBe('Service unavailable');
});
