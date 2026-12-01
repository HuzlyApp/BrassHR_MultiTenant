import { expect, it } from "vitest";
import sharp from "sharp";
import { sanitizeDocumentImage } from "./sanitize-document-image";
it("strips embedded EXIF and GPS metadata while preserving displayed orientation", async () => {
  const input = await sharp({create: {width: 12, height: 8, channels: 3, background: "red"}}).jpeg()
    .withMetadata({orientation: 6}).withExifMerge({IFD0: {Artist: "private camera owner"}, IFD3: {GPSLatitudeRef: "N", GPSLatitude: "35/1 0/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "79/1 0/1 0/1"}}).toBuffer();
  expect((await sharp(input).metadata()).exif).toBeDefined();
  const output = await sanitizeDocumentImage("license.jpg", input);
  const metadata = await sharp(output).metadata();
  expect(metadata).toMatchObject({width: 8, height: 12, format: "jpeg"});
  expect(metadata.exif).toBeUndefined(); expect(metadata.xmp).toBeUndefined(); expect(metadata.orientation).toBeUndefined();
});
it.each(["png", "webp"])("strips metadata and keeps the %s format", async format => {
  const input = await sharp({create: {width: 8, height: 8, channels: 4, background: "transparent"}}).toFormat(format as "png" | "webp").withMetadata().toBuffer();
  const result = await sharp(await sanitizeDocumentImage(`proof.${format}`, input)).metadata();
  expect(result.format).toBe(format); expect(result.exif).toBeUndefined(); expect(result.hasAlpha).toBe(true);
});
it("leaves document bytes intact", async () => {
  const pdf = Buffer.from("%PDF-1.7"); expect(await sanitizeDocumentImage("proof.pdf", pdf)).toBe(pdf);
});
