import { describe, expect, it } from "vitest";
import { inspectImages } from "../../src/export/resources.ts";
import { abnormal } from "../fixtures/delivery.ts";
import { createDocumentPayload } from "../../src/document/model.ts";
import { createStaticHtmlExport } from "../../src/format/static-preview.ts";
import { sha256BytesFallback } from "../../src/document/freshness.ts";

describe("read-only image references", () => {
  it("tracks rows and footnote definitions, counting beyond the location list", () => {
    const source = [
      "| Heading |",
      "| --- |",
      "| ![map](//example.invalid/map.png) |",
      "",
      "Details[^photo]",
      "",
      "[^photo]: ![photo](photo.jpg)",
      "",
      ...Array.from({ length: 100 }, () => "![missing]()"),
    ].join("\n");
    const result = inspectImages(source, []);
    expect(result.counts).toEqual({
      embedded: 0,
      remote: 1,
      relative: 1,
      invalid: 100,
    });
    expect(result.references).toHaveLength(100);
    expect(result.limited).toBe(true);
    expect(result.references.slice(0, 2)).toEqual([
      { label: "map", line: 3, kind: "remote" },
      { label: "photo", line: 7, kind: "relative" },
    ]);
  });
  it("preserves GFM cell alignment without passing style attributes through", async () => {
    const source = "| Label | Visits |\n| :---: | ---: |\n| Fri | 24 |";
    const payload = await createDocumentPayload(source, { docId: "table" });
    const { html } = createStaticHtmlExport(payload, source);
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector(".table-scroll")?.getAttribute("tabindex")).toBe(
      "0",
    );
    expect(doc.querySelectorAll("table [style]")).toHaveLength(0);
    expect(doc.querySelector("th.align-center")?.textContent).toBe("Label");
    expect(doc.querySelector("td.align-right")?.textContent).toBe("24");
  });

  it("skips examples and YAML and reports actual reference lines", () => {
    const source =
      '---\ntitle: "![ignored](file)"\n---\n' +
      abnormal +
      "\n\n![unsafe](javascript:alert(1))\n\n![undefined][missing]\n\n![second][map]";
    const result = inspectImages(source, []);
    expect(result.counts).toEqual({
      embedded: 0,
      remote: 1,
      relative: 3,
      invalid: 5,
    });
    expect(result.references.slice(0, 6).map((r) => r.line)).toEqual([
      4, 5, 6, 7, 8, 9,
    ]);
    expect(result.assetsInvalid).toBe(true);
  });
  it("matches embedded image integrity and warns on reference-style omissions", async () => {
    const data = "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
    const id =
      "sha256:" +
      sha256BytesFallback(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
    const image = { data, id, mimeType: "image/gif" };
    const source = `![one](yeli-asset:${id})\n\n![two](yeli-asset:${id})\n\n![map][location]\n\n[location]: ./nearby.png`;
    expect(inspectImages(source, [image]).counts).toEqual({
      embedded: 2,
      remote: 0,
      relative: 1,
      invalid: 0,
    });
    expect(
      inspectImages(source, [{ ...image, data: "AAAA" }]).counts.invalid,
    ).toBe(2);
    const payload = await createDocumentPayload(source, {
      assets: [image],
      docId: "resource-test",
    });
    const result = createStaticHtmlExport(payload, source);
    expect(result.warnings.join(" ")).toContain("./nearby.png");
    expect(result.html).toContain("data:image/gif");
    expect(result.html).not.toContain("./nearby.png");
  });
});
