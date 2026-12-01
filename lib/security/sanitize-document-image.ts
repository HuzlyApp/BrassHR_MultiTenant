import "server-only";
import sharp from "sharp";

/** Remove EXIF/GPS/XMP before private document images enter storage. */
export async function sanitizeDocumentImage(name: string, bytes: Buffer): Promise<Buffer> {
  if (!/\.(jpe?g|png|webp)$/i.test(name)) return bytes;
  // Sharp drops metadata by default; rotate applies EXIF orientation first.
  return sharp(bytes, {limitInputPixels: 40_000_000}).rotate().toBuffer();
}
