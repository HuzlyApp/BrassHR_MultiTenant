// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ResourceNotFound } from "./ResourceNotFound";
it.each([["Job", "/admin_recruiter/jobs", "Jobs"], ["Client", "/admin_recruiter/clients", "Clients"], ["Worker", "/admin_recruiter/workers", "Workers"]])("uses a consistent safe missing-record pattern for %s", (resource, href, listLabel) => {
  render(<ResourceNotFound resource={resource} href={href} listLabel={listLabel} />);
  expect(screen.getByRole("heading", { name: `${resource} not found` })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: `Back to ${listLabel}` })).toHaveAttribute("href", href);
});
