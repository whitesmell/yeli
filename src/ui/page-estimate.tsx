import { useEffect, useRef, useState } from "react";
import { marginText } from "../format/static-preview.ts";
import type {
  PrintLayout,
  StaticHtmlExport,
} from "../format/static-preview.ts";
import type { Labels } from "../i18n/en.ts";

// Use native column fragmentation for the same sanitized publication at print
// dimensions. Scaling only affects the outer paper, never its line breaks.
export function PageEstimate({
  artifact,
  layout,
  labels,
}: {
  artifact: StaticHtmlExport;
  layout: PrintLayout;
  labels: Labels;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState(0);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const host = root.current!;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    const doc = new DOMParser().parseFromString(artifact.html, "text/html");
    const main = doc.querySelector("main")!;
    main.inert = true;
    const [width, height] =
      layout.paper === "Letter" ? [816, 1056] : [794, 1123];
    const margin = Math.round((Number(layout.margin || 15) * 96) / 25.4);
    const step = width - 2 * margin;
    const depth = height - 2 * margin;
    // Firefox can ignore forced column breaks. Give each front section
    // its own fragmentation context, then join the measured strips.
    const sections: HTMLElement[] = [];
    for (const element of [
      ...main.querySelectorAll(":scope > .cover,:scope > .contents"),
    ]) {
      const section = document.createElement("div");
      if (
        element.matches(".contents") &&
        element.previousElementSibling?.matches(".document-heading")
      )
        section.append(element.previousElementSibling);
      section.append(element);
      sections.push(section);
    }
    if (
      main.textContent?.trim() ||
      main.querySelector("img,hr,input") ||
      !sections.length
    ) {
      const body = document.createElement("div");
      body.append(...main.childNodes);
      sections.push(body);
    }
    main.replaceChildren(...sections);
    const style = document.createElement("style");
    const [screen, print] = doc
      .querySelector("style")!
      .textContent.split("@media print{");
    style.textContent =
      (screen!.split("@page{")[0] + print!.trim().slice(0, -1))
        .replaceAll("body", ".paper")
        .replaceAll("break-after:page", "break-after:auto")
        .replaceAll("75vh", Math.floor(depth * 0.75) + "px") +
      `
      .paper{position:relative;box-sizing:content-box;transform-origin:top left;background:white;
        width:${step}px;height:${depth}px;padding:${margin}px;margin:0}
      main{height:100%;overflow:hidden;display:flex}
      main>div{flex:none;width:${step}px;column-width:${step}px;column-fill:auto;column-gap:0;height:100%}
      .running{position:absolute;display:flex;align-items:center;justify-content:space-between;
        font:9pt system-ui;height:${margin}px;width:${step}px}
      .running span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:85%}
      .document-heading h1{font-size:2.4em}.cover h1{font-size:2.8em}`;
    const paper = document.createElement("div");
    paper.className = "paper";
    paper.lang = doc.documentElement.lang;
    const running = (edge: "top" | "bottom", value: string) => {
      const line = document.createElement("div");
      line.className = "running";
      line.style[edge] = "0";
      const span = document.createElement("span");
      span.textContent = value;
      line.append(span);
      return line;
    };
    const footer = running(
      "bottom",
      layout.footer ? marginText(artifact.footer ?? "", 26) : "",
    );
    if (layout.numbers) footer.append(document.createElement("b"));
    paper.append(
      running("top", layout.header ? marginText(doc.title, 32) : ""),
      main,
      footer,
    );
    shadow.replaceChildren(style, paper);
    const resize = new ResizeObserver(() => {
      const factor = Math.min(1, host.clientWidth / width);
      paper.style.transform = "scale(" + factor + ")";
      host.style.height = height * factor + "px";
    });
    resize.observe(host);
    void Promise.allSettled([
      document.fonts.ready,
      ...Array.from(main.querySelectorAll("img"), (image) => image.decode()),
    ]).then(() => {
      if (!main.isConnected) return;
      const lengths = sections.map((section) =>
        Math.max(1, Math.round(section.scrollWidth / step)),
      );
      sections.forEach((section, i) => {
        section.style.marginRight = (lengths[i]! - 1) * step + "px";
      });
      setPages(lengths.reduce((sum, n) => sum + n, 0));
    });
    return () => {
      resize.disconnect();
      shadow.replaceChildren();
    };
  }, [artifact, layout]);
  const page = Math.min(index, Math.max(0, pages - 1));
  useEffect(() => {
    const shadow = root.current!.shadowRoot!;
    const main = shadow.querySelector("main")!;
    main.scrollLeft = page * main.clientWidth;
    const number = shadow.querySelector(".running b");
    if (number) number.textContent = String(page + 1);
  }, [page, pages, artifact]);
  return (
    <div className="page-estimate">
      <div className="image-pager">
        <button
          type="button"
          disabled={!page}
          onClick={() => setIndex(page - 1)}
        >
          {labels.previousPage}
        </button>
        <output data-pages={pages}>
          {page + 1} / {pages || "…"}
        </output>
        <button
          type="button"
          disabled={page + 1 >= pages}
          onClick={() => setIndex(page + 1)}
        >
          {labels.nextPage}
        </button>
      </div>
      <small>{labels.estimateHint}</small>
      <div className="page-scroll" tabIndex={0}>
        <div ref={root} className="page-paper" />
      </div>
    </div>
  );
}
