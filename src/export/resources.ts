import MarkdownIt from "markdown-it";
import { markdownBodyStart } from "../document/frontmatter.ts";
import type { YeliAsset } from "../document/model.ts";
import { assetReferencesFromMarkdown } from "../document/manifest.ts";
import { installFootnotes } from "../editor/footnotes.ts";
import { validateAssetSet } from "../format/assets.ts";

import type { SourceRange } from "../editor/source-ranges.ts";

interface Target {
  range: SourceRange;
  referenceTitle?: string;
}
export function replaceImageTarget(target: Target, destination: string) {
  if (target.referenceTitle === undefined) return destination;
  const title = target.referenceTitle.replace(/[\\"]/gu, (char) => "\\" + char);
  return "(" + destination + (title ? ' "' + title + '"' : "") + ")";
}

export type ImageKind = "embedded" | "remote" | "relative" | "invalid";
export interface ImageReference {
  line: number;
  label: string;
  kind: ImageKind;
}

function classify(destination: string, images: Set<string>): ImageKind {
  if (!destination || destination.startsWith("#")) return "invalid";
  if (destination.startsWith("yeli-asset:"))
    return images.has(destination.slice("yeli-asset:".length))
      ? "embedded"
      : "invalid";
  if (/^(?:https?:)?\/\//iu.test(destination)) {
    try {
      const url = new URL(destination, "https://example.invalid/");
      return url.hostname ? "remote" : "invalid";
    } catch {
      return "invalid";
    }
  }
  return /^[a-z][\w+.-]*:/iu.test(destination) ? "invalid" : "relative";
}

// Parse the live source only on request. Never resolve a path or probe a URL.
export const locationPageSize = 100;
export function inspectImages(
  source: string,
  assets: readonly YeliAsset[],
  page = 0,
) {
  let total = 0;
  const firstIndex = page * locationPageSize;
  const findings = validateAssetSet(
    assets,
    assetReferencesFromMarkdown(source),
  );
  const invalid = new Set<string>();
  for (const finding of findings) {
    const match = /^\$\.assets\[(\d+)\]/u.exec(finding.path);
    if (match) invalid.add(assets[Number(match[1])]!.id);
  }
  const images = new Set(
    assets
      .filter(
        (a) =>
          !invalid.has(a.id) &&
          /^image\/(?:png|gif|jpeg|webp)$/u.test(a.mimeType),
      )
      .map((a) => a.id),
  );
  const details: { destination: string; target?: Target }[] = [];
  const uses = new Map<string, number[]>();
  const references: ImageReference[] = [];
  const counts = { embedded: 0, remote: 0, relative: 0, invalid: 0 };
  const parser = new MarkdownIt({ html: false, linkify: false })
    .use(installFootnotes)
    .disable("footnote_tail");
  // Wrap the active image rule so code spans, escaped examples and repeated
  // destinations cannot be mistaken for the selected token.
  const spans = new WeakMap<
    object,
    { src: string; from: number; to: number; endLabel: number }
  >();
  const marker = () => false;
  const ruler = parser.inline.ruler;
  ruler.before("image", "image_position", marker);
  const rules = ruler.getRules("");
  const imageRule = rules[rules.indexOf(marker) + 1]!;
  ruler.at("image", (state, silent) => {
    const from = state.pos;
    if (!imageRule(state, silent)) return false;
    if (!silent) {
      const token = state.tokens.at(-1)!;
      spans.set(token, {
        src: state.src,
        from,
        to: state.pos,
        endLabel: from + 2 + token.content.length + 1,
      });
    }
    return true;
  });
  const lines = source.split("\n");
  let cursor = 0;
  const starts = lines.map((text) => {
    const value = cursor;
    cursor += text.length + 1;
    return value;
  });
  // Recognize explicit unresolved labels and rejected destinations as findings.
  // This parser produces no HTML and never changes the rendering policy.
  parser.inline.ruler.after("image", "missing_image", (state, silent) => {
    const pos = state.pos;
    if (!state.src.startsWith("![", pos)) return false;
    const end = state.md.helpers.parseLinkLabel(state, pos + 1, false);
    if (end < 0 || !["[", "("].includes(state.src[end + 1] ?? "")) return false;
    if (!silent)
      state.push("missing_image", "", 0).content = state.src.slice(
        pos + 2,
        end,
      );
    state.pos = end + 1;
    return true;
  });
  const start = markdownBodyStart(source);
  const offset = 1 + (source.slice(0, start).match(/\n/gu)?.length ?? 0);
  let line = offset;
  for (const block of parser.parse(source.slice(start), {})) {
    if (block.map) line = offset + block.map[0];
    if (block.type !== "inline") continue;
    const base = line;
    for (const token of block.children ?? []) {
      if (token.type === "softbreak" || token.type === "hardbreak") line++;
      if (token.type !== "image" && token.type !== "missing_image") continue;
      const destination = String(token.attrGet("src") ?? "");
      const kind = classify(destination, images);
      const span = spans.get(token);
      const visible =
        total++ >= firstIndex && references.length < locationPageSize;
      let target: Target | undefined;
      if (span && visible) {
        const { src, from, to, endLabel } = span;
        const rowStart = src.lastIndexOf("\n", from) + 1;
        const row = src.slice(
          rowStart,
          src.indexOf("\n", from) < 0 ? src.length : src.indexOf("\n", from),
        );
        line = base + (src.slice(0, from).match(/\n/gu)?.length ?? 0);
        const original = lines[line - 1] ?? "";
        const column = original.indexOf(row);
        if (
          column >= 0 &&
          column === original.lastIndexOf(row) &&
          to <= rowStart + row.length &&
          src[endLabel - 1] === "]"
        ) {
          const offset = starts[line - 1]! + column - rowStart;
          if (src[endLabel] === "(") {
            let first = endLabel + 1;
            while (first < to && /[ \t]/u.test(src[first]!)) first++;
            const parsed = parser.helpers.parseLinkDestination(src, first, to);
            if (parsed.ok && parser.normalizeLink(parsed.str) === destination)
              target = {
                range: { from: offset + first, to: offset + parsed.pos },
              };
          } else if (!/[\r\n]/u.test(String(token.attrGet("title") ?? ""))) {
            target = {
              range: { from: offset + endLabel, to: offset + to },
              referenceTitle: String(token.attrGet("title") ?? ""),
            };
          }
        }
      }
      if (kind === "embedded") {
        const id = destination.slice("yeli-asset:".length);
        if (!uses.has(id)) uses.set(id, []);
        uses.get(id)!.push(line);
      }
      if (visible) details.push({ destination, ...(target ? { target } : {}) });
      counts[kind]++;
      if (visible)
        references.push({
          kind,
          line,
          label: (token.content || destination).slice(0, 96),
        });
    }
  }
  return {
    total,
    details,
    uses,
    counts,
    references,
    limited:
      Object.values(counts).reduce((a, b) => a + b, 0) > references.length,
    assetsInvalid: findings.length > 0,
  };
}
