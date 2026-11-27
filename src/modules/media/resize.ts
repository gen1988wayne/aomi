"use client";
/**
 * Shrink a photo in the browser before upload (phones take 4000px photos;
 * the menu needs ~800px). Returns WebP, or JPEG where WebP encoding isn't supported.
 */
export async function resizeImage(file: File, maxSide: number, quality = 0.8): Promise<{ blob: Blob; ext: "webp" | "jpg" | "png"; type: string }> {
  if (!file.type.startsWith("image/")) throw new Error("notImage");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("unreadable");
  });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const toBlob = (type: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, quality));
  const webp = await toBlob("image/webp");
  if (webp && webp.type === "image/webp") return { blob: webp, ext: "webp", type: "image/webp" };
  const jpg = await toBlob("image/jpeg");
  if (!jpg) throw new Error("unreadable");
  return { blob: jpg, ext: "jpg", type: "image/jpeg" };
}
