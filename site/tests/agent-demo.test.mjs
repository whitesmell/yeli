import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseYeliArtifact } from "../../src/format/parse.ts";
import { patchDocumentLines } from "../../src/agent/operations.ts";

const hash = (value) => createHash("sha256").update(value).digest("hex");
for (const locale of ["en", "zh-CN"]) {
  test(`replay published ${locale} handoff and verify the receipt`, async () => {
    const read = (suffix) =>
      readFileSync(
        new URL(`../../dist/site/handoff.${locale}.${suffix}`, import.meta.url),
        "utf8",
      );
    const before = read("before.yeli.html"),
      after = read("after.yeli.html");
    const evidence = JSON.parse(read("json"));
    assert.equal(hash(before), evidence.before.sha256);
    assert.equal(hash(after), evidence.after.sha256);
    assert.equal(hash(after), evidence.afterConflictSha256);
    assert.equal(evidence.conflict.error.code, "REVISION_MISMATCH");
    const a = await parseYeliArtifact(before),
      b = await parseYeliArtifact(after);
    assert.ok(a.ok && b.ok);
    assert.equal(a.payload.revision, 2);
    assert.equal(b.payload.revision, 3);
    assert.equal(a.boundary.prefix, b.boundary.prefix);
    assert.equal(a.boundary.suffix, b.boundary.suffix);
    const shell = evidence.receipt.shell;
    assert.equal(hash(a.boundary.prefix), shell.prefixBefore);
    assert.equal(hash(b.boundary.suffix), shell.suffixAfter);
    const lines = b.markdown.split("\n");
    assert.notEqual(a.markdown.split("\n")[11], lines[11]);
    const patch = { startLine: 12, deleteCount: 1, insertLines: [lines[11]] };
    const replay = await patchDocumentLines(before, patch, {
      expectedRevision: 2,
    });
    assert.equal(replay.artifact, after);
    assert.deepEqual(replay.receipt.shell, shell);
    await assert.rejects(
      () => patchDocumentLines(after, patch, { expectedRevision: 2 }),
      { code: "REVISION_MISMATCH" },
    );
  });
}
