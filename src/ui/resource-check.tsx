import { XMarkIcon } from "@heroicons/react/24/outline";
import { useMemo, useState, useEffect, useLayoutEffect, useRef } from "react";
import type { YeliAsset, YeliDocumentPayload } from "../document/model.ts";
import { unusedImages, type ResourceAction } from "../export/optimize.ts";
import type { Labels } from "../i18n/en.ts";
import {
  inspectImages,
  locationPageSize,
  replaceImageTarget,
} from "../export/resources.ts";
import { estimateDecodedBase64Bytes } from "../format/assets.ts";
import { locatePayloadBlock } from "../format/parse.ts";
import type { SavedArtifactResult } from "../format/save.ts";
import {
  createSourcePatch,
  type SourcePatch,
} from "../editor/source-ranges.ts";
import { useDialogFocus } from "./use-dialog-focus.ts";

type ResourcePreview = { after: number; bytes: number; confirm: () => boolean };
type Prepare = (action: ResourceAction) => Promise<ResourcePreview>;

export function ResourceCheck({
  source,
  revision,
  sourceHash,
  onEmbed,
  payload,
  onPrepare,
  buildArtifact,
  assets,
  labels,
  onClose,
}: {
  source: string;
  payload: YeliDocumentPayload | undefined;
  onPrepare: Prepare;
  revision: number;
  sourceHash: string;
  buildArtifact: (() => Promise<SavedArtifactResult | null>) | null;
  onEmbed: (
    file: File,
    patch: (destination: string) => SourcePatch,
    active: () => boolean,
  ) => Promise<boolean>;
  assets: readonly YeliAsset[];
  labels: Labels;
  onClose: () => void;
}) {
  const { dialogRef, onKeyDown } = useDialogFocus(onClose);
  const [pending, setPending] = useState<{ file: File; index: number } | null>(
    null,
  );
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [measure] = useState(() => buildArtifact);
  const [size, setSize] = useState<{
    total: number;
    shell: number;
    json: number;
    encoded: number;
  } | null>();
  useEffect(() => {
    if (!measure) return;
    let active = true;
    void measure()
      .then((saved) => {
        if (!saved || !active) return;
        const result = locatePayloadBlock(saved.artifact);
        if (!result.ok) throw new Error("Missing payload");
        const payload = new TextEncoder().encode(
          saved.artifact.slice(
            result.boundary.payloadStart,
            result.boundary.payloadEnd,
          ),
        ).length;
        const encoded = saved.payload.assets.reduce(
          (sum, item) => sum + item.data.length,
          0,
        );
        setSize({
          total: saved.bytes,
          shell: saved.bytes - payload,
          json: payload - encoded,
          encoded,
        });
      })
      .catch(() => {
        if (active) setSize(null);
      });
    return () => {
      active = false;
    };
  }, [measure]);
  const { counts, total, references, limited, assetsInvalid, details, uses } =
    useMemo(() => inspectImages(source, assets, page), [source, assets, page]);
  const unused = useMemo(
    () =>
      payload && !assetsInvalid
        ? unusedImages(source, assets, payload, uses)
        : [],
    [source, assets, payload, uses, assetsInvalid],
  );
  const [review, setReview] = useState<{
    key: string;
    preview?: ResourcePreview;
    failed?: boolean;
  } | null>(null);
  const previousReview = useRef<string | null>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (review) {
      const panel = dialog?.querySelector<HTMLElement>(".asset-review");
      panel?.focus({ preventScroll: true });
      panel?.scrollIntoView({ block: "center" });
    } else if (previousReview.current) {
      const button = Array.from(
        dialog?.querySelectorAll<HTMLButtonElement>("button[data-resource]") ??
          [],
      ).find((b) => b.dataset.resource === previousReview.current);
      button?.focus();
    }
    previousReview.current = review?.key ?? null;
  }, [dialogRef, review]);
  function actionControl(action: ResourceAction, asset: YeliAsset) {
    if (!size || assetsInvalid || !buildArtifact) return null;
    const key = JSON.stringify(action);
    const compress = action.kind === "compress";
    if (review?.key !== key)
      return (
        <button
          type="button"
          data-resource={key}
          disabled={busy || !!pending || !!review}
          onClick={() => {
            setReview({ key });
            void onPrepare(action).then(
              (preview) => setReview({ key, preview }),
              () => setReview({ key, failed: true }),
            );
          }}
        >
          {compress ? labels.compressImage : labels.removeImage}
        </button>
      );
    const { preview } = review;
    return (
      <div className="asset-review" tabIndex={-1}>
        {preview ? (
          <div role="status">
            {compress ? labels.compressHint : labels.removeHint}
            <br />
            {asset.id.slice(0, 19)}… · {estimateDecodedBase64Bytes(asset.data)}{" "}
            B → {preview.after} B
            <br />
            .yeli.html · {size.total} B → {preview.bytes} B
          </div>
        ) : review.failed ? (
          <p role="alert">{labels.resourceFailed}</p>
        ) : (
          <p role="status">{labels.resourceWorking}</p>
        )}
        {preview ? (
          <button
            type="button"
            className="resource-confirm"
            onClick={() => {
              if (!dialogRef.current?.isConnected || !preview.confirm())
                setReview({ key, failed: true });
            }}
          >
            {compress ? labels.compressApply : labels.removeApply}
          </button>
        ) : null}
        <button
          type="button"
          disabled={!preview && !review.failed}
          onClick={() => setReview(null)}
        >
          {labels.cancel}
        </button>
      </div>
    );
  }
  const kinds = {
    embedded: labels.imagesEmbedded,
    remote: labels.imagesRemote,
    relative: labels.imagesRelative,
    invalid: labels.imagesInvalid,
  };
  return (
    <div className="overlay-backdrop export-backdrop" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="resource-check"
        role="dialog"
        aria-modal="true"
        aria-label={labels.resourceCheck}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header>
          <h2>{labels.resourceCheck}</h2>
          <button
            className="icon-button"
            type="button"
            aria-label={labels.close}
            onClick={onClose}
          >
            <XMarkIcon aria-hidden="true" />
          </button>
        </header>
        <p>{labels.checkScope}</p>
        <dl>
          {(["embedded", "remote", "relative", "invalid"] as const).map((k) => (
            <div key={k}>
              <dt>{kinds[k]}</dt>
              <dd>{counts[k]}</dd>
            </div>
          ))}
        </dl>
        {assetsInvalid ? <p role="alert">{labels.assetsBlocked}</p> : null}
        <p>
          <strong>.yeli.html</strong> {labels.checkEditable}
        </p>
        <p>
          <strong>HTML / PDF</strong> {labels.checkStatic}
        </p>
        <p>
          <strong>.md</strong> {labels.checkSource}
        </p>
        {size ? (
          <div className="asset-size">
            <strong>
              {labels.fileComposition} · {size.total} B
            </strong>
            <br />
            {labels.fileShell} {size.shell} B + {labels.fileJSON} {size.json} B
            + Base64 {size.encoded} B
          </div>
        ) : size === null ? (
          <p>{labels.aboutFileSizeUnavailable}</p>
        ) : null}
        {assets.map((asset) => {
          const lines = uses.get(asset.id) ?? [];
          return (
            <div className="asset-size" key={asset.id}>
              <b>{asset.mimeType}</b> · {asset.id.slice(0, 19)}…<br />
              {labels.assetRaw} {estimateDecodedBase64Bytes(asset.data)} B ·{" "}
              {labels.assetEncoded} {asset.data.length} B<br />
              {labels.assetReferences} {lines.length}{" "}
              {lines.length
                ? " · " +
                  labels.imageLine.replace(
                    "{line}",
                    lines.slice(0, locationPageSize).join(", ") +
                      (lines.length > locationPageSize ? " …" : ""),
                  )
                : null}
              {!lines.length && buildArtifact ? (
                unused.includes(asset) ? (
                  actionControl({ kind: "remove", id: asset.id }, asset)
                ) : (
                  <small> · {labels.resourceKept}</small>
                )
              ) : null}
            </div>
          );
        })}
        {counts.relative + counts.remote > 0 ? (
          <p>
            {buildArtifact
              ? labels.embedHelp
              : labels.imageEmbeddingUnavailableMarkdown}
          </p>
        ) : null}
        {failed ? <p role="alert">{labels.embedFailed}</p> : null}
        {references.length > 0 ? (
          <ol
            key={page}
            start={page * locationPageSize + 1}
            tabIndex={0}
            aria-label={labels.imageLocations}
          >
            {references.map(({ line, label, kind }, i) => {
              const { destination, target } = details[i]!;
              const external = kind === "relative" || kind === "remote";
              const embedded =
                kind === "embedded" && target
                  ? assets.find((a) => "yeli-asset:" + a.id === destination)
                  : null;
              return (
                <li key={i}>
                  <strong>
                    {labels.imageLine.replace("{line}", String(line))}
                  </strong>{" "}
                  · {kinds[kind]} <bdi>{label}</bdi>
                  {embedded &&
                  ["image/png", "image/jpeg"].includes(embedded.mimeType)
                    ? actionControl(
                        { kind: "compress", page, index: i, id: embedded.id },
                        embedded,
                      )
                    : null}
                  {external ? (
                    <small>
                      <bdi>{destination}</bdi> · {labels.assetNoSize}
                    </small>
                  ) : null}
                  {external && buildArtifact && !assetsInvalid ? (
                    !target ? (
                      <small>{labels.embedManual}</small>
                    ) : pending?.index === i ? (
                      <div>
                        <bdi>{pending.file.name}</bdi> · {pending.file.size} B
                        <br />
                        <button
                          type="button"
                          disabled={busy}
                          className="embed-confirm"
                          onClick={() => {
                            setBusy(true);
                            void onEmbed(
                              pending.file,
                              (destination) =>
                                createSourcePatch(
                                  {
                                    id: "image:" + i,
                                    range: target.range,
                                    expectedText: source.slice(
                                      target.range.from,
                                      target.range.to,
                                    ),
                                    revision,
                                    sourceHash,
                                  },
                                  replaceImageTarget(target, destination),
                                  "image:embed",
                                ),
                              () => Boolean(dialogRef.current?.isConnected),
                            ).then((ok) => {
                              setBusy(false);
                              setFailed(!ok);
                              setPending(null);
                            });
                          }}
                        >
                          {labels.embedConfirm}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setPending(null)}
                        >
                          {labels.cancel}
                        </button>
                      </div>
                    ) : (
                      <label className="pick-image">
                        {labels.embedLocal}
                        <input
                          type="file"
                          disabled={busy || !!review}
                          accept="image/png,image/gif,image/jpeg,image/webp"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (file) {
                              setPending({ file, index: i });
                              setFailed(false);
                            }
                          }}
                        />
                      </label>
                    )
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : null}
        {limited ? (
          <div className="image-pager">
            <button
              type="button"
              disabled={busy || !!review || page === 0}
              onClick={() => {
                setPending(null);
                setPage(page - 1);
              }}
            >
              {labels.previousPage}
            </button>
            <span aria-live="polite">
              {page + 1} / {Math.ceil(total / locationPageSize)}
            </span>
            <button
              type="button"
              disabled={
                busy || !!review || (page + 1) * locationPageSize >= total
              }
              onClick={() => {
                setPending(null);
                setPage(page + 1);
              }}
            >
              {labels.nextPage}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
