export interface CompressedImageResult {
  imageBase64: string;
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to decode captured image."));
    img.src = dataUrl;
  });
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

/**
 * Downscales an image (or an optional crop rectangle in source-image coordinates)
 * to at most `maxWidth` pixels wide and encodes as JPEG at `quality`.
 */
export async function compressImageDataUrl(
  sourceDataUrl: string,
  options?: {
    maxWidth?: number;
    quality?: number;
    crop?: { sx: number; sy: number; sw: number; sh: number };
  }
): Promise<CompressedImageResult> {
  const maxWidth = options?.maxWidth ?? 1440;
  const quality = options?.quality ?? 0.75;
  const img = await loadImage(sourceDataUrl);

  const sx = options?.crop ? Math.max(0, Math.round(options.crop.sx)) : 0;
  const sy = options?.crop ? Math.max(0, Math.round(options.crop.sy)) : 0;
  const sw = options?.crop
    ? Math.max(1, Math.min(img.naturalWidth - sx, Math.round(options.crop.sw)))
    : img.naturalWidth;
  const sh = options?.crop
    ? Math.max(1, Math.min(img.naturalHeight - sy, Math.round(options.crop.sh)))
    : img.naturalHeight;

  const scale = sw > maxWidth ? maxWidth / sw : 1;
  const targetWidth = Math.max(1, Math.round(sw * scale));
  const targetHeight = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas context unavailable.");
  }

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);

  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  const commaIdx = dataUrl.indexOf(",");
  const imageBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

  return {
    imageBase64,
    dataUrl,
    width: targetWidth,
    height: targetHeight,
    bytes: estimateBase64Bytes(imageBase64),
  };
}

