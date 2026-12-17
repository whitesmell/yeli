import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  getDocument,
  patchDocumentLines,
  setDocumentTheme,
} from "../../src/agent/operations.ts";
import {
  createDocumentPayload,
  type JsonObject,
} from "../../src/document/model.ts";
import {
  displayTheme,
  storedTheme,
  withTheme,
} from "../../src/document/theme.ts";
import { DocumentStore } from "../../src/document/store.ts";
import { createSavedArtifact } from "../../src/format/save.ts";
import {
  createStaticHtmlExport,
  pageRule,
} from "../../src/format/static-preview.ts";
import {
  inspectImages,
  replaceImageTarget,
} from "../../src/export/resources.ts";
import { projectShell } from "../../src/integrity/shell-projection.ts";

const releaseTemplate = readFileSync("dist/html/starter.en.yeli.html", "utf8");
const source = "---\ntitle: 'Keep' # untouched\n---\n\nBody  \n";
async function artifact(settings: JsonObject) {
  const payload = await createDocumentPayload(source, {
    docId: "test",
    settings,
    revision: 7,
  });
  return createSavedArtifact({ payload, source, releaseTemplate, revision: 7 });
}

it("binds portable changes to revision while leaving Markdown and immutable shell alone", async () => {
  const original = await artifact({ theme: "paper", extra: { keep: 1 } });
  const changed = await setDocumentTheme(original.artifact, "report", {
    expectedRevision: 7,
  });
  expect(changed.receipt).toMatchObject({
    revision: 8,
    sourceHash: original.payload.manifest.sourceHash,
    changedLines: { deleteCount: 0, insertedCount: 0 },
    shell: { stable: true, markerCount: 1 },
  });
  expect(changed.document.theme).toBe("report");
  expect(changed.markdown).toBe(source);
  await expect(
    setDocumentTheme(changed.artifact, "yeli", { expectedRevision: 7 }),
  ).rejects.toMatchObject({ code: "REVISION_MISMATCH" });
  await expect(
    setDocumentTheme(changed.artifact, "report", {
      expectedSourceHash: changed.receipt.sourceHash,
    }),
  ).rejects.toMatchObject({ code: "REVISION_REQUIRED" });
  await expect(
    setDocumentTheme(changed.artifact, "url(example)", { expectedRevision: 8 }),
  ).rejects.toMatchObject({ code: "THEME_INVALID" });
  const edited = await patchDocumentLines(
    changed.artifact,
    { startLine: 5, insertLines: ["Human"], deleteCount: 1 },
    { expectedRevision: 8 },
  );
  expect((await getDocument(edited.artifact)).payload.settings).toEqual({
    theme: "report",
    extra: { keep: 1 },
  });
  expect(projectShell(edited.artifact).hash).toEqual(
    projectShell(releaseTemplate).hash,
  );
});

it.each([
  {},
  { theme: "paper" },
  { theme: null },
  { theme: { custom: "</style><script>bad()</script>" } },
  { theme: "</script><style>body{display:none}</style>" },
] as JsonObject[])(
  "round trips inert legacy settings and restores them through theme history %#",
  async (fields) => {
    const settings = { ...fields, other: [true, 42] };
    const saved = await artifact(settings);
    const opened = await getDocument(saved.artifact);
    const theme = storedTheme(opened.payload.settings);
    expect(displayTheme(theme)).toBe("yeli");
    const store = new DocumentStore(source, 7, [], undefined, theme);
    const hash = store.getSnapshot().sourceHash;
    store.replaceDocument(source, [], "document:theme", "manuscript");
    expect(store.getSnapshot()).toMatchObject({
      dirty: true,
      revision: 8,
      theme: "manuscript",
      source,
      sourceHash: hash,
    });
    store.markClean();
    store.undo();
    const snapshot = store.getSnapshot();
    expect(snapshot).toMatchObject({
      dirty: true,
      revision: 9,
      theme,
      sourceHash: hash,
    });
    const round = await artifact(
      withTheme({ other: [true, 42], theme: "manuscript" }, snapshot.theme),
    );
    expect((await getDocument(round.artifact)).payload.settings).toEqual(
      settings,
    );
    expect(createStaticHtmlExport(round.payload, source).html).not.toMatch(
      /bad\(\)|display:none|<script/iu,
    );
    store.redo();
    expect(store.getSnapshot().theme).toBe("manuscript");
  },
);
it("keeps layout input out of CSS unless enumerated", () => {
  expect(pageRule({ paper: "A4;}", margin: "url(bad)" })).toBe("");
  expect(pageRule({ paper: "Letter", margin: "10" })).toBe(
    "@page{size:Letter;margin:10mm;}",
  );
});
it("maps the 101st image only, ignoring inline examples and preserving a shared definition", () => {
  const prefix = "![a](a.gif)\n".repeat(100);
  const text =
    prefix + '`![b][img]` ![b][img] ![b][img]\n\n[img]: ./map.gif "Map"';
  const { details, references, total } = inspectImages(text, [], 1);
  expect(total).toBe(102);
  expect(references[0]!.line).toBe(101);
  const target = details[0]!.target!;
  expect(
    text.slice(0, target.range.from) +
      replaceImageTarget(target, "asset") +
      text.slice(target.range.to),
  ).toBe(
    prefix +
      '`![b][img]` ![b](asset "Map") ![b][img]\n\n[img]: ./map.gif "Map"',
  );
});
