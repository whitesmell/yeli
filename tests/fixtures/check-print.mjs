import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  readdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { createDocumentPayload } from "../../src/document/model.ts";
import { createSavedArtifact } from "../../src/format/save.ts";
import { chartAsset } from "../../site/scripts/report.mjs";
import { printStress } from "./delivery.ts";

const dir = mkdtempSync(join(tmpdir(), "yeli-print-"));
const browser = await chromium.launch();
try {
  const image = chartAsset(600, 2400);
  const source = printStress(image.id);
  const payload = await createDocumentPayload(source, {
    assets: [image],
    docId: "print-test",
    revision: 1,
  });
  const { artifact } = await createSavedArtifact({
    source,
    payload,
    revision: 1,
    releaseTemplate: readFileSync("dist/html/starter.zh-CN.yeli.html", "utf8"),
  });
  const path = join(dir, "print.yeli.html");
  writeFileSync(path, artifact);
  const page = await browser.newPage({
    offline: true,
    viewport: { width: 360, height: 760 },
  });
  const requests = [];
  page.setDefaultTimeout(6000);
  await page.addInitScript(() => {
    const { HTMLIFrameElement } = globalThis;
    const get = Object.getOwnPropertyDescriptor(
      HTMLIFrameElement.prototype,
      "contentWindow",
    ).get;
    Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
      get() {
        const frame = get.call(this);
        if (this.matches(".print-frame") && frame)
          frame.print = () => {
            globalThis.printed = this.srcdoc;
          };
        return frame;
      },
    });
  });
  page.on("request", (req) => {
    if (/^https?:/.test(req.url())) requests.push(req.url());
  });
  await page.goto(pathToFileURL(path).href);
  await page.locator(".read-document table").waitFor();
  async function checkWidth(selector) {
    assert.ok(
      await page
        .locator(selector)
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    assert.ok(
      await page
        .locator(".table-scroll")
        .evaluate((el) => el.scrollWidth > el.clientWidth),
    );
    await page.locator(".document-image").scrollIntoViewIfNeeded();
    await page.locator(".document-image").evaluate(async (image) => {
      await image.decode();
      if (Math.abs(image.width * 4 - image.height) > 4)
        throw new Error("Cropped image");
    });
  }
  await checkWidth(".read-surface");
  await page.locator("[data-more-trigger]").click();
  await page.locator('[data-menu-action="print"]').click();
  await page.waitForFunction(() => globalThis.printed);
  const printed = await page.evaluate(() => globalThis.printed);
  await page.locator("[data-more-trigger]").click();
  await page.locator('[data-menu-action="export-html"]').click();
  const pending = page.waitForEvent("download");
  await page.locator(".export-download").click();
  const out = join(dir, "static.html");
  await (await pending).saveAs(out);
  assert.equal(readFileSync(out, "utf8"), printed);
  const layouts = [];
  const publications = [];
  for (const [format, margin] of [
    ["A4", 15],
    ["Letter", 20],
  ]) {
    await page.locator(".print-options select").first().selectOption(format);
    await page
      .locator(".print-options select")
      .last()
      .selectOption(String(margin));
    const preview = await page
      .locator(".export-preview iframe")
      .getAttribute("srcdoc");
    assert.ok(preview.includes(`@page{size:${format};margin:${margin}mm;}`));
    await page.locator(".print-options button").click();
    await page.waitForFunction(
      (expected) => globalThis.printed === expected,
      preview,
    );
    const pending = page.waitForEvent("download");
    await page.locator(".export-download").click();
    const file = join(dir, format + ".html");
    await (await pending).saveAs(file);
    assert.equal(readFileSync(file, "utf8"), preview);
    layouts.push({ format, margin, file });
    const estimate = page.locator('input[name="estimate"]');
    await estimate.check();
    const count = page.locator(
      '.page-estimate [data-pages]:not([data-pages="0"])',
    );
    const expected = Number(await count.getAttribute("data-pages"));
    layouts.at(-1).expected = expected;
    await estimate.uncheck();
    await page.locator(".publication-options summary").click();
    const extras = ["cover", "contents", "header", "footer", "numbers"];
    for (const key of extras)
      await page.locator(`input[name="${key}"]`).check();
    await page.locator('input[name="font"][value="14"]').check();
    const full = await page
      .locator(".export-preview iframe")
      .getAttribute("srcdoc");
    const published = join(dir, format + "-publication.html");
    writeFileSync(published, full);
    await estimate.check();
    publications.push({
      format,
      file: published,
      expected: Number(await count.getAttribute("data-pages")),
    });
    if (process.env.YELI_PDF_EVIDENCE)
      await page.screenshot({
        path: join(process.env.YELI_PDF_EVIDENCE, format + "-preview.png"),
      });
    await estimate.uncheck();
    for (const key of extras)
      await page.locator(`input[name="${key}"]`).uncheck();
    await page.locator('input[name="font"][value="11"]').check();
    await page.locator(".publication-options summary").click();
  }
  for (const { format, file, expected } of publications) {
    await page.goto(pathToFileURL(file).href);
    assert.equal(await page.locator("script").count(), 0);
    assert.equal(await page.locator(".contents a").count(), 3);
    const pdf = join(
      process.env.YELI_PDF_EVIDENCE || dir,
      format + "-publication.pdf",
    );
    await page.pdf({ path: pdf, preferCSSPageSize: true });
    const pages = execFileSync("pdftotext", ["-layout", pdf, "-"], {
      encoding: "utf8",
    })
      .split("\f")
      .filter((p) => p.trim());
    console.log(
      format,
      "14pt publication",
      expected,
      "estimated",
      pages.length,
      "actual",
    );
    assert.ok(Math.abs(expected - pages.length) <= 1);
    assert.ok(
      !pages[0].includes("Weekly totals") &&
        pages[1].includes("Weekly totals") &&
        pages[2].includes("R100"),
    );
    for (const [i, content] of pages.entries()) {
      assert.match(content.trimStart(), /^Yeli document/);
      assert.ok(content.trimEnd().endsWith(String(i + 1)));
      assert.match(content.trimEnd().split("\n").at(-1), /Yeli document/);
    }
  }
  await page.goto(pathToFileURL(out).href);
  await checkWidth("html");
  assert.equal(await page.locator("script").count(), 0);
  assert.equal(await page.locator("img").getAttribute("loading"), "eager");
  assert.deepEqual(requests, []);
  for (const { format, margin, file, expected: estimate } of [
    ...["A4", "Letter"].map((format) => ({ format, margin: 0, file: out })),
    ...layouts,
  ]) {
    await page.goto(pathToFileURL(file).href);
    const pdf = join(dir, format + ".pdf");
    if (margin) {
      await page.pdf({ path: pdf, preferCSSPageSize: true });
      const info = execFileSync("pdfinfo", [pdf], { encoding: "utf8" });
      const [, w, h] = /Page size:\s+([\d.]+) x ([\d.]+)/u.exec(info);
      const [width, height] = format === "A4" ? [595, 842] : [612, 792];
      assert.ok(
        Math.abs(Number(w) - width) < 2 && Math.abs(Number(h) - height) < 2,
      );
      const bbox = execFileSync("pdftotext", ["-bbox", pdf, "-"], {
        encoding: "utf8",
      });
      const words = [
        ...bbox.matchAll(
          /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)"/gu,
        ),
      ];
      const left = Math.min(...words.map((m) => Number(m[1])));
      const expected = (margin * 72) / 25.4;
      assert.ok(Math.abs(left - expected) < 2, String(left));
      // Font ascenders in PDF metadata can extend beyond the painted glyphs.
      // Measure actual ink at 144 dpi across every page.
      const stem = join(dir, format);
      execFileSync("pdftoppm", ["-gray", "-r", "144", pdf, stem]);
      const bounds = [Infinity, Infinity, Infinity, Infinity];
      for (const name of readdirSync(dir).filter(
        (n) => n.startsWith(format + "-") && n.endsWith(".pgm"),
      )) {
        const pixels = readFileSync(join(dir, name));
        const [header, pw, ph] = /^P5\s+(\d+)\s+(\d+)\s+255\s/u.exec(
          pixels.subarray(0, 80).toString("ascii"),
        );
        const w = Number(pw),
          h = Number(ph);
        for (let i = 0; i < w * h; i++) {
          if (pixels[header.length + i] > 230) continue;
          const x = i % w,
            y = Math.floor(i / w);
          bounds[0] = Math.min(bounds[0], x / 2);
          bounds[1] = Math.min(bounds[1], y / 2);
          bounds[2] = Math.min(bounds[2], (w - x - 1) / 2);
          bounds[3] = Math.min(bounds[3], (h - y - 1) / 2);
        }
      }
      console.log("Ink margins in pt", bounds);
      assert.ok(bounds.every((v) => Number.isFinite(v) && v >= expected - 2));
      assert.ok(
        bounds[0] < expected + 2 &&
          bounds[1] < expected + 8 &&
          bounds[2] < expected + 2 &&
          bounds[3] < expected + 20,
      );
      console.log(
        format,
        w,
        h,
        "pt, CSS margin",
        margin,
        "mm, left",
        left,
        "pt",
      );
      if (process.env.YELI_PDF_EVIDENCE)
        writeFileSync(
          join(process.env.YELI_PDF_EVIDENCE, format + ".pdf"),
          readFileSync(pdf),
        );
    } else
      await page.pdf({
        path: pdf,
        format,
        margin: { top: "15mm", bottom: "15mm", left: "15mm", right: "15mm" },
      });
    const text = execFileSync("pdftotext", ["-layout", pdf, "-"], {
      encoding: "utf8",
    });
    const pages = text.split("\f").filter((p) => p.trim());
    if (margin) {
      console.log(
        format,
        "11pt",
        estimate,
        "estimated",
        pages.length,
        "actual",
      );
      assert.ok(Math.abs(estimate - pages.length) <= 1);
    }
    assert.ok(pages.length >= 4);
    const tables = pages.filter((p) => /R1\d\d/.test(p));
    assert.ok(tables.length >= 2);
    for (const table of tables) {
      assert.match(table, /RowID/);
      assert.match(table, /EndCol/);
    }
    assert.ok(
      pages.some((p) => p.includes("Weekly totals") && p.includes("R100")),
    );
    assert.ok(
      pages.some((p) => p.includes("Raw records") && p.includes("Line100")),
    );
    for (let i = 100; i < 195; i++) {
      assert.ok(
        tables.some((p) => p.includes("R" + i) && p.includes("E" + i)),
        "Row " + i,
      );
    }
    for (let i = 100; i < 210; i++) {
      assert.ok(
        text.includes("Line" + i) && text.includes("Tail" + i),
        "Line " + i,
      );
    }
    const images = execFileSync("pdfimages", ["-list", pdf], {
      encoding: "utf8",
    });
    assert.match(images, /image\s+600\s+2400/);
    assert.ok(pages.at(-1).includes("EndOfReport"));
    console.log(
      format,
      pages.length,
      "pages,",
      tables.length,
      "table pages, all rows, line ends and image present",
    );
  }
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
