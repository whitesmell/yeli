import { useState } from "react";
import { buildTemplateCopy, templates } from "../document/templates.ts";
import { downloadText, safeDocumentFilename } from "../format/save.ts";
import type { Labels } from "../i18n/en.ts";
import type { Locale } from "../i18n/locale.ts";
import { useDialogFocus } from "./use-dialog-focus.ts";

export function TemplateDialog({
  labels,
  locale,
  shell,
  onClose,
}: {
  labels: Labels;
  locale: Locale;
  shell: string;
  onClose: () => void;
}) {
  const { dialogRef, onKeyDown } = useDialogFocus(onClose);
  const [language, setLanguage] = useState(locale);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const saved = await buildTemplateCopy(index, language, shell);
      if (!dialogRef.current?.isConnected) return;
      downloadText(
        saved.artifact,
        safeDocumentFilename(
          saved.payload.manifest.metadata.title,
          ".yeli.html",
        ),
        "text/html;charset=utf-8",
      );
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <div className="overlay-backdrop export-backdrop" onMouseDown={onClose}>
      <section
        className="resource-check template-dialog"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={labels.newTemplate}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <h2>{labels.newTemplate}</h2>
        <p>{labels.templateExplain}</p>
        <label>
          {labels.templateLanguage}{" "}
          <select
            value={language}
            disabled={busy}
            onChange={(e) =>
              setLanguage(e.target.value === "en" ? "en" : "zh-CN")
            }
          >
            <option value="zh-CN">简体中文</option>
            <option value="en">English</option>
          </select>
        </label>
        {templates.map((item, i) => (
          <label className="template-choice" key={item.theme} lang={language}>
            <input
              type="radio"
              name="template"
              disabled={busy}
              checked={i === index}
              onChange={() => setIndex(i)}
            />
            <span>
              <strong>{item[language][0]}</strong> · {item.theme}
              <br />
              {item[language][1]}
            </span>
          </label>
        ))}
        {failed ? <p role="alert">{labels.exportFailed}</p> : null}
        <div className="overlay-actions">
          <button
            type="button"
            className="primary-action"
            disabled={busy}
            onClick={() => void download()}
          >
            {labels.templateDownload}
          </button>
          <button type="button" onClick={onClose}>
            {labels.cancel}
          </button>
        </div>
      </section>
    </div>
  );
}
