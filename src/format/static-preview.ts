import { displayTheme, storedTheme } from "../document/theme.ts";
import { indexFrontmatter } from "../document/frontmatter.ts";
import type { YeliDocumentPayload } from "../document/model.ts";
import { en, type Labels } from "../i18n/en.ts";
import { renderDocumentMarkdown } from "../render/markdown.ts";
import { validateAssets } from "./assets.ts";
import {
  buildStaticPreviewHtml,
  escapePublicationHtml,
} from "./static-shell-preview.ts";

export { buildStaticPreviewHtml };

const SAFE_RENDERED_IMAGE_TYPES = new Set([
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function embeddedAssetUrl(
  payload: YeliDocumentPayload,
  destination: string,
  assetsValidated: boolean,
): string | null {
  if (!destination.startsWith("yeli-asset:")) return null;
  if (!assetsValidated) return null;
  const id = destination.slice("yeli-asset:".length);
  const asset = payload.assets.find((candidate) => candidate.id === id);
  if (!asset || !SAFE_RENDERED_IMAGE_TYPES.has(asset.mimeType)) return null;
  return `data:${asset.mimeType};base64,${asset.data}`;
}

export interface PrintLayout {
  paper: string;
  margin: string;
  font?: string;
  cover?: boolean;
  contents?: boolean;
  header?: boolean;
  footer?: boolean;
  numbers?: boolean;
}
export const defaultLayout: PrintLayout = { paper: "", margin: "" };
export function printFont(layout: PrintLayout) {
  return layout.font === "10" || layout.font === "12" || layout.font === "14"
    ? layout.font
    : "11";
}
export function marginText(value: string, width: number) {
  const chars = Array.from(value.slice(0, 120).trim().replace(/\s+/gu, " "));
  return chars.length > width
    ? chars.slice(0, width - 1).join("") + "…"
    : chars.join("");
}
export function pageRule(layout: PrintLayout, title = "", footer = "") {
  const size =
    layout.paper === "A4" || layout.paper === "Letter"
      ? `size:${layout.paper};`
      : "";
  const margin = ["10", "15", "20", "25"].includes(layout.margin)
    ? `margin:${layout.margin}mm;`
    : layout.header || layout.footer || layout.numbers
      ? "margin:15mm;"
      : "";
  // Encode each code point, including HTML terminators, quotes and newlines.
  const box = (position: string, value: string, width: number) => {
    const text = Array.from(marginText(value, width));
    const content = text
      .map((c) => "\\" + c.codePointAt(0)!.toString(16) + " ")
      .join("");
    return `@${position}{font:9pt/1.2 system-ui;white-space:nowrap;content:"${content}"}`;
  };
  const boxes =
    (layout.header ? box("top-left", title, 32) : "") +
    (layout.footer ? box("bottom-left", footer, 26) : "") +
    (layout.numbers
      ? "@bottom-right{font:9pt system-ui;content:counter(page)}"
      : "");
  return size || margin || boxes ? `@page{${size}${margin}${boxes}}` : "";
}

export interface StaticHtmlExport {
  footer?: string;
  filename: string;
  html: string;
  warnings: string[];
}

export function createStaticHtmlExport(
  payload: YeliDocumentPayload,
  source: string,
  labels: Pick<
    Labels,
    "imageNotLoaded" | "exportImageUnavailable" | "exportImagesInvalid"
  > &
    Partial<
      Pick<Labels, "footnotesSupplement" | "printContents" | "emptyContents">
    > = en,
  layout: PrintLayout = defaultLayout,
): StaticHtmlExport {
  const theme = displayTheme(storedTheme(payload.settings));
  const assetFindings = validateAssets(payload);
  const assetsValidated = !assetFindings.some(
    (finding) => finding.severity === "error",
  );
  const omitted = new Set<string>();
  const headings: { id: string; level: number; text: string }[] = [];
  const publication =
    layout.cover || layout.contents || layout.header || layout.footer;
  const rendered = renderDocumentMarkdown(source, {
    ...(publication ? { publicationHeadings: headings } : {}),
    eagerImages: true,
    imageUnavailableLabel: labels.imageNotLoaded,
    ...(labels.footnotesSupplement
      ? { footnotesSupplementLabel: labels.footnotesSupplement }
      : {}),
    resolveImage(destination) {
      const url = embeddedAssetUrl(payload, destination, assetsValidated);
      if (!url && (assetsValidated || !destination.startsWith("yeli-asset:")))
        omitted.add(destination);
      return url;
    },
  });
  const metadata = publication
    ? indexFrontmatter(source).metadata
    : payload.manifest.metadata;
  const title = publication
    ? metadata.title?.trim() ||
      headings.find((h) => h.level === 1)?.text ||
      "Yeli document"
    : (metadata.title ?? "Yeli document");
  const authors = metadata.authors?.join(" · ");
  const escape = escapePublicationHtml;
  const cover = layout.cover
    ? [authors, metadata.tags?.join(" · ")]
        .filter(Boolean)
        .map((value) => `<p>${escape(value!)}</p>`)
        .join("")
    : "";
  const contents =
    layout.contents && headings.length
      ? `<nav class="contents"><h2>${escape(labels.printContents ?? en.printContents)}</h2><ol>${headings.map((h) => `<li class="depth-${h.level}"><a href="#${escape(h.id)}">${escape(h.text)}</a></li>`).join("")}</ol></nav>`
      : "";
  const filename = `${title.replace(/[\\/:*?"<>|]/gu, "-").trim() || "document"}.html`;
  const warnings = [...omitted].map((destination) =>
    labels.exportImageUnavailable.replace("{image}", () =>
      destination.slice(0, 120),
    ),
  );
  if (!assetsValidated) {
    warnings.unshift(labels.exportImagesInvalid);
  }
  if (layout.contents && !contents)
    warnings.push(labels.emptyContents ?? en.emptyContents);
  return {
    filename,
    ...(layout.footer
      ? { footer: authors || metadata.description || title }
      : {}),
    warnings,
    html: `<!doctype html>
<html lang="${escapePublicationHtml(payload.manifest.metadata.lang ?? "en")}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'">
  <title>${escapePublicationHtml(title)}</title>
  <style>
    body{max-width:740px;margin:0 auto;padding:clamp(24px,6vw,64px) clamp(16px,4vw,32px);color:#182443;background:#fff;font:16px/1.8 system-ui,sans-serif;overflow-wrap:anywhere;line-break:strict;text-autospace:normal}
    .document-heading{margin-bottom:2em;padding-bottom:1.25em;border-bottom:1px solid #dde2ec}
    .document-heading h1{margin:0;font-size:clamp(1.9em,5vw,2.4em)}
    .document-heading p{margin:.65em 0 0;color:#52627d}
    h1,h2,h3,h4,h5,h6{line-height:1.3;margin:1.6em 0 .5em;text-wrap:balance}
    p{margin:0 0 1em;text-wrap:pretty}
    a{color:#285bb9;text-underline-offset:.15em}
    ul,ol{padding-inline-start:1.6em}
    .task-list-item{list-style:none;margin-left:-1.3em}
    img{display:block;max-width:100%;height:auto;margin:auto}
    p:has(>img)+p>em:only-child{display:block;color:#53637b;font-size:.875em}
    .blocked-media{display:inline-block;max-width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #ead8b8;border-radius:7px;background:#fff8e9}
    pre{overflow:auto;padding:1em;background:#f5f7fb;font-size:.9em;line-height:1.55}
    .table-scroll{overflow-x:auto;margin:1.25em 0}
    table{width:100%;border-collapse:collapse;font-size:.9em;line-height:1.55;font-variant-numeric:tabular-nums}
    th,td{min-width:5em;padding:.6em .8em;border:1px solid #dde2ec;vertical-align:top;text-align:left}
    th{background:#fff5ef}.align-center{text-align:center}.align-right{text-align:right}
    blockquote{margin:1.5em 0;padding-left:1em;border-left:3px solid #f06452}
    .footnotes{margin-top:1.8em;font-size:.9em;line-height:1.6;color:#4c5b74}
    .footnote-item,.footnote-extra{margin-bottom:.8em;scroll-margin-top:24px}
    .footnote-backref{white-space:nowrap}.footnote-ref{line-height:0}.footnote-label{font-weight:600}
    .footnotes-supplement{border-top:1px solid #e6e9f0;padding-top:16px}
    ${theme === "report" ? "body{line-height:1.6;font-variant-numeric:tabular-nums}h1,h2,h3{color:#16476b}.document-heading{border-bottom:3px solid #16476b}th{background:#e7f0f6}blockquote{border-color:#16476b}" : theme === "manuscript" ? "body{font-family:Georgia,'Songti SC',serif;line-height:2;color:#352e26}p{margin-bottom:1.35em}.document-heading{text-align:center}h2{letter-spacing:.04em}blockquote{border-color:#876949}" : ""}
    ${layout.cover ? ".cover{padding-top:18%;break-after:page}.cover h1{font-size:2.8em}" : ""}
    ${contents ? ".contents{break-after:page;margin-bottom:3em}.contents li{break-inside:avoid}.depth-2{margin-left:1em}.depth-3{margin-left:2em}.depth-4,.depth-5,.depth-6{margin-left:3em}" : ""}
    ${pageRule(layout, title, authors || metadata.description || title)}
    @media print{
      body{max-width:none;padding:0;font-size:${printFont(layout)}pt;line-height:${theme === "manuscript" ? 1.8 : theme === "report" ? 1.45 : 1.55};color:#111}
      header,h1,h2,h3,h4,h5,h6,hr,thead{break-after:avoid}
      p,li{orphans:3;widows:3}
      tr,img,.footnote-item,.footnote-extra{break-inside:avoid}
      img{max-height:75vh;object-fit:contain}
      p:has(>img):has(+p>em:only-child){break-after:avoid}
      a,.footnotes{color:inherit}.footnote-backref{text-decoration:none}
      pre,.table-scroll{overflow:visible}
      pre,code{white-space:pre-wrap;overflow-wrap:anywhere}
      pre{padding:.6em;border:1px solid #dde2ec;break-inside:auto}
      table{table-layout:fixed;font-size:9pt}
      thead{display:table-header-group;break-inside:avoid}
      th,td{min-width:0;padding:.35em;overflow-wrap:anywhere}
    }
  </style>
</head>
<body><main><header class="document-heading${layout.cover ? " cover" : ""}"><h1>${escapePublicationHtml(title)}</h1>${metadata.description ? `<p>${escapePublicationHtml(metadata.description)}</p>` : ""}${cover}</header>${contents}${rendered}</main></body>
</html>
`,
  };
}
