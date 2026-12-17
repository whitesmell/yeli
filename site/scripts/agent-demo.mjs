import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDocumentPayload } from "../../src/document/model.ts";
import { createSavedArtifact } from "../../src/format/save.ts";

const helper = fileURLToPath(new URL("../../scripts/yeli.ts", import.meta.url));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

export async function buildAgentDemo(locale, releaseTemplate) {
  const en = locale === "en";
  const lines = [
    "---",
    "lang: " + locale,
    en ? "title: Library handoff" : "title: 图书馆交接记录",
    "---",
    "",
    en ? "# Trial" : "# 试运行",
    "",
    en ? "Friday · Reading room" : "周五 · 阅览室",
    "",
    en ? "## Execution plan" : "## 执行计划",
    "",
    en ? "Verify reading and editing." : "验证可读与可改。",
    "",
    en ? "- [ ] Review with the librarian" : "- [ ] 和馆员核对结果",
    "",
  ];
  const source = lines.join("\n");
  const insert = en
    ? "Verify page editing and source read/write."
    : "验证页面编辑与原文读写。";
  const payload = await createDocumentPayload(source, {
    revision: 2,
    docId: "library-handoff-" + locale,
  });
  const before = (
    await createSavedArtifact({ source, payload, releaseTemplate, revision: 2 })
  ).artifact;
  const dir = mkdtempSync(join(tmpdir(), "yeli-demo-"));
  try {
    const run = (code, ...args) => {
      const result = spawnSync(process.execPath, [helper, ...args], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(result.status, code, result.stderr);
      return JSON.parse(code ? result.stderr : result.stdout);
    };
    const file = "draft.yeli.html";
    writeFileSync(join(dir, file), before);
    writeFileSync(join(dir, "line.md"), insert + "\n");
    const pre = run(0, "pre-read", file);
    const patch = [
      "patch",
      file,
      "--expected-revision",
      String(pre.revision),
      "--start-line",
      "12",
      "--delete-count",
      "1",
      "--insert-file",
      "line.md",
    ];
    const receipt = run(0, ...patch);
    const after = readFileSync(join(dir, file), "utf8");
    const result = run(0, "validate", file);
    assert.equal(result.ok, true);
    const conflict = run(1, ...patch);
    assert.equal(conflict.error.code, "REVISION_MISMATCH");
    assert.equal(readFileSync(join(dir, file), "utf8"), after);
    assert.equal(receipt.shell.prefixBefore, receipt.shell.prefixAfter);
    assert.equal(receipt.shell.suffixBefore, receipt.shell.suffixAfter);
    assert.equal(receipt.shell.markerCount, 1);
    assert.equal(receipt.revision, pre.revision + 1);
    assert.equal(receipt.sourceHash, hash(source.replace(lines[11], insert)));
    assert.equal(pre.sourceHash, hash(source));
    const evidence = {
      before: {
        revision: pre.revision,
        sourceHash: pre.sourceHash,
        sha256: hash(before),
      },
      patch,
      receipt,
      after: { sha256: hash(after), validated: result.ok },
      conflict,
      afterConflictSha256: hash(readFileSync(join(dir, file))),
    };
    return { before, after, insert, original: lines[11], evidence };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
