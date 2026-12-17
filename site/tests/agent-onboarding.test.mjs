import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit, expect } from "@playwright/test";
import { parseYeliArtifact } from "../../src/format/parse.ts";
import { projectShell } from "../../src/integrity/shell-projection.ts";

const root = path.resolve(import.meta.dirname, "../..");
const output = path.join(root, "dist/site");

async function editReportAndReopen(page, locale, embedded = false) {
  const file = `report.${locale}.yeli.html`;
  const original = fs.readFileSync(path.join(output, file), "utf8");
  const parsed = await parseYeliArtifact(original);
  assert.ok(parsed.ok);
  const requests = [];
  const captures = ["editor.webp", "editor.en.webp"].map(
    (name) => new URL("assets/homepage/" + name, page.url()).href,
  );
  const record = (req) => {
    // Changing the homepage language can reload its own localized screenshot.
    if (
      req.method() === "GET" &&
      captures.includes(req.url()) &&
      req.frame() === page.mainFrame()
    )
      return;
    if (/^https?:/u.test(req.url())) requests.push([req.method(), req.url()]);
  };
  let report;
  if (embedded) {
    page.on("request", record);
    await expect(page.locator("#trial iframe")).toHaveCount(0);
    const start = page.locator("#start-trial");
    await start.focus();
    await start.press("Enter");
    const frame = page.locator(`#trial iframe[lang="${locale}"]`);
    await expect(frame).toHaveAttribute(
      "sandbox",
      "allow-scripts allow-downloads",
    );
    await expect(frame).toHaveAttribute("src", file);
    await frame.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await expect(frame).toBeInViewport();
    report = frame.contentFrame();
    await expect(report.locator(".read-heading")).toBeVisible();
    assert.equal(
      await report.locator("body").evaluate(() => {
        try {
          return globalThis.localStorage.length >= 0;
        } catch {
          return false;
        }
      }),
      false,
    );
    await expect(report.locator('input[type="file"]:enabled')).toHaveCount(0);
    assert.equal(
      await report.locator("body").evaluate(() => globalThis.origin),
      "null",
    );
  } else {
    const opened = page.waitForEvent("popup");
    await page.locator(".hero-actions [data-report]").click();
    report = await opened;
    await report.waitForURL((url) => url.pathname.endsWith("/" + file));
  }
  const title = parsed.payload.manifest.metadata.title;
  await expect(report.locator(".read-heading h1")).toHaveText(title);
  await expect(report.locator(".footnote-item")).toHaveCount(2);
  await expect(report.locator(".read-document td").first()).toHaveText("01");
  assert.equal(
    await report
      .locator(".read-surface")
      .evaluate((el) => el.scrollWidth > el.clientWidth),
    false,
  );
  const picture = report.locator(".read-document img");
  await picture.scrollIntoViewIfNeeded();
  await expect
    .poll(() => picture.evaluate((el) => el.naturalWidth))
    .toBeGreaterThan(0);
  await picture.evaluate((el) => el.decode());
  assert.ok(
    await picture.evaluate(
      (el) =>
        Math.abs((el.width * el.naturalHeight) / el.naturalWidth - el.height) <
        2,
    ),
  );
  await report.locator(".primary-mode-switch button:last-child").click();
  const updated = title + " v2";
  const titleInput = report.locator(".document-title-input");
  await titleInput.click();
  await titleInput.fill(updated);
  await titleInput.press("Tab");
  await expect(report.locator(".topbar-title-input")).toHaveValue(updated);
  if (embedded) {
    await page.locator("#start-trial").press("Space");
    await page.locator("#start-trial").press("Enter");
    if (page.viewportSize().width === 320) {
      const other = locale === "en" ? "zh-CN" : "en";
      await page.locator("#language").selectOption(other);
      const alternate = page.locator(`#trial iframe[lang="${other}"]`);
      await expect(alternate).toHaveAttribute(
        "src",
        `report.${other}.yeli.html`,
      );
      await expect(
        alternate.contentFrame().locator(".read-heading"),
      ).toBeVisible();
      await page.locator("#language").selectOption(locale);
    }
    await page
      .locator("#trial")
      .evaluate((el) =>
        el.scrollIntoView({ block: "center", behavior: "instant" }),
      );
    await expect(titleInput).toHaveValue(updated);
    if (process.env.YELI_SITE_EVIDENCE_DIR) {
      const folder = process.env.YELI_SITE_EVIDENCE_DIR;
      fs.mkdirSync(folder, { recursive: true });
      await page.locator("#trial").screenshot({
        path: path.join(
          folder,
          `trial-${page.context().browser().browserType().name()}-${locale}-${page.viewportSize().width}.png`,
        ),
      });
    }
  }
  await report.locator("[data-more-trigger]").click();
  if (embedded)
    await expect(report.locator('[data-menu-action="open"]')).toHaveCount(0);
  const pending = (embedded ? page : report).waitForEvent("download", {
    timeout: 10000,
  });
  await report.locator('[data-menu-action="save-copy"]').click();
  const download = await pending;
  assert.match(download.suggestedFilename(), /\.yeli\.html$/);
  const pathOnDisk = await download.path();
  const saved = fs.readFileSync(pathOnDisk, "utf8");
  const next = await parseYeliArtifact(saved);
  assert.ok(next.ok);
  assert.equal(
    next.markdown,
    parsed.markdown.replace(title, JSON.stringify(updated)),
  );
  assert.deepEqual(next.payload.assets, parsed.payload.assets);
  assert.equal(projectShell(original).hash, projectShell(saved).hash);
  if (embedded) {
    page.off("request", record);
    for (const frame of page
      .frames()
      .filter((f) => f.parentFrame() === page.mainFrame()))
      assert.deepEqual(
        await frame.evaluate(() => globalThis.__trialAccess),
        [],
      );
    const expected = [["GET", new URL(file, page.url()).href]];
    if (page.viewportSize().width === 320)
      expected.push([
        "GET",
        new URL(
          `report.${locale === "en" ? "zh-CN" : "en"}.yeli.html`,
          page.url(),
        ).href,
      ]);
    assert.deepEqual(requests, expected);
  }
  const browser = page.context().browser();
  // WebKit's offline emulation also blocks file:// navigations. Deny and
  // count HTTP(S) requests in every engine, including during navigation.
  const offline = await browser.newContext({
    offline: browser.browserType().name() !== "webkit",
    serviceWorkers: "block",
    locale,
  });
  try {
    await offline.route(/^https?:/u, (route) => route.abort());
    const reopened = await offline.newPage();
    const requests = [];
    reopened.on("request", (req) => {
      if (/^https?:/.test(req.url())) requests.push(req.url());
    });
    // Playwright stores downloads under opaque names. Restore the HTML extension.
    const local = pathOnDisk + ".yeli.html";
    await download.saveAs(local);
    try {
      await reopened.goto(pathToFileURL(fs.realpathSync(local)).href);
      await expect(reopened.locator(".read-heading h1")).toHaveText(updated);
      await reopened.locator(".document-image").scrollIntoViewIfNeeded();
      await reopened.locator(".document-image").evaluate((el) => el.decode());
      await reopened.locator(".primary-mode-switch button:last-child").click();
      await expect(reopened.locator(".document-title-input")).toHaveValue(
        updated,
      );
      assert.deepEqual(requests, []);
    } finally {
      fs.unlinkSync(local);
    }
  } finally {
    await offline.close();
    if (!embedded) await report.close();
  }
}

test("the public Skill is the exact canonical Skill and is discoverable", () => {
  assert.deepEqual(
    fs.readFileSync(path.join(output, "skill.md")),
    fs.readFileSync(path.join(root, "skills/yeli/SKILL.md")),
  );
  const release = JSON.parse(
    fs.readFileSync(path.join(output, "release.json"), "utf8"),
  );
  assert.equal(release.agentSkill, "skill.md");
});

test(
  "hero supports bilingual report edits, offline reopening and copying the Agent instruction",
  { timeout: 90_000 },
  async () => {
    const server = http.createServer((request, response) => {
      const url = new URL(request.url, "http://localhost");
      const relative = url.pathname.replace(/^\/yeli\//, "");
      const file = path.resolve(output, relative || "index.html");
      if (!file.startsWith(output + path.sep) || !fs.existsSync(file)) {
        response.writeHead(404).end();
        return;
      }
      response.setHeader(
        "Content-Type",
        file.endsWith(".md")
          ? "text/plain; charset=utf-8"
          : "text/html; charset=utf-8",
      );
      response.end(fs.readFileSync(file));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}/yeli/`;
    const errors = [];
    try {
      for (const [engine, browserType] of [
        ["chromium", chromium],
        process.env.YELI_SITE_SECOND_BROWSER === "webkit"
          ? ["webkit", webkit]
          : ["firefox", firefox],
      ]) {
        const browser = await browserType.launch(
          engine === "firefox" && process.env.YELI_FIREFOX_EXECUTABLE
            ? { executablePath: process.env.YELI_FIREFOX_EXECUTABLE }
            : {},
        );
        try {
          for (const locale of ["zh-CN", "en"]) {
            for (const transport of ["http", "file"]) {
              for (const width of [320, 1440]) {
                const context = await browser.newContext({
                  viewport: { width, height: 1040 },
                });
                await context.addInitScript(() => {
                  // Observe actual calls. Invoking databases() as a probe in a
                  // sandbox can itself cause a Chromium unhandled rejection.
                  if (globalThis.self !== globalThis.top) {
                    globalThis.__trialAccess = [];
                    const db = globalThis.IDBFactory?.prototype;
                    if (db) {
                      const open = db.open;
                      db.open = function (...args) {
                        globalThis.__trialAccess.push("indexedDB.open");
                        return Reflect.apply(open, this, args);
                      };
                    }
                    for (const key of [
                      "showOpenFilePicker",
                      "showSaveFilePicker",
                      "showDirectoryPicker",
                    ]) {
                      const picker = globalThis[key];
                      if (picker)
                        globalThis[key] = function (...args) {
                          globalThis.__trialAccess.push(key);
                          return Reflect.apply(picker, this, args);
                        };
                    }
                  }
                  Object.defineProperty(navigator, "clipboard", {
                    configurable: true,
                    value: {
                      writeText: async (text) => {
                        globalThis.__copiedInstruction = text;
                      },
                    },
                  });
                });
                const page = await context.newPage();
                page.on("pageerror", (error) => errors.push(error.message));
                const url =
                  transport === "http"
                    ? `${base}?lang=${locale}`
                    : `${pathToFileURL(path.join(output, "index.html")).href}?lang=${locale}`;
                await page.goto(url);
                await expect(page.locator("html")).toHaveAttribute(
                  "lang",
                  locale,
                );
                const receipt = JSON.parse(
                  fs.readFileSync(
                    path.join(output, `handoff.${locale}.json`),
                    "utf8",
                  ),
                );
                await expect(page.locator('[data-run="pre"]')).toContainText(
                  receipt.before.sourceHash.slice(0, 10),
                );
                await expect(page.locator('[data-run="proof"]')).toContainText(
                  receipt.conflict.error.code,
                );
                await expect(page.locator('[data-run="insert"]')).toHaveText(
                  locale === "en"
                    ? "Verify page editing and source read/write."
                    : "验证页面编辑与原文读写。",
                );
                await expect(
                  page.locator('[data-handoff="after.yeli.html"]'),
                ).toHaveAttribute("href", `handoff.${locale}.after.yeli.html`);
                const instruction =
                  locale === "en"
                    ? "Read https://yeli.zetury.com/skill.md and follow the instructions to create and edit Yeli documents."
                    : "阅读 https://yeli.zetury.com/skill.md，按指引开始创建和编辑 Yeli 文档。";
                const prompt = page.locator("#agent-prompt");
                const copy = page.locator("#copy-agent-prompt");
                const status = page.locator("#agent-copy-status");
                await expect(prompt).toBeVisible();
                await expect(prompt).toHaveValue(instruction);
                await expect(copy).toHaveText(
                  locale === "en" ? "Copy instruction" : "复制指令",
                );
                const online = page.locator(".hero-actions .secondary");
                await expect(online).toHaveAttribute("href", "editor/");
                await expect(online).toHaveText(
                  locale === "en" ? "Edit online" : "在线编辑",
                );
                await expect(page.locator("#online-editor-guide")).toHaveText(
                  locale === "en"
                    ? "Create or open a local Markdown file. Content is not uploaded."
                    : "新建或打开本地 Markdown，内容不上传。",
                );
                assert.deepEqual(
                  await page
                    .locator(".hero-actions > *")
                    .evaluateAll((actions) =>
                      actions.map((el) => [
                        el.tagName,
                        el.classList.contains("primary"),
                      ]),
                    ),
                  [
                    ["A", true],
                    ["A", false],
                  ],
                );
                await expect(
                  page.locator(".hero-actions .primary"),
                ).toHaveAttribute("href", `report.${locale}.yeli.html`);
                await expect(
                  page.locator(".editor-link[data-demo]"),
                ).toHaveAttribute("href", `sample.${locale}.yeli.html`);
                await prompt.click();
                assert.deepEqual(
                  await prompt.evaluate((el) => [
                    el.selectionStart,
                    el.selectionEnd,
                  ]),
                  [0, instruction.length],
                );
                assert.equal(
                  await prompt.evaluate(
                    (el) => el.scrollHeight > el.clientHeight,
                  ),
                  false,
                  "Full instruction is visible",
                );
                if (engine === "chromium" && transport === "http") {
                  const evidence = path.resolve(
                    root,
                    process.env.YELI_SITE_EVIDENCE_DIR ??
                      "output/agent-copy-20261025",
                  );
                  fs.mkdirSync(evidence, { recursive: true });
                  await page.locator("h1").click();
                  await page.screenshot({
                    path: path.join(evidence, `${locale}-${width}.png`),
                  });
                }
                if (transport === "http")
                  await editReportAndReopen(page, locale);
                const actionsBeforeCopy = await page
                  .locator(".hero-actions")
                  .boundingBox();
                await copy.click();
                assert.equal(
                  await page.evaluate(() => globalThis.__copiedInstruction),
                  instruction,
                );
                await expect(copy).toHaveText(
                  locale === "en" ? "Copied" : "已复制",
                );
                await expect(status).toHaveText(
                  locale === "en"
                    ? "Copied. Paste it into your Agent's conversation."
                    : "已复制，粘贴到你的 Agent 对话中即可。",
                );
                assert.equal(
                  (await page.locator(".hero-actions").boundingBox()).y,
                  actionsBeforeCopy.y,
                  "Copy feedback does not move the actions",
                );
                const otherLocale = locale === "en" ? "zh-CN" : "en";
                await page.locator("#language").selectOption(otherLocale);
                await expect(
                  page.locator('[data-handoff="json"]'),
                ).toHaveAttribute("href", `handoff.${otherLocale}.json`);
                await expect(status).toHaveText("");
                await expect(prompt).toHaveValue(
                  otherLocale === "en" ? /^Read / : /^阅读 /,
                );
                await page.locator("#language").selectOption(locale);
                await expect(prompt).toHaveValue(instruction);
                await expect(copy).toHaveText(
                  locale === "en" ? "Copy instruction" : "复制指令",
                );
                await page.evaluate(() => {
                  navigator.clipboard.writeText = async () => {
                    throw new Error("denied");
                  };
                });
                await copy.click();
                await expect(prompt).toBeFocused();
                assert.deepEqual(
                  await prompt.evaluate((el) => [
                    el.selectionStart,
                    el.selectionEnd,
                  ]),
                  [0, instruction.length],
                );
                await expect(status).toHaveText(
                  locale === "en"
                    ? "Instruction selected. Copy it and paste it into your Agent's conversation."
                    : "已选中指令，请复制后粘贴到你的 Agent 对话中。",
                );
                await page.setViewportSize({ width, height: 760 });
                await expect(prompt).toBeVisible();
                assert.equal(
                  await prompt.evaluate(
                    (el) => el.scrollHeight > el.clientHeight,
                  ),
                  false,
                );
                assert.equal(
                  await page.evaluate(
                    () =>
                      globalThis.document.documentElement.scrollWidth >
                      globalThis.innerWidth,
                  ),
                  false,
                  `${engine} ${locale} ${transport}: horizontal overflow`,
                );
                if (
                  engine === "chromium" &&
                  transport === "http" &&
                  width === 1440
                ) {
                  await page.evaluate(() => {
                    navigator.clipboard.writeText = () =>
                      new Promise((resolve) => {
                        globalThis.__resolveCopy = resolve;
                      });
                  });
                  await copy.click();
                  await page.locator("#language").selectOption(otherLocale);
                  await page.evaluate(() => globalThis.__resolveCopy());
                  await expect(status).toHaveText("");
                  await expect(copy).toHaveText(
                    otherLocale === "en" ? "Copy instruction" : "复制指令",
                  );
                }
                if (transport === "http") {
                  await page.locator("#language").selectOption(locale);
                  await editReportAndReopen(page, locale, true);
                }
                await context.close();
              }
            }
          }
        } finally {
          await browser.close();
        }
      }
      assert.deepEqual(errors, []);
      const response = await fetch(`${base}skill.md`);
      assert.equal(response.status, 200);
      assert.equal(
        await response.text(),
        fs.readFileSync(path.join(root, "skills/yeli/SKILL.md"), "utf8"),
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  },
);
