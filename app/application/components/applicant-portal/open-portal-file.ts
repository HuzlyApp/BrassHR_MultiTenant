/**
 * Opens an applicant portal file via `/api/applicant-portal/files`, which now streams the
 * file bytes through an authenticated route instead of returning a storage signed URL.
 * Fetching with the caller's auth header (re-checked on every request) and opening the
 * resulting blob in a new tab means the link stops working the moment the session ends,
 * unlike a signed storage URL copied into the browser.
 */
export async function openApplicantPortalFile(
  headers: HeadersInit,
  source: string,
  id: string
): Promise<string | null> {
  const res = await fetch(
    `/api/applicant-portal/files?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`,
    { headers, cache: "no-store" }
  );
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    return payload.error || "Could not open file.";
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  window.open(blobUrl, "_blank", "noopener,noreferrer");
  // Give the new tab time to load the blob before releasing the reference.
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  return null;
}
