/**
 * Browser-side prep before uploading an image: decode, respect EXIF rotation, cap the long side at
 * 2400 px and encode WebP (JPEG if the browser can't). Phone photos (5–12 MB) become ~300–900 KB, well
 * under the ~4.5 MB a Vercel function accepts. The server re-checks and makes the final sizes.
 */
export const MAX_EDGE = 2400;
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "image/heif"];

export class ImagePrepError extends Error {}

export async function prepareImage(file: File): Promise<Blob> {
  if (!ACCEPTED.includes(file.type) && !/\.(jpe?g|png|webp|avif|heic|heif)$/i.test(file.name)) throw new ImagePrepError("errors.imageType");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    // Formats this browser can't decode (e.g. HEIC outside Safari): send as-is if small enough; the server decodes it.
    if (file.size <= MAX_UPLOAD_BYTES) return file;
    throw new ImagePrepError("errors.imageType");
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const encode = (type: string, q: number) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, q));
  let blob = (await encode("image/webp", 0.86)) ?? (await encode("image/jpeg", 0.86));
  if (blob && blob.type !== "image/webp" && blob.type !== "image/jpeg") blob = await encode("image/jpeg", 0.86);
  if (!blob) throw new ImagePrepError("errors.imageType");
  if (blob.size > MAX_UPLOAD_BYTES) blob = (await encode("image/jpeg", 0.72)) ?? blob;
  if (blob.size > MAX_UPLOAD_BYTES) throw new ImagePrepError("errors.imageTooLarge");
  return blob;
}
