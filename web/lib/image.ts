// Event photos: shrunk in the browser before upload so they stay under the
// API's 1 MB limit and load fast on phones at the door.
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_SIDE = 1600;

/** A picture ready to upload, plus a data URL to preview it. */
export interface Photo {
  contentType: "image/jpeg";
  data: string;
  preview: string;
}

/** Problem with the chosen file, or null if it can be used. */
export function photoProblem(file: { type: string; size: number }): string | null {
  if (!PHOTO_TYPES.includes(file.type)) return "Choose a JPEG, PNG or WebP photo.";
  if (file.size > 20_000_000) return "That photo is too big. Choose one under 20 MB.";
  return null;
}

/** Size that fits inside MAX_SIDE × MAX_SIDE, keeping the aspect ratio. */
export function fitSize(w: number, h: number, max = MAX_SIDE): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

/** Re-encodes the photo as JPEG (≤ 1 MB) and returns its base64. */
export async function shrinkPhoto(file: File): Promise<Photo> {
  const bitmap = await createImageBitmap(file);
  const { w, h } = fitSize(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  for (const q of [0.85, 0.75, 0.6, 0.45]) {
    const url = canvas.toDataURL("image/jpeg", q);
    const data = url.slice(url.indexOf(",") + 1);
    if ((data.length * 3) / 4 <= 950_000) return { contentType: "image/jpeg", data, preview: url };
  }
  throw new Error("Couldn't make that photo small enough. Try another one.");
}
