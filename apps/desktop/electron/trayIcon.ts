import { nativeImage } from "electron";
import zlib from "node:zlib";

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Generates a crisp 18x18 monochrome template PNG (a hollow ring with center dot)
 * for the macOS menu bar / system tray without external asset files.
 */
export function createContextaTrayIcon(): Electron.NativeImage {
  const size = 18;
  const rows: Buffer[] = [];
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    row[0] = 0; // PNG filter type 0
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      let alpha = 0;
      // Outer ring (radius ~6.4, thickness ~1.6) + center dot (radius ~2.1)
      if ((dist >= 4.9 && dist <= 7.1) || dist <= 2.2) {
        alpha = 255;
      }
      const offset = 1 + x * 4;
      row[offset] = 0;
      row[offset + 1] = 0;
      row[offset + 2] = 0;
      row[offset + 3] = alpha;
    }
    rows.push(row);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(Buffer.concat(rows));
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);

  const img = nativeImage.createFromBuffer(png);
  if (process.platform === "darwin") {
    img.setTemplateImage(true);
  }
  return img;
}

