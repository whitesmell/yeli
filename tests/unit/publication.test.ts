import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  createDocumentPayload,
  decodeMarkdown,
} from "../../src/document/model.ts";
import { buildTemplateCopy, templates } from "../../src/document/templates.ts";
import { projectShell } from "../../src/integrity/shell-projection.ts";
import { createStaticHtmlExport } from "../../src/format/static-preview.ts";
import { zhCN } from "../../src/i18n/zh-CN.ts";

it("builds publication extras from sanitized sections without accepting CSS or stale headings", async () => {
  const source = `---
title: '</style><script>bad()</script>'
authors: ['A " } @import url(evil)', B]
tags: [Safe, '<img src=x>']
---

# A

## **A**

## A-2

## location

引用
----

> # Quoted

\`\`\`
# Example
\`\`\`

![Remote](https://example.invalid/x)
`;
  const payload = await createDocumentPayload(source, { docId: "export" });
  payload.manifest.headings = [];
  const original = JSON.stringify(payload);
  const disabled = {
    paper: "",
    margin: "",
    font: "11",
    cover: false,
    contents: false,
    header: false,
    footer: false,
    numbers: false,
  };
  const initial = createStaticHtmlExport(payload, source, zhCN);
  expect(createStaticHtmlExport(payload, source, zhCN, disabled)).toEqual(
    initial,
  );
  const { html } = createStaticHtmlExport(payload, source, zhCN, {
    paper: "A4",
    margin: "10",
    font: "14;}",
    cover: true,
    contents: true,
    header: true,
    footer: true,
    numbers: true,
  });
  expect(JSON.stringify(payload)).toBe(original);
  const dom = new DOMParser().parseFromString(html, "text/html");
  expect(dom.querySelector("script,img,iframe")).toBeNull();
  expect(dom.querySelector("style")!.textContent).not.toMatch(
    /bad|evil|14;|@import/,
  );
  expect(dom.querySelector(".cover")?.textContent).toContain("<img src=x>");
  const links = [...dom.querySelectorAll(".contents a")];
  expect(links.map((a) => a.textContent)).toEqual([
    "A",
    "A",
    "A-2",
    "location",
    "引用",
  ]);
  const ids = links.map((a) => a.getAttribute("href")!.slice(1));
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.map((id) => dom.getElementById(id)?.textContent)).toEqual(
    links.map((a) => a.textContent),
  );
  expect(dom.querySelector(".contents h2")?.textContent).toBe("目录");
  expect(html).toContain("default-src 'none'");
});
it("omits empty contents with a finding", async () => {
  const source = "No headings";
  const result = createStaticHtmlExport(
    await createDocumentPayload(source, { docId: "empty" }),
    source,
    zhCN,
    { paper: "", margin: "", contents: true },
  );
  expect(result.html).not.toContain("<nav");
  expect(result.warnings).toContain(zhCN.emptyContents);
});
it("creates fresh standalone copies of all built-in bilingual templates", async () => {
  const shell = readFileSync("dist/html/starter.en.yeli.html", "utf8");
  const ids = new Set<string>();
  for (const lang of ["en", "zh-CN"] as const)
    for (const [i, item] of templates.entries()) {
      const saved = await buildTemplateCopy(i, lang, shell);
      expect(projectShell(saved.artifact).hash).toBe(projectShell(shell).hash);
      expect(saved.payload.manifest.metadata).toMatchObject({
        title: item[lang][0],
        lang,
      });
      expect(decodeMarkdown(saved.payload.markdown)).toContain(item[lang][2]);
      expect(saved.payload.settings).toEqual({ theme: item.theme });
      expect(saved.payload.assets).toEqual([]);
      expect(saved.payload.revision).toBe(1);
      ids.add(saved.payload.docId);
    }
  expect(ids.size).toBe(6);
});
