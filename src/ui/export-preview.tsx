import {
  ArrowDownTrayIcon,
  ShieldCheckIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";

import type {
  PrintLayout,
  StaticHtmlExport,
} from "../format/static-preview.ts";
import type { Labels } from "../i18n/en.ts";
import { useDialogFocus } from "./use-dialog-focus.ts";
import { useState } from "react";
import { PageEstimate } from "./page-estimate.tsx";

export function ExportPreview({
  layout,
  onLayout,
  onPrint,
  artifact,
  labels,
  onClose,
  onDownload,
}: {
  artifact: StaticHtmlExport;
  layout: PrintLayout;
  onLayout: (layout: PrintLayout) => void;
  onPrint: () => void;
  labels: Labels;
  onClose: () => void;
  onDownload: () => void;
}) {
  const { dialogRef, onKeyDown } = useDialogFocus(onClose);
  const [estimate, setEstimate] = useState(false);
  return (
    <div
      className="overlay-backdrop export-backdrop"
      role="presentation"
      onMouseDown={onClose}
    >
      <section
        ref={dialogRef}
        className="export-preview"
        role="dialog"
        aria-modal="true"
        aria-label={labels.exportPreview}
        onKeyDown={onKeyDown}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="overlay-eyebrow">
              <ShieldCheckIcon aria-hidden="true" />
              {labels.noNetworkExport}
            </span>
            <h2>{labels.exportPreview}</h2>
            <p>
              {artifact.filename} ·{" "}
              {new TextEncoder()
                .encode(artifact.html)
                .byteLength.toLocaleString()}{" "}
              {labels.bytes}
            </p>
            <p className="export-read-only-note">
              {labels.readOnlyExportNotice}
            </p>
          </div>
          <div className="overlay-actions">
            <button
              className="export-download"
              type="button"
              onClick={onDownload}
            >
              <ArrowDownTrayIcon aria-hidden="true" />
              {labels.download}
            </button>
            <button
              className="icon-button"
              type="button"
              aria-label={labels.close}
              onClick={onClose}
            >
              <XMarkIcon aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className="print-options">
          <label>
            {labels.paperSize}
            <select
              value={layout.paper}
              onChange={(e) => onLayout({ ...layout, paper: e.target.value })}
            >
              <option value="">{labels.printDefault}</option>
              <option>A4</option>
              <option>Letter</option>
            </select>
          </label>
          <label>
            {labels.pageMargin}
            <select
              value={layout.margin}
              onChange={(e) => onLayout({ ...layout, margin: e.target.value })}
            >
              <option value="">{labels.printDefault}</option>
              {["10", "15", "20", "25"].map((n) => (
                <option key={n} value={n}>
                  {n} mm
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={onPrint}>
            {labels.printDocument}
          </button>
          <small>{labels.pageHint}</small>
          <label>
            <input
              type="checkbox"
              name="estimate"
              checked={estimate}
              onChange={(e) => setEstimate(e.target.checked)}
            />
            {labels.estimate}
          </label>
          <details className="publication-options">
            <summary>{labels.printExtras}</summary>
            <div>
              {(
                ["cover", "contents", "header", "footer", "numbers"] as const
              ).map((key, i) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    name={key}
                    checked={!!layout[key]}
                    onChange={(e) =>
                      onLayout({ ...layout, [key]: e.target.checked })
                    }
                  />
                  {
                    [
                      labels.printCover,
                      labels.printContents,
                      labels.printHeader,
                      labels.printFooter,
                      labels.printNumbers,
                    ][i]
                  }
                </label>
              ))}
              <span>{labels.printFont}</span>
              {["10", "11", "12", "14"].map((value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="font"
                    value={value}
                    checked={(layout.font ?? "11") === value}
                    onChange={() => onLayout({ ...layout, font: value })}
                  />
                  {value} pt
                </label>
              ))}
            </div>
          </details>
          {layout.header || layout.footer || layout.numbers ? (
            <small role="status">
              {"CSSMarginRule" in window
                ? labels.printSupported
                : labels.printUnsupported}
            </small>
          ) : null}
        </div>
        {artifact.warnings.length > 0 ? (
          <div className="export-findings" role="note">
            <strong>{labels.exportFindings}</strong>
            <ul>
              {artifact.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {estimate ? (
          <PageEstimate
            key={JSON.stringify(layout)}
            artifact={artifact}
            layout={layout}
            labels={labels}
          />
        ) : (
          <iframe
            title={labels.exportPreviewFrame}
            sandbox=""
            srcDoc={artifact.html}
          />
        )}
      </section>
    </div>
  );
}
