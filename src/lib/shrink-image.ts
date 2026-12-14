/**
 * Browser-only: downscale and re-encode an image before upload, so a full-size phone or camera
 * photo fits under the server's byte limit. Images that are already small enough are returned
 * untouched, so a carefully exported banner keeps its exact bytes.
 */
export async function shrinkImage(
  file: File,
  { maxWidth, maxBytes, quality = 0.85 }: { maxWidth: number; maxBytes: number; quality?: number },
): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    // Applies EXIF orientation (imageOrientation defaults to "from-image").
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`"${file.name}" couldn't be read as an image. It may be corrupt; try exporting it again.`);
  }

  try {
    if (file.size <= maxBytes && bitmap.width <= maxWidth) return file;

    const scale = Math.min(1, maxWidth / bitmap.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser couldn't resize the image. Resize it to about 1500 px wide and try again.");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    // WebP keeps transparency and is smallest; browsers that can't encode it return PNG instead,
    // in which case fall back to JPEG.
    let blob = await toBlob(canvas, "image/webp", quality);
    if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", quality);
    if (!blob) throw new Error("Your browser couldn't resize the image. Resize it to about 1500 px wide and try again.");

    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.${ext}`, { type: blob.type });
  } finally {
    bitmap.close();
  }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
