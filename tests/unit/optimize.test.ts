import { expect, it } from "vitest";
import { sha256BytesFallback } from "../../src/document/freshness.ts";
import {
  createDocumentPayload,
  type YeliAsset,
} from "../../src/document/model.ts";
import { DocumentStore } from "../../src/document/store.ts";
import {
  dimensions,
  resourceTransaction,
  unusedImages,
} from "../../src/export/optimize.ts";

function gif(text: string): YeliAsset {
  const data = "GIF89a" + text;
  return {
    mimeType: "image/gif",
    data: btoa(data),
    id: "sha256:" + sha256BytesFallback(new TextEncoder().encode(data)),
  };
}
const a = gif("one"),
  b = gif("two");
it("protects unsupported references, additive data, definitions, code, YAML, shared links and other media", async () => {
  const payload = await createDocumentPayload("", { docId: "test" });
  const dest = "yeli-asset:" + a.id;
  for (const source of [
    `[asset](${dest})`,
    `[asset]: <${dest}>`,
    `---\ncover: "${dest}"\n---\n`,
    `![photo](\n${dest})`,
    `![broken](${dest}`,
    `[^pic]: ${dest}`,
    `\`${dest}\``,
    "![escaped](" + dest.slice(0, -1) + "&#49;)",
    "![unknown](%79eli-asset%3A...)",
  ])
    expect(unusedImages(source, [a], payload, new Map())).toEqual([]);
  expect(
    unusedImages(
      "",
      [a],
      { ...payload, settings: { extra: [a.id] } },
      new Map(),
    ),
  ).toEqual([]);
  expect(
    unusedImages(
      "",
      [a],
      Object.assign({}, payload, { future: {} }),
      new Map(),
    ),
  ).toEqual([]);
  expect(unusedImages("", [a], payload, new Map([[a.id, [2]]]))).toEqual([]);
  expect(
    unusedImages(
      "",
      [{ ...a, mimeType: "application/pdf" }],
      payload,
      new Map(),
    ),
  ).toEqual([]);
  expect(unusedImages("", [a], payload, new Map())).toEqual([a]);
});
it("binds a cleanup to revision, restores asset order and leaves source untouched", async () => {
  const source = "![other](yeli-asset:" + b.id + ")";
  const payload = await createDocumentPayload(source, {
    docId: "test",
    assets: [a, b],
  });
  const store = new DocumentStore(source, 1, payload.assets);
  const snapshot = store.getSnapshot();
  await expect(
    resourceTransaction(snapshot, payload, { kind: "remove", id: b.id }),
  ).rejects.toThrow();
  const { transaction } = await resourceTransaction(snapshot, payload, {
    kind: "remove",
    id: a.id,
  });
  expect(store.getSnapshot()).toBe(snapshot);
  expect(transaction.patches).toEqual([]);
  expect(store.applyTransaction(transaction).ok).toBe(true);
  expect(store.getSnapshot()).toMatchObject({ source, assets: [b] });
  store.undo();
  expect(store.getSnapshot()).toMatchObject({ source, assets: [a, b] });
  expect(store.applyTransaction(transaction)).toMatchObject({
    ok: false,
    code: "STALE_REVISION",
  });
  store.redo();
  expect(store.getSnapshot()).toMatchObject({ source, assets: [b] });
});
it("refuses oversized rasters, animation, transparency and unknown codecs before decoding", () => {
  const png = Buffer.from(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000000000000000000049454e4400000000",
    "hex",
  );
  function size(bytes: Buffer) {
    return dimensions({
      ...a,
      mimeType: "image/png",
      data: bytes.toString("base64"),
    });
  }
  expect(size(png)).toBe(1);
  for (const name of ["acTL", "tRNS"]) {
    const chunk = Buffer.alloc(12);
    chunk.write(name, 4);
    expect(
      size(Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)])),
    ).toBeNull();
  }
  png[25] = 6;
  expect(size(png)).toBeNull();
  png[25] = 2;
  png.writeUInt32BE(8193, 16);
  expect(size(png)).toBeNull();
  png.writeUInt32BE(4000, 16);
  png.writeUInt32BE(4000, 20);
  expect(size(png)).toBeNull();
  expect(dimensions(a)).toBeNull();
  expect(dimensions({ ...a, mimeType: "image/webp" })).toBeNull();
});
