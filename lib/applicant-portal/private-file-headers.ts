/** Apply private-file headers to the bytes, rather than only a redirect response. */
export function privateFileHeaders(fileName: string, contentType: string | null, download = false): Record<string, string> {
  const name = fileName.replace(/[\r\n]/g, "").trim() || "document";
  const ascii = name.replace(/[^\x20-\x7E]|["\\]/g, "_");
  const type = contentType || "application/octet-stream";
  const inline = !download && /^(application\/pdf|image\/(png|jpeg|gif|webp))$/i.test(type);
  return {
    "Content-Type": type,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}
