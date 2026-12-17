import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";
import { openEmbeddedYeli } from "./format/open.ts";
import { createArtifactHost } from "./host/host.ts";
import "./styles.css";

const root = document.getElementById("root");

if (!root) {
  throw new Error("YELI root element is missing");
}

const embedded = await openEmbeddedYeli();
const releaseTemplate = embedded.ok
  ? embedded.document.releaseTemplate
  : (embedded.releaseTemplate ?? "");
const host = createArtifactHost(embedded, releaseTemplate);
if (window.self !== window.top) {
  host.embeddedTrial = true;
  // An embedded example is download-only. Never navigate the sandbox to a
  // dropped file or to a destination edited into the example.
  for (const type of ["dragover", "drop"])
    document.addEventListener(
      type,
      (event) => {
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );
  for (const type of ["click", "auxclick"])
    document.addEventListener(
      type,
      (event) => {
        const link =
          event.target instanceof Element && event.target.closest("a[href]");
        if (link && !link.getAttribute("href")?.startsWith("#"))
          event.preventDefault();
      },
      true,
    );
}
const staticPreview = document.getElementById("yeli-static-preview");
staticPreview?.remove();

createRoot(root).render(
  <StrictMode>
    <App host={host} />
  </StrictMode>,
);
