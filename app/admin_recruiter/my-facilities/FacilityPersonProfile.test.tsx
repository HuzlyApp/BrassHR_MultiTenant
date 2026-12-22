// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import FacilityPersonProfile from "./FacilityPersonProfile";
import type { RosterPerson } from "@/lib/facilities/workspace-types";

const fetchMock = vi.fn();
const person = { id: "assignment", person_id: "person", kind: "applicant", facility_id: "facility" } as RosterPerson;
beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({
    profile: { first_name: "Assigned", last_name: "Person", email: "person@example.com" },
    files: [{ id: "resume:one", name: "Resume.pdf", kind: "resume" }, { id: "portal:two", name: "License.pdf", kind: "document" }],
  }) });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("shows only three read-only tabs with facility-authorized file links", async () => {
  const onClose = vi.fn();
  render(<FacilityPersonProfile person={person} onClose={onClose} />);
  await screen.findByText("person@example.com");
  expect(screen.getAllByRole("tab").map(t => t.textContent)).toEqual(["Main Profile", "Resume", "Documents"]);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Resume" }));
  expect(await screen.findByRole("link", { name: "View Resume.pdf" })).toHaveAttribute("href", "/api/admin/facility-portal/people/applicant/person?facilityId=facility&file=resume%3Aone");
  expect(screen.queryByText("License.pdf")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Documents" }));
  expect(await screen.findByRole("link", { name: "View License.pdf" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Back to list" }));
  expect(onClose).toHaveBeenCalledOnce();
});

it("requests only the selected person section and reauthorizes tab changes", async () => {
  render(<FacilityPersonProfile person={person} onClose={() => {}} />);
  await screen.findByText("person@example.com");
  expect(fetchMock.mock.calls[0][0]).toContain("personView=profile");
  fireEvent.click(screen.getByRole("tab", { name: "Resume" }));
  await screen.findByRole("link", { name: "View Resume.pdf" });
  expect(fetchMock.mock.calls[1][0]).toContain("personView=resume");
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
});

it("clears the profile and file links when access is revoked", async () => {
  render(<FacilityPersonProfile person={person} onClose={() => {}} />);
  await screen.findByText("person@example.com");
  fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Facility access denied" }) });
  fireEvent(window, new Event("focus"));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Facility access denied"));
  expect(screen.queryByText("person@example.com")).not.toBeInTheDocument();
  expect(screen.queryByRole("tab")).not.toBeInTheDocument();
});
