import { chromium } from "playwright";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildReport } from "../site/scripts/report.mjs";

const dir = mkdtempSync(join(tmpdir(), "yeli-report-"));
const browser = await chromium.launch();
try {
  for (const locale of ["zh-CN", "en"]) {
    const file = `starter.${locale}.yeli.html`;
    const template = readFileSync(
      join(process.argv[2] ?? "dist/html", file),
      "utf8",
    );
    const report = await buildReport(locale, template);
    const target = join(dir, `report.${locale}.yeli.html`);
    writeFileSync(target, report.artifact);
    const times = [];
    for (let i = 0; i < 6; i++) {
      const page = await browser.newPage({ offline: true, locale });
      await page.goto(pathToFileURL(target).href);
      const timing = await page.evaluate(async () => {
        const { document, requestAnimationFrame } = globalThis;
        const waitFor = async (selector) => {
          while (!document.querySelector(selector)) {
            if (performance.now() > 15000) throw new Error(selector);
            await new Promise(requestAnimationFrame);
          }
          await new Promise(requestAnimationFrame);
        };
        await waitFor(".read-document .document-image");
        await document.querySelector(".document-image").decode();
        const read = performance.now();
        document
          .querySelector(".primary-mode-switch button:last-child")
          .click();
        await waitFor(".edit-document .block-content-editable");
        const edit = performance.now();
        document.querySelector("[data-more-trigger]").click();
        await waitFor('[data-menu-action="export-html"]');
        const preview = performance.now();
        document.querySelector('[data-menu-action="export-html"]').click();
        await waitFor(".export-preview iframe");
        return [read, edit - read, performance.now() - preview];
      });
      if (i) times.push(timing);
      await page.close();
    }
    const median = times[0].map(
      (_, i) => times.map((row) => row[i]).sort((a, b) => a - b)[2],
    );
    console.log(
      JSON.stringify({
        locale,
        chromium: browser.version(),
        starterBytes: Buffer.byteLength(template),
        reportBytes: report.bytes,
        markdownBytes: report.payload.manifest.stats.bytes,
        medianMs: { read: median[0], edit: median[1], previewMount: median[2] },
        samples: times,
      }),
    );
  }
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
