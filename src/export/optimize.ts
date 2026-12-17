import { indexFrontmatter } from "../document/frontmatter.ts";
import { sha256Bytes } from "../document/freshness.ts";
import type { YeliAsset, YeliDocumentPayload } from "../document/model.ts";
import type {
  DocumentTransaction,
  DocumentTransactionState,
} from "../document/transactions.ts";
import { decodeBase64, estimateDecodedBase64Bytes } from "../format/assets.ts";
import { inspectImages, replaceImageTarget } from "./resources.ts";
import { createSourcePatch } from "../editor/source-ranges.ts";

export type ResourceAction =
  | { kind: "compress"; page: number; index: number; id: string }
  | { kind: "remove"; id: string };

const raster = /^image\/(jpeg|png|gif|webp)$/u;
const known = new Set([
  "format",
  "version",
  "docId",
  "revision",
  "manifest",
  "markdown",
  "settings",
  "agentSummary",
  "assets",
]);

// Rendered-image counts alone miss links, YAML, definitions, examples and
// unsupported syntax. Treat uncertain extensions and encodings as live.
export function unusedImages(
  source: string,
  assets: readonly YeliAsset[],
  payload: YeliDocumentPayload,
  uses: Map<string, number[]>,
) {
  const front = indexFrontmatter(source);
  if (
    front.status === "unsafe" ||
    Object.keys(payload).some((key) => !known.has(key)) ||
    assets.some((a) =>
      Object.keys(a).some((key) => !["id", "data", "mimeType"].includes(key)),
    ) ||
    Object.keys(payload.markdown).some(
      (key) => key !== "lines" && key !== "finalNewline",
    ) ||
    /&#|&[a-z]+;|%[a-f\d]{2}|\\[xuU]|\\\n/iu.test(source)
  )
    return [];
  const text = [
    source,
    payload.docId,
    JSON.stringify(payload.settings),
    JSON.stringify(payload.agentSummary),
    JSON.stringify(front.properties),
  ]
    .join("\n")
    .toLowerCase();
  return assets.filter(
    (a) =>
      raster.test(a.mimeType) &&
      !uses.has(a.id) &&
      !text.includes(a.id.slice(7)),
  );
}

// Bound decoded memory before handing the file to a browser raster decoder.
// Accept only opaque RGB/grayscale PNG or single JPEG. No animation flattening.
export function dimensions(asset: YeliAsset) {
  const bytes = decodeBase64(asset.data);
  if (!bytes) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const limit = (w: number, h: number) =>
    w > 0 && h > 0 && Math.max(w, h) <= 8192 && w * h <= 12000000
      ? w * h
      : null;
  if (
    asset.mimeType === "image/png" &&
    bytes.length >= 33 &&
    [0, 2].includes(bytes[25]!)
  ) {
    let pos = 8;
    while (pos + 12 <= bytes.length) {
      const size = view.getUint32(pos);
      const type = view.getUint32(pos + 4);
      pos += size + 12;
      if (pos > bytes.length || type === 0x6163544c || type === 0x74524e53)
        return null; // acTL or tRNS
      if (type === 0x49454e44 && pos === bytes.length)
        return limit(view.getUint32(16), view.getUint32(20));
    }
  }
  if (asset.mimeType === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216) {
    let pos = 2;
    while (pos + 9 <= bytes.length && bytes[pos] === 255) {
      const kind = bytes[pos + 1]!;
      const size = view.getUint16(pos + 2);
      if (size < 2 || pos + size + 2 > bytes.length || kind === 218)
        return null;
      if (kind === 192 || kind === 194)
        return limit(view.getUint16(pos + 7), view.getUint16(pos + 5));
      pos += size + 2;
    }
  }
  return null;
}

async function loadRaster(url: string) {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(Error("Invalid raster"));
    image.src = url;
  });
  await image.decode();
  return image;
}

async function compress(asset: YeliAsset): Promise<YeliAsset> {
  const pixels = dimensions(asset);
  if (!pixels) throw Error("Unsupported raster");
  const image = await loadRaster(`data:${asset.mimeType};base64,${asset.data}`);
  if (image.naturalWidth * image.naturalHeight !== pixels)
    throw Error("Unexpected size");
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Canvas unavailable");
    ctx.drawImage(image, 0, 0);
    const url = canvas.toDataURL("image/jpeg", 0.8);
    if (!url.startsWith("data:image/jpeg;base64,"))
      throw Error("Encoder unavailable");
    const data = url.slice(url.indexOf(",") + 1);
    if (
      estimateDecodedBase64Bytes(data) >= estimateDecodedBase64Bytes(asset.data)
    )
      throw Error("No savings");
    const bytes = decodeBase64(data);
    if (!bytes) throw Error("Invalid compressed bytes");
    const output = await loadRaster(url);
    if (
      output.naturalWidth !== image.naturalWidth ||
      output.naturalHeight !== image.naturalHeight
    )
      throw Error("Invalid output size");
    return {
      data,
      id: "sha256:" + (await sha256Bytes(bytes)),
      mimeType: "image/jpeg",
    };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export async function resourceTransaction(
  state: DocumentTransactionState,
  payload: YeliDocumentPayload,
  action: ResourceAction,
) {
  const { source, revision, sourceHash, assets } = state;
  const inspected = inspectImages(
    source,
    assets,
    action.kind === "compress" ? action.page : 0,
  );
  const asset = assets.find((a) => a.id === action.id);
  if (!asset || inspected.assetsInvalid) throw Error("Invalid asset set");
  const transaction: DocumentTransaction = {
    operation: "image:" + action.kind,
    expectedRevision: revision,
    expectedSourceHash: sourceHash,
    patches: [],
  };
  if (action.kind === "remove") {
    if (!unusedImages(source, assets, payload, inspected.uses).includes(asset))
      throw Error("Cannot prove unused");
    transaction.assetDelta = { remove: [asset.id] };
    return { transaction, after: 0 };
  }
  const detail = inspected.details[action.index];
  if (!detail?.target || detail.destination !== "yeli-asset:" + asset.id)
    throw Error("Ambiguous source");
  const replacement = await compress(asset);
  const existing = assets.find((a) => a.id === replacement.id);
  if (existing && existing.mimeType !== replacement.mimeType)
    throw Error("Type mismatch");
  if (!existing) transaction.assetDelta = { upsert: [replacement] };
  const { range } = detail.target;
  const expectedText = source.slice(range.from, range.to);
  const destination = "yeli-asset:" + replacement.id;
  const insert =
    expectedText === "<" + detail.destination + ">"
      ? "<" + destination + ">"
      : replaceImageTarget(detail.target, destination);
  transaction.patches = [
    createSourcePatch(
      {
        range,
        expectedText,
        revision,
        sourceHash,
        id: "image:" + action.index,
      },
      insert,
      transaction.operation,
    ),
  ];
  return { transaction, after: estimateDecodedBase64Bytes(replacement.data) };
}
