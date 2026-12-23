import { expect, it } from "vitest";
import { publicConditionalJson } from "./conditional-json";

it("returns 304 for weak or strong matching validators and changes ETag when data changes", async () => {
  const headers = { "Cache-Control": "public, max-age=60", Vary: "Host" };
  const response = publicConditionalJson(
    new Request("https://a.example/api"),
    { name: "A" },
    headers,
  );
  const etag = response.headers.get("ETag")!;
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ name: "A" });
  for (const tag of [etag, etag.replace("W/", ""), `"other", ${etag}`, "*"]) {
    const cached = publicConditionalJson(
      new Request("https://a.example/api", {
        headers: { "If-None-Match": tag },
      }),
      { name: "A" },
      headers,
    );
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe("");
    expect(cached.headers.get("Vary")).toBe("Host");
  }
  expect(
    publicConditionalJson(
      new Request("https://a.example/api"),
      { name: "B" },
      headers,
    ).headers.get("ETag"),
  ).not.toBe(etag);
});
