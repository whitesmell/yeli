import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { createDocumentPayload } from "../../src/document/model.ts";
import { createSavedArtifact } from "../../src/format/save.ts";

// A deterministic raster chart with no font, canvas or external image dependency.
function chunk(type, bytes) {
  const out = Buffer.alloc(bytes.length + 12);
  out.writeUInt32BE(bytes.length);
  out.write(type, 4);
  bytes.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
  return out;
}
export function chartAsset(width = 1200, height = 420) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8);
  const stride = width * 3 + 1;
  const pixels = Buffer.alloc(stride * height);
  const visits = [24, 32, 30, 42, 52, 60];
  for (let y = 0; y < height; y++) {
    const v = (380 - (y * 420) / height) / 5.5;
    for (let x = 0; x < width; x++) {
      const u = (x * 1200) / width;
      const i = Math.floor((u - 60) / 180);
      const bar = v >= 0 && v < visits[i] && Math.abs(u - 150 - i * 180) < 58;
      const color =
        Math.abs(v - 48) < 0.32 && u % 22 < 12
          ? 0x203454
          : bar
            ? i === 5
              ? 0xec654b
              : 0x418577
            : Math.abs(v) < 0.22
              ? 0x9faebc
              : 0xf2f6f5;
      pixels.writeUIntBE(color, y * stride + x * 3 + 1, 3);
    }
  }
  const png = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return {
    id: "sha256:" + createHash("sha256").update(png).digest("hex"),
    mimeType: "image/png",
    data: png.toString("base64"),
  };
}
export async function buildReport(locale, releaseTemplate) {
  const chart = chartAsset();
  const source = readFileSync(
    new URL(`../report/${locale}.md`, import.meta.url),
    "utf8",
  ).replace("(chart.png)", `(yeli-asset:${chart.id})`);
  const payload = await createDocumentPayload(source, {
    assets: [chart],
    docId: `evening-library-${locale}`,
    revision: 1,
  });
  return createSavedArtifact({ payload, releaseTemplate, source, revision: 1 });
}
