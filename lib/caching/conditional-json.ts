import "server-only";
import { createHash } from "node:crypto";

/** Only for explicitly public, non-personalized representations. Never use for errors. */
export function publicConditionalJson(
  request: Request,
  value: unknown,
  headers: HeadersInit,
): Response {
  const body = JSON.stringify(value);
  const etag = `W/"${createHash("sha256").update(body).digest("hex")}"`;
  const responseHeaders = new Headers(headers);
  responseHeaders.set("ETag", etag);
  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  const validators = request.headers
    .get("if-none-match")
    ?.split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""));
  const matches = validators?.some(
    (tag) => tag === "*" || tag === etag.replace(/^W\//, ""),
  );
  return new Response(matches ? null : body, {
    status: matches ? 304 : 200,
    headers: responseHeaders,
  });
}
