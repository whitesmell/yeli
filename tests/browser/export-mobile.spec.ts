import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

for (const locale of ["zh-CN", "en"] as const) {
  test(`@quality ${locale} narrow export actions stay on one line at 320 and 375 px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(
      pathToFileURL(resolve(`dist/site/report.${locale}.yeli.html`)).href,
    );
    await page.locator("[data-more-trigger]").click();
    await page.locator('[data-menu-action="export-html"]').click();
    const preview = page.locator(".export-preview");
    const download = preview.locator(".export-download");
    await expect(download).toHaveText(locale === "en" ? "Download" : "下载");
    await expect(preview.locator("h2")).toHaveText(
      locale === "en" ? "Export Preview" : "导出预览",
    );
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 740 });
      await expect(download).toBeVisible();
      await expect(download).toBeInViewport({ ratio: 1 });
      await expect(
        preview.locator(".overlay-actions .icon-button"),
      ).toBeInViewport({ ratio: 1 });
      const bounds = await preview.evaluate((root) => {
        const header = root.querySelector("header")!;
        const title = header.querySelector("h2")!;
        const actions = header.querySelector(".overlay-actions")!;
        const errors: string[] = [];
        for (const el of [
          header,
          title,
          actions,
          ...header.querySelectorAll("p,button"),
          ...root.querySelectorAll(".print-options, .print-options button"),
        ]) {
          const box = el.getBoundingClientRect();
          if (
            box.left < 0 ||
            box.right > innerWidth + 0.5 ||
            box.width === 0 ||
            box.top < 0 ||
            box.bottom > innerHeight ||
            el.scrollWidth > el.clientWidth + 1
          ) {
            errors.push(el.className || el.tagName);
          }
        }
        const actionBox = actions.getBoundingClientRect();
        const titleBox = title.getBoundingClientRect();
        if (
          titleBox.right > actionBox.left &&
          titleBox.bottom > actionBox.top &&
          titleBox.top < actionBox.bottom
        )
          errors.push("overlap");
        for (const button of root.querySelectorAll(
          ".export-download, .print-options button",
        )) {
          const text = [...button.childNodes].find(
            (node) =>
              node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
          )!;
          const range = document.createRange();
          range.selectNodeContents(text);
          const rects = [...range.getClientRects()];
          const box = button.getBoundingClientRect();
          if (
            !rects.length ||
            rects.some(
              (r) =>
                r.width <= 0 ||
                r.height <= 0 ||
                r.left < box.left - 1 ||
                r.right > box.right + 1 ||
                r.top < box.top - 1 ||
                r.bottom > box.bottom + 1 ||
                r.top >= rects[0]!.bottom,
            )
          )
            errors.push(button.textContent);
        }
        return errors;
      });
      expect(bounds, `${locale} at ${width}px`).toEqual([]);
      await expect(preview.locator("iframe")).toBeVisible();
    }
  });
}
