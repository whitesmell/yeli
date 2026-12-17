import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { createDocumentPayload } from "../../src/document/model.ts";
import { parseYeliArtifact } from "../../src/format/parse.ts";
import { createSavedArtifact } from "../../src/format/save.ts";
import { projectShell } from "../../src/integrity/shell-projection.ts";

const starter = resolve("dist/html/starter.en.yeli.html");
const shell = readFileSync(starter, "utf8");
function photo() {
  function chunk(type: string, data: Buffer) {
    const b = Buffer.alloc(data.length + 12);
    b.writeUInt32BE(data.length);
    b.write(type, 4);
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
    return b;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(128);
  header.writeUInt32BE(128, 4);
  header.set([8, 2], 8);
  const rows = Buffer.alloc(385 * 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++)
      rows.set([x * 2, y * 2, 140], 385 * y + 1 + x * 3);
  const png = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 0 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return {
    mimeType: "image/png",
    id: "sha256:" + createHash("sha256").update(png).digest("hex"),
    data: png.toString("base64"),
  };
}
async function more(page: Page, action: string) {
  await page.locator("[data-more-trigger]").click();
  await page.locator('[data-menu-action="' + action + '"]').click();
}
async function savedCopy(page: Page, path: string) {
  const pending = page.waitForEvent("download");
  await more(page, "save-copy");
  await (await pending).saveAs(path);
  const bytes = readFileSync(path, "utf8");
  expect(projectShell(bytes).hash).toBe(projectShell(shell).hash);
  const parsed = await parseYeliArtifact(bytes);
  if (!parsed.ok) throw Error("Bad copy");
  expect(parsed.freshness.manifest.status).toBe("fresh");
  return parsed;
}
test("a bilingual template download leaves the open draft intact", async ({
  page,
}, info) => {
  await page.goto(pathToFileURL(starter).href);
  await page.locator(".primary-mode-switch button").last().click();
  const title = page.locator(".document-title-input");
  await title.fill("Unsaved draft");
  await title.press("Tab");
  await page.locator("[data-more-trigger]").click();
  await page.locator('[data-command-id="document.template"]').press("Enter");
  const dialog = page.locator(".template-dialog");
  await dialog.locator("select").selectOption("zh-CN");
  await dialog.locator("input").last().check();
  if (process.env.YELI_EVIDENCE)
    await page.screenshot({
      path: resolve(
        process.env.YELI_EVIDENCE,
        info.project.name + "-templates.png",
      ),
    });
  const pending = page.waitForEvent("download");
  await dialog.locator(".primary-action").click();
  const path = info.outputPath("new.yeli.html");
  await (await pending).saveAs(path);
  await expect(title).toHaveValue("Unsaved draft");
  await expect(page.locator("[data-more-trigger]")).toBeFocused();
  const draft = await savedCopy(page, info.outputPath("draft.yeli.html"));
  expect(draft.payload.manifest.metadata.title).toBe("Unsaved draft");
  const next = await parseYeliArtifact(readFileSync(path, "utf8"));
  if (!next.ok) throw Error("Invalid download");
  expect(next.payload.docId).not.toBe(draft.payload.docId);
  expect(next.payload.settings.theme).toBe("manuscript");
  expect(next.markdown).not.toContain("Unsaved draft");
  await page.goto(pathToFileURL(path).href);
  await expect(page.locator(".read-heading h1")).toHaveText("读书笔记");
  await page.locator(".primary-mode-switch button").last().click();
  await expect(title).toBeEditable();
});
test("compress one occurrence, deduplicate, explicitly prune, undo and reopen", async ({
  page,
}, info) => {
  const asset = photo();
  const old = "yeli-asset:" + asset.id;
  const source = `---\ntitle: Example # keep\nlang: en\n---\n\n![one](${old} "keep title") and ![two](${old})  \n`;
  const payload = await createDocumentPayload(source, {
    docId: "photos",
    assets: [asset],
  });
  const path = info.outputPath("photos.yeli.html");
  writeFileSync(
    path,
    (
      await createSavedArtifact({
        source,
        payload,
        revision: 1,
        releaseTemplate: shell,
      })
    ).artifact,
  );
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/u.test(r.url())) requests.push(r.url());
  });
  await page.route(/^https?:/u, (r) => r.abort());
  await page.goto(pathToFileURL(path).href);
  const dialog = page.locator(".resource-check");
  const compare = dialog.getByText("Compare compression", { exact: true });
  const remove = dialog.getByText("Review unused image", { exact: true });
  const apply = dialog.locator(".resource-confirm");
  await more(page, "check-images");
  await compare.first().click();
  await expect(apply).toBeVisible();
  await expect(apply).toBeInViewport({ ratio: 1 });
  if (process.env.YELI_EVIDENCE)
    await page.screenshot({
      path: resolve(
        process.env.YELI_EVIDENCE,
        info.project.name + "-compress.png",
      ),
    });
  await dialog.getByText("Cancel", { exact: true }).click();
  await expect(compare.first()).toBeFocused();
  await page.keyboard.press("Escape");
  const cancelled = await savedCopy(page, info.outputPath("cancel.yeli.html"));
  expect(cancelled.markdown).toBe(source);
  expect(cancelled.payload.assets).toEqual([asset]);
  await more(page, "check-images");
  await compare.first().click();
  await apply.click();
  await expect(dialog.locator(".asset-size")).toHaveCount(3);
  await expect(remove).toHaveCount(0);
  await page.keyboard.press("Escape");
  const one = await savedCopy(page, info.outputPath("one.yeli.html"));
  expect(one.payload.assets[0]).toEqual(asset);
  const jpeg = one.payload.assets[1]!;
  expect(jpeg.mimeType).toBe("image/jpeg");
  expect(jpeg.data.length).toBeLessThan(asset.data.length);
  const dest = "yeli-asset:" + jpeg.id;
  expect(one.markdown).toBe(source.replace(old, dest));
  await more(page, "check-images");
  await compare.last().click();
  await apply.click();
  await remove.click();
  await expect(apply).toBeVisible();
  const total = Number(
    (await dialog.locator(".asset-review").innerText())
      .match(/→ (\d+) B/gu)!
      .at(-1)!
      .split(" ")[1],
  );
  await apply.click();
  await expect(dialog.locator(".asset-size")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  const restored = await savedCopy(page, info.outputPath("undo.yeli.html"));
  expect(restored.payload.assets).toEqual([asset, jpeg]);
  await page.keyboard.press("Control+Shift+z");
  const end = info.outputPath("last.yeli.html");
  const saved = await savedCopy(page, end);
  expect(saved.payload.assets).toEqual([jpeg]);
  expect(saved.markdown).toBe(source.replaceAll(old, dest));
  expect(readFileSync(end).length).toBe(total);
  await page.addLocatorHandler(page.locator(".reconnect-dialog"), async (d) => {
    await d.locator(".secondary-action").click();
  });
  await page.goto(pathToFileURL(end).href);
  await expect(page.locator(".read-document img")).toHaveCount(2);
  await page
    .locator(".read-document img")
    .first()
    .evaluate(async (image) => {
      await (image as HTMLImageElement).decode();
    });
  expect(requests).toEqual([]);
});
test("publication controls preserve sandbox, show engine support and paginate", async ({
  page,
}, info) => {
  await page.goto(pathToFileURL(starter).href);
  await more(page, "export-html");
  const dlg = page.locator(".export-preview");
  await dlg.locator("summary").click();
  for (const name of ["cover", "contents", "header", "footer", "numbers"])
    await dlg.locator(`input[name="${name}"]`).check();
  await expect(dlg.locator(".print-options [role=status]")).toContainText(
    (await page.evaluate(() => "CSSMarginRule" in window))
      ? "system preview"
      : "may omit",
  );
  await expect(dlg.locator("iframe")).toHaveAttribute("sandbox", "");
  await expect(
    dlg.frameLocator("iframe").locator(".contents a").first(),
  ).toBeVisible();
  await dlg.locator('[name="estimate"]').check();
  await expect(dlg.locator("output")).toHaveText(/1 \/ [3-9]\d*/);
  await dlg.locator(".image-pager button").last().click();
  await expect(dlg.locator("output")).toHaveText(/^2 /);
  expect(
    await dlg.locator(".page-paper main").evaluate((el) => el.scrollLeft),
  ).toBeGreaterThan(0);
  if (process.env.YELI_EVIDENCE)
    await page.screenshot({
      path: resolve(
        process.env.YELI_EVIDENCE,
        info.project.name + "-pages.png",
      ),
    });
});

test("repeated long headings and punctuation link to distinct real sections", async ({
  page,
}, info) => {
  const heading = "中文 & <Example> " + "Long heading ".repeat(16).trim();
  const sections = [heading, heading, heading + "-2", "⚡!", "⚡!", "location"];
  const source =
    "---\nlang: en\ntitle: 'A & B <report>'\nauthors: [Sam, Ren]\n---\n\n" +
    sections
      .map(
        (name, i) =>
          "## " + name + "\n\nChapter " + i + "\n\n" + "Text ".repeat(160),
      )
      .join("\n\n");
  const payload = await createDocumentPayload(source, {
    docId: "contents-test",
  });
  const path = info.outputPath("headings.yeli.html");
  writeFileSync(
    path,
    (
      await createSavedArtifact({
        source,
        payload,
        revision: 1,
        releaseTemplate: shell,
      })
    ).artifact,
  );
  const network: string[] = [];
  await page.route(/^https?:/u, (route) => {
    network.push(route.request().url());
    return route.abort();
  });
  await page.goto(pathToFileURL(path).href);
  await more(page, "export-html");
  await page.locator(".publication-options summary").click();
  for (const key of ["cover", "contents", "estimate"])
    await page.locator(`input[name="${key}"]`).check();
  await expect(page.locator("[data-pages]")).toHaveAttribute(
    "data-pages",
    /^(?:[3-9]|\d{2,})$/,
  );
  const pending = page.waitForEvent("download");
  await page.locator(".export-download").click();
  const out = info.outputPath("headings.html");
  await (await pending).saveAs(out);
  await page.goto(pathToFileURL(out).href);
  const links = page.locator(".contents a");
  await expect(links).toHaveText(sections);
  await expect(page.locator(".cover")).toContainText("Sam · Ren");
  await expect(page.locator("script")).toHaveCount(0);
  for (const i of [1, 2, 4, 5]) {
    await links.nth(i).click();
    await expect(page.locator("h2:target + p")).toHaveText("Chapter " + i);
  }
  expect(network).toEqual([]);
});
