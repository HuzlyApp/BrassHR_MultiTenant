import type { FirmaTemplate } from "@/lib/firma/types";

/** Refresh Firma signed document URLs before they expire in the embed editor. */
export const FIRMA_DOCUMENT_URL_REFRESH_BUFFER_MS = 5 * 60 * 1000;

export function isFirmaDocumentUrlStale(
  firmaTemplate: Pick<FirmaTemplate, "document_url" | "document_url_expires_at">,
  nowMs = Date.now()
): boolean {
  if (!firmaTemplate.document_url) return true;

  const expiresAt = firmaTemplate.document_url_expires_at;
  if (!expiresAt) return false;

  const expiresMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiresMs)) return true;

  return expiresMs <= nowMs + FIRMA_DOCUMENT_URL_REFRESH_BUFFER_MS;
}

/** Stored signing downloads may contain a short-lived Supabase JWT. This only
 * reads expiry to decide whether to ask Firma for a fresh URL; it grants no access. */
export function isFirmaSigningDownloadUrlStale(url: string | null | undefined, nowMs = Date.now()): boolean {
  if (!url?.trim()) return true;
  try {
    const parsed = new URL(url);
    const token = parsed.searchParams.get("token");
    if (!token) return false;
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
    return typeof payload.exp !== "number" || !Number.isFinite(payload.exp) ||
      payload.exp * 1000 <= nowMs + FIRMA_DOCUMENT_URL_REFRESH_BUFFER_MS;
  } catch {
    return true;
  }
}

export async function resolveFirmaSigningDownloadUrl(
  storedUrls: Array<string | null | undefined>,
  refresh: (() => Promise<string | null>) | null,
  nowMs = Date.now()
): Promise<string | null> {
  const usable = storedUrls.find((url) => !isFirmaSigningDownloadUrlStale(url, nowMs));
  if (usable) return usable;
  if (!refresh) return null;
  try {
    const fresh = await refresh();
    return isFirmaSigningDownloadUrlStale(fresh, nowMs) ? null : fresh;
  } catch {
    return null;
  }
}
