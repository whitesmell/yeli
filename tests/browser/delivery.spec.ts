import { expect, test } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { abnormal } from "../fixtures/delivery.ts";
import { parseYeliArtifact } from "../../src/format/parse.ts";
import { projectShell } from "../../src/integrity/shell-projection.ts";

const template = resolve("dist/html/starter.zh-CN.yeli.html");

test("image check is read-only, offline and keyboard dismissible", async ({
  page,
}) => {
  const remote: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/u.test(r.url())) remote.push(r.url());
  });
  await page.route(/^https?:/u, (route) => route.abort());
  await page.goto(pathToFileURL(template).href);
  await page.locator('input[type="file"]').setInputFiles({
    name: "mixed.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(abnormal),
  });
  await expect(page.locator(".read-document")).toContainText("remote");
  const menu = page.locator("[data-more-trigger]");
  await menu.click();
  await page.locator('[data-menu-action="check-images"]').click();
  const dialog = page.getByRole("dialog", { name: "分享前检查图片" });
  await expect(dialog.locator("dd")).toHaveText(["0", "1", "2", "3"]);
  await expect(dialog.locator("li").last()).toContainText("第 6 行");
  await expect(dialog).toContainText("资源校验未通过");
  await expect(dialog.getByRole("button")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.locator("ol")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await menu.click();
  const pending = page.waitForEvent("download");
  await page.locator('[data-menu-action="export-markdown"]').click();
  expect(readFileSync(await (await pending).path(), "utf8")).toBe(abnormal);
  expect(remote).toEqual([]);
});

test("synthetic helper import → browser edit and image → guarded file patch", async ({
  browserName,
  page,
}, info) => {
  const input = info.outputPath("agent.md"),
    draft = info.outputPath("draft.yeli.html"),
    saved = info.outputPath("human.yeli.html"),
    insertion = info.outputPath("patch.md");
  const helper = (...args: string[]) => {
    const run = spawnSync(process.execPath, ["scripts/yeli.ts", ...args], {
      encoding: "utf8",
    });
    return JSON.parse(run.status === 0 ? run.stdout : run.stderr) as Record<
      string,
      unknown
    >;
  };
  const original =
    '---\ntitle: 接续测试\nlang: zh-CN\ncustom: "  untouched  " # preserve\n---\n\nHuman draft\n\nAgent draft\n\n![chart](./sample.gif)\n\nEscaped &amp; \\*literal\\*  \nend\n';
  writeFileSync(input, original);
  expect(
    helper("import", input, "--template", template, "--output", draft),
  ).toMatchObject({ ok: true, document: { revision: 1 } });
  writeFileSync(insertion, "Agent first pass\n");
  const patch = [
    "--start-line",
    "9",
    "--delete-count",
    "1",
    "--insert-file",
    insertion,
  ];
  expect(
    helper(
      "patch",
      draft,
      ...patch,
      "--expected-revision",
      "1",
      "--updated-by",
      "synthetic/helper",
      "--change-summary",
      "First pass",
    ),
  ).toMatchObject({ ok: true, revision: 2 });
  const before = await parseYeliArtifact(readFileSync(draft, "utf8"));
  if (!before.ok) throw new Error("Invalid helper draft");
  expect(before.freshness.agentSummary.status).toBe("fresh");
  const requests: string[] = [];
  await page.route(/^https?:/u, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  if (browserName !== "webkit") await page.context().setOffline(true);
  await page.goto(pathToFileURL(draft).href);
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  await page
    .locator('[data-block-kind="paragraph"] [contenteditable="true"]')
    .filter({ hasText: "Human draft" })
    .fill("Human review");
  await page.locator(".image-selection-button").click();
  const gif = "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  await page.getByLabel("替换图片").setInputFiles({
    name: "synthetic.gif",
    mimeType: "image/gif",
    buffer: Buffer.from(gif, "base64"),
  });
  await expect(page.locator(".document-figure img")).toHaveAttribute(
    "src",
    `data:image/gif;base64,${gif}`,
  );
  await page.locator("[data-more-trigger]").click();
  const pending = page.waitForEvent("download");
  await page.locator('[data-menu-action="save-copy"]').click();
  await (await pending).saveAs(saved);
  const bytes = readFileSync(saved, "utf8");
  const human = await parseYeliArtifact(bytes);
  if (!human.ok) throw new Error("Invalid human save");
  expect(human.markdown).toBe(
    original
      .replace("Human draft", "Human review")
      .replace("Agent draft", "Agent first pass")
      .replace("./sample.gif", `yeli-asset:${human.payload.assets[0]!.id}`),
  );
  expect(projectShell(bytes).hash).toBe(
    projectShell(readFileSync(template, "utf8")).hash,
  );
  expect(helper("pre-read", saved)).toMatchObject({
    ok: true,
    freshness: { agentSummary: "stale" },
  });
  writeFileSync(insertion, "Agent second pass\n");
  for (const [flag, value, code] of [
    ["--expected-revision", "2", "REVISION_MISMATCH"],
    ["--expected-hash", before.freshness.sourceHash, "SOURCE_HASH_MISMATCH"],
  ] as const) {
    expect(helper("patch", saved, ...patch, flag, value)).toMatchObject({
      ok: false,
      error: { code },
    });
    expect(readFileSync(saved, "utf8")).toBe(bytes);
  }
  expect(
    helper(
      "patch",
      saved,
      ...patch,
      "--expected-hash",
      human.freshness.sourceHash,
    ),
  ).toMatchObject({
    ok: true,
    revision: human.payload.revision + 1,
    changedLines: { startLine: 9, deleteCount: 1, insertedCount: 1 },
    shell: { stable: true },
  });
  const after = await parseYeliArtifact(readFileSync(saved, "utf8"));
  if (!after.ok) throw new Error("Invalid helper continuation");
  expect(after.markdown).toBe(
    human.markdown.replace("Agent first pass", "Agent second pass"),
  );
  expect(after.payload.assets).toEqual(human.payload.assets);
  expect(after.payload.assets[0]?.data).toBe(gif);
  expect(after.boundary.prefix).toBe(human.boundary.prefix);
  expect(after.boundary.suffix).toBe(human.boundary.suffix);
  expect(after.freshness.manifest.status).toBe("fresh");
  expect(after.freshness.agentSummary.status).toBe("stale");
  expect(after.payload.agentSummary).toEqual(before.payload.agentSummary);
  expect(requests).toEqual([]);
});
