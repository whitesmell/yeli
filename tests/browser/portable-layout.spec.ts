import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createDocumentPayload } from "../../src/document/model.ts";
import { createSavedArtifact } from "../../src/format/save.ts";
import { parseYeliArtifact } from "../../src/format/parse.ts";
import { projectShell } from "../../src/integrity/shell-projection.ts";

test("portable themes and individually confirmed offline replacements", async ({
  page,
}, info) => {
  const template = readFileSync("dist/html/starter.en.yeli.html", "utf8");
  const source =
    '---\ntitle: Demo # keep\nlang: en\n---\n\n## Review\n\nText\n\n![a](https://example.invalid/a.gif "Title") and ![b][local]\n\n[local]: ./a.gif\n';
  const payload = await createDocumentPayload(source, {
    docId: "test",
    settings: { extra: 42 },
  });
  const path = info.outputPath("input.yeli.html");
  writeFileSync(
    path,
    (
      await createSavedArtifact({
        payload,
        source,
        revision: 1,
        releaseTemplate: template,
      })
    ).artifact,
  );
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/u.test(r.url())) requests.push(r.url());
  });
  await page.route(/^https?:/u, (route) => route.abort());
  await page.goto(pathToFileURL(path).href);
  const mode = page.locator(".primary-mode-switch button");
  await mode.last().click();
  await page.locator(".inspector-toggle").click();
  const select = page.locator(".document-theme select");
  await select.selectOption("manuscript");
  await expect(
    page.locator(".block-paragraph .block-content-editable").first(),
  ).toHaveCSS("font-family", /Georgia/u);
  await select.selectOption("report");
  await page.locator(".inspector .rail-close").click();
  await mode.first().click();
  await expect(page.locator(".read-heading")).toHaveCSS(
    "border-bottom-width",
    "3px",
  );
  const more = async (action: string) => {
    await page.locator("[data-more-trigger]").click();
    await page.locator('[data-menu-action="' + action + '"]').click();
  };
  await more("check-images");
  const dialog = page.locator(".resource-check");
  const gif = "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  const choose = (data = gif) =>
    dialog
      .locator("input")
      .first()
      .setInputFiles({
        name: "private-file.gif",
        mimeType: "image/gif",
        buffer: Buffer.from(data, "base64"),
      });
  await choose();
  await dialog.getByText("Cancel", { exact: true }).click();
  await choose("AAAA");
  await dialog.locator(".embed-confirm").click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.locator("dd")).toHaveText(["0", "1", "1", "0"]);
  for (let i = 1; i <= 2; i++) {
    await choose();
    await dialog.locator(".embed-confirm").click();
    await expect(dialog.locator("dd").first()).toHaveText(String(i));
  }
  await expect(dialog.locator(".asset-size")).toHaveCount(2);
  await expect(dialog.locator(".asset-size").last()).toContainText(
    "References 2",
  );
  const sizes = (await dialog.locator(".asset-size").first().innerText())
    .match(/\d+(?= B)/gu)!
    .map(Number);
  expect(sizes[0]).toBe(sizes.slice(1).reduce((a, b) => a + b, 0));
  await page.keyboard.press("Escape");
  const download = page.waitForEvent("download");
  await more("save-copy");
  const copy = info.outputPath("saved.yeli.html");
  await (await download).saveAs(copy);
  const bytes = readFileSync(copy, "utf8");
  expect(Buffer.byteLength(bytes)).toBe(sizes[0]);
  expect(bytes).not.toContain("private-file.gif");
  expect(projectShell(bytes).hash).toBe(projectShell(template).hash);
  const parsed = await parseYeliArtifact(bytes);
  if (!parsed.ok) throw Error("Invalid copy");
  expect(parsed.payload.assets).toHaveLength(1);
  const dest = "yeli-asset:" + parsed.payload.assets[0]!.id;
  expect(parsed.markdown).toBe(
    source
      .replace("https://example.invalid/a.gif", dest)
      .replace("![b][local]", "![b](" + dest + ")"),
  );
  expect(parsed.payload.settings).toEqual({ extra: 42, theme: "report" });
  await page.addLocatorHandler(
    page.locator(".reconnect-dialog"),
    async (dialog) => {
      await dialog.locator(".secondary-action").click();
    },
  );
  await page.goto(pathToFileURL(copy).href);
  await expect(page.locator(".read-heading")).toHaveCSS(
    "border-bottom-width",
    "3px",
  );
  await expect(page.locator(".read-document img")).toHaveCount(2);
  await more("export-html");
  await page.locator(".print-options select").first().selectOption("A4");
  await page.locator(".print-options select").last().selectOption("20");
  await expect(page.locator(".export-preview iframe")).toHaveAttribute(
    "srcdoc",
    /@page\{size:A4;margin:20mm;\}/u,
  );
  expect(requests).toEqual([]);
});
