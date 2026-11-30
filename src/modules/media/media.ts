/**
 * Media module: images in the public "media" bucket, stored under
 * <business_id>/<outlet_id>/<file>. Shared by menu photos and branding.
 */
export const MEDIA_BUCKET = "media";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const FILE = "[A-Za-z0-9_-]{1,80}\\.(?:jpg|jpeg|png|webp)";

/** True when `path` is a media file inside this business + outlet folder (same rule as the DB policy). */
export function isMediaPathFor(path: string, businessId: string, outletId: string): boolean {
  return new RegExp(`^${UUID}/${UUID}/${FILE}$`).test(path) && path.startsWith(`${businessId}/${outletId}/`);
}

export function newMediaPath(businessId: string, outletId: string, prefix: string, ext: "webp" | "jpg" | "png"): string {
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  return `${businessId}/${outletId}/${prefix.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40)}-${id}.${ext}`;
}

/** Public URL of a media file (null-safe). */
export function mediaUrl(path: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!path) return null;
  // Pictures shipped with the app (e.g. the demo cafe's /demo/latte.jpg).
  if (/^\/demo\/[A-Za-z0-9_-]{1,80}\.(?:jpg|png|webp)$/.test(path)) return path;
  if (!base) return null;
  return `${base}/storage/v1/object/public/${MEDIA_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
