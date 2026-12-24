import { describe, expect, it } from "vitest";
import {
  CLIENT_REQUEST_TABS,
  MOCK_CLIENT_REQUESTS,
  MOCK_CLIENT_REQUEST_CANDIDATES,
  groupRequestsByClientLocation,
  openCandidateCount,
  requestMatchesTab,
} from "./mock-data";

describe("client request mock data", () => {
  const visible = MOCK_CLIENT_REQUESTS.filter((request) => request.status !== "draft");

  it("matches the prototype tab counts and hides drafts from the agency list", () => {
    const counts = Object.fromEntries(
      CLIENT_REQUEST_TABS.map((tab) => [tab.key, visible.filter((request) => requestMatchesTab(request, tab.key)).length])
    );
    expect(counts).toEqual({ src: 0, prog: 2, wait: 3, done: 2, all: 7 });
    expect(visible.some((request) => request.id === "R-2007")).toBe(false);
  });

  it("counts candidates still with the client", () => {
    expect(openCandidateCount(MOCK_CLIENT_REQUEST_CANDIDATES, "R-2001")).toBe(3);
    expect(openCandidateCount(MOCK_CLIENT_REQUEST_CANDIDATES, "R-2004")).toBe(3);
    expect(openCandidateCount(MOCK_CLIENT_REQUEST_CANDIDATES, "R-2002")).toBe(0);
  });

  it("groups visible requests by client then location in seed order", () => {
    const groups = groupRequestsByClientLocation(visible);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.clientName).toBe("Oakridge Regional Health");
    expect(groups[0]?.locations.map((location) => location.locationName)).toEqual([
      "Raleigh Main Campus",
      "Garner Care Center",
    ]);
    expect(groups[0]?.locations[0]?.requests).toHaveLength(4);
    expect(groups[0]?.locations[1]?.requests).toHaveLength(3);
  });
});
