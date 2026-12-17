import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createDocumentPayload } from "../../src/document/model.ts";
import { createSavedArtifact } from "../../src/format/save.ts";
import { parseYeliArtifact } from "../../src/format/parse.ts";

test("reference 101 can be embedded and undone without touching legacy settings", async ({
  page,
}, info) => {
  const releaseTemplate = readFileSync(
    "dist/html/starter.en.yeli.html",
    "utf8",
  );
  const prefix = "![a](./a.png)\n".repeat(100);
  const source = prefix + '![last](https://example.invalid/last.png "keep")\n';
  const settings = { theme: { legacy: "</script>ignored" }, extra: ["keep"] };
  const payload = await createDocumentPayload(source, {
    docId: "pagination",
    settings,
  });
  const path = info.outputPath("large.yeli.html");
  writeFileSync(
    path,
    (
      await createSavedArtifact({
        source,
        payload,
        releaseTemplate,
        revision: 1,
      })
    ).artifact,
  );
  const requests: string[] = [];
  await page.route(/^https?:/u, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto(pathToFileURL(path).href);
  await expect(page.locator(".workspace-shell")).toHaveAttribute(
    "data-document-theme",
    "yeli",
  );
  const menu = page.locator("[data-more-trigger]");
  await menu.click();
  await page.locator('[data-menu-action="check-images"]').click();
  const dialog = page.locator(".resource-check");
  await expect(dialog.locator("li")).toHaveCount(100);
  await dialog.locator(".image-pager button").last().click();
  await expect(dialog.locator("li")).toHaveCount(1);
  await expect(dialog.locator("li")).toContainText("101");
  await dialog.locator("input").setInputFiles({
    name: "safe.gif",
    mimeType: "image/gif",
    buffer: Buffer.from(
      "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
      "base64",
    ),
  });
  await dialog.locator(".embed-confirm").click();
  await expect(dialog.locator("dd")).toHaveText(["1", "0", "100", "0"]);
  await page.keyboard.press("Escape");
  async function save() {
    await menu.click();
    const pending = page.waitForEvent("download");
    await page.locator('[data-menu-action="save-copy"]').click();
    const result = await parseYeliArtifact(
      readFileSync(await (await pending).path(), "utf8"),
    );
    if (!result.ok) throw Error("Cannot parse");
    expect(result.payload.settings).toEqual(settings);
    return result;
  }
  const embedded = await save();
  expect(embedded.markdown).toBe(
    prefix +
      "![last](yeli-asset:" +
      embedded.payload.assets[0]!.id +
      ' "keep")\n',
  );
  await page.locator(".primary-mode-switch button").last().click();
  await page.keyboard.press("ControlOrMeta+z");
  const restored = await save();
  expect(restored.markdown).toBe(source);
  expect(restored.payload.assets).toEqual([]);
  expect(requests).toEqual([]);
});
