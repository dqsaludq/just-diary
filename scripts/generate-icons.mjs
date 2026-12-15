import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createJustDiaryPng(size) {
  const pixels = Buffer.alloc(size * (1 + size * 4));
  const bg = [15, 118, 110, 255]; // #0f766e
  const white = [255, 255, 255, 255];
  const line = [15, 118, 110, 255];

  const bookLeft = Math.round(size * 0.25);
  const bookRight = Math.round(size * 0.75);
  const bookTop = Math.round(size * 0.2);
  const bookBottom = Math.round(size * 0.8);
  const spineX = Math.round(size * 0.34);

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    pixels[rowStart] = 0; // filter type 0

    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      let col = bg;

      const inBook = x >= bookLeft && x <= bookRight && y >= bookTop && y <= bookBottom;
      if (inBook) {
        col = white;
        // Spine divider line
        if (Math.abs(x - spineX) <= Math.max(1, Math.round(size * 0.012))) {
          col = line;
        }
        // Clean horizontal diary lines on right page
        const inTextX = x >= Math.round(size * 0.41) && x <= Math.round(size * 0.67);
        if (
          inTextX &&
          (Math.abs(y - Math.round(size * 0.36)) <= Math.max(1, Math.round(size * 0.015)) ||
            Math.abs(y - Math.round(size * 0.48)) <= Math.max(1, Math.round(size * 0.015)) ||
            Math.abs(y - Math.round(size * 0.6)) <= Math.max(1, Math.round(size * 0.015)))
        ) {
          col = line;
        }
      }

      pixels[idx] = col[0];
      pixels[idx + 1] = col[1];
      pixels[idx + 2] = col[2];
      pixels[idx + 3] = col[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(pixels);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const outDir = path.join(process.cwd(), "public", "icons");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "icon-192.png"), createJustDiaryPng(192));
fs.writeFileSync(path.join(outDir, "icon-512.png"), createJustDiaryPng(512));
console.log("Generated icon-192.png and icon-512.png");
