# Import, export and share

## Online editor and local `.yeli.html`

The online editor processes Markdown locally and does not upload files. When it opens `.md`, saving downloads Markdown; for one complete file you can keep editing offline, choose “Export editable .yeli.html”. After downloading, open that file from your computer to continue editing. Whether the web entry is available depends on the current published site; this does not claim a fixed deployment address or cloud storage.

A local `.yeli.html` is an editable working file: open it offline in a browser, and saving or saving a copy stays on your computer. Do not substitute the browser's Save page command for Yeli saving, and do not treat a web draft as a saved file.

## Import Markdown

More → Open file accepts `.md` and Yeli documents. Imported Markdown keeps its standard text; saving creates a new `.yeli.html`. Relative image paths do not automatically become attachments. Inspect and embed needed images. Save current work before opening another file.

Legacy `.aimd.html` is not automatically opened or converted. Preserve it, export `.md` with the older tool and import that Markdown separately. Renaming the extension is not migration.

## Document theme and paper

In a trusted editable file, choose Edit → Document properties → Document theme. Yeli is the default. Report uses compact spacing, blue headings and aligned numbers. Manuscript uses serif type and more line spacing. Save a copy to carry the theme with the document. Reading width and text size remain personal. Markdown exports omit these settings.

Open Export read-only HTML to select A4 or Letter and optional 10, 15, 20 or 25 mm margins. Print from the preview to use the same HTML as the download. These options apply to static output in this session. The default preview flows continuously. Check page breaks, scaling and printer overrides in the system dialog.

## Choose an output

| Goal                       | Choose                              | Check                                                      |
| -------------------------- | ----------------------------------- | ---------------------------------------------------------- |
| Take Markdown from the web | Download Markdown / Export Markdown | Embedded images are not packaged with `.md`                |
| Continue editing offline   | Export editable .yeli.html          | Reopen the actual downloaded `.yeli.html`                  |
| Continue editing locally   | Save Yeli / Save copy               | Trusted origin, complete file, latest edits                |
| Read-only web delivery     | Export read-only HTML               | Export preview, missing resources, links                   |
| Print through the browser  | Browser print / Save as PDF…        | Browser dialog, pagination, margins; no automatic PDF file |

Read-only HTML uses safe rendering and contains no editor or scripts. Export Preview inspects this output before download. Editable `.yeli.html` is offered only when the trusted template passes the build checks. If it is missing or fails validation, only that export is disabled; Markdown, read-only HTML and printing remain available. Reopen the actual downloaded file to confirm that text and settings can be edited offline.

“Browser print / Save as PDF” describes the browser printing flow; it is not a promise that a PDF file is saved automatically. Yeli opens the print dialog, where you choose a printer or the system's Save as PDF destination. Pagination can differ between browsers, so inspect its preview.

## Share and verify

Do not substitute the browser's Save page command for document saving. Reopen the actual output before sharing. Resolve missing-image findings, or explicitly accept the missing content before delivery. Editable HTML is active content for trusted sources; use static exports for public reading. See [safety and compatibility](compatibility.html).

## Check images before sharing

In More or Menu, choose **Check images before sharing**. The check counts image references in the current Markdown and lists their line numbers. Reusing one picture twice counts twice. It leaves your text untouched, reads no external files and makes no requests. It cannot verify the sender or the availability of another file.

- **Embedded** images travel in the editable file. Plain Markdown keeps their references only.
- **Remote** addresses and **relative paths** stay in the source. For offline delivery in a Yeli file, choose a local copy beside a reference, check its name and size, then confirm. Only that occurrence changes. Shared definitions remain intact. Cancel leaves the source unchanged. Ambiguous references require an inline image first. The web Markdown editor cannot store image bytes.

Locations appear in groups of 100. The projected editable file size adds the editor and preview, document JSON excluding Base64, and encoded data once per stored asset. Original image sizes are for comparison and do not add to that total. Unknown external sizes are never probed.

- For **missing or invalid** references, check the indicated lines. If asset validation fails, static output omits all embedded images. Keep the original and repair the references before sharing.

Read-only HTML and browser printing use the same static output. Wide tables scroll on screen. In print, headers repeat where supported, code wraps and tall pictures scale down. Check the last column, page breaks and footnotes in the browser preview. Only the browser can complete the print or PDF save.

## Publication options and estimated pages

Expand **Publication options** in Export Preview. All additions start off. A cover uses the title, description, authors and tags when present. The table of contents links to actual section headings, including repeated names. Code examples and nested quotations stay outside the list. Neither option edits Markdown.

For printing, select body text at 10, 11, 12 or 14 pt. The header shows a shortened title. The footer uses authors, falling back to description or title. Page numbering starts at 1, including the cover. Any of these margin items sets unspecified margins to 15 mm. Engines without page margin boxes may omit them. Check system preview and disable the browser's own headers and footers to avoid duplicates.

Select **Estimate pages** to step through the print layout after images load. Unset paper and margins use A4 and 15 mm for estimation. The system dialog can use different defaults. Fonts, scaling, repeated table headers and printer limits may shift breaks. Turn estimation off to follow links in the continuous view. Only the browser creates the final PDF.

## Reduce embedded image size

In a trusted editable file, open **Check images before sharing**. Choose **Compare compression** beside one reference. Check both the image bytes and projected complete file size. Compression uses local JPEG encoding at quality 80%, loses detail and metadata and keeps pixel dimensions. It accepts ordinary JPEG and opaque RGB or grayscale PNG up to 12 million pixels and 8192 pixels per side. Transparent, animated, palette, WebP and GIF images are skipped. Cancel or close to leave the file untouched.

Confirm to change just that occurrence. A shared original remains usable. Identical compressed bytes are stored once. Keeping the original can increase the file size until you separately review and remove it. Only confirmed unused images are eligible. Links, definitions, source examples and uncertain data can keep an image protected. Undo and redo apply to each confirmed step. Save a copy and reopen it to verify.
