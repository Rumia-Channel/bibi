Bibi
================================================================================================================================

EPUB Reader on your website.




Summary
--------------------------------------------------------------------------------------------------------------------------------

You can publish EPUB books on the web, with full-featured viewer running on web browser.
And you can embed it in other webpages (like YouTube videos).



### Spec.

* EPUB 3+ and 2 compliant. Supports both reflowable and fixed-layout books of various language.
* Made with JavaScript. Works compatibly with all major web browsers on various OS/devices.
* Free. Open source software released under the MIT License.



### v2.4.6

* Fixed phone typography on Android Edge PWAs such as Galaxy S26 Edge. Desktop-site rendering can expose only the zoomed-out visual width through `documentElement.clientWidth`, and Edge/PWA can report device pixels or the virtual desktop width through `screen.width`; Bibi now reads the true laid-out viewport width from `innerWidth` and the laid-out body, converts inflated screen metrics back to CSS pixels, and still keeps phone UI and reader text at physical phone sizes. Tablets, desktops and desktop PWAs remain unchanged.
* Added Galaxy S26 Edge PWA metric regressions to the device-classification unit tests and `node tests/browser/phone-typography.mjs`.
* Refreshed the locked `postcss-selector-parser` build dependency to 7.1.8 to resolve GHSA-67xj-gfww-g738 so release audits remain clean.

The reader and `zzz` packages are versioned `2.4.6`; `bun run archive` generates `Bibi-v2.4.6.zip`.


### v2.4.5

* Smartphone detection now combines compact CSS-pixel touch hardware with OS and user-agent hints instead of trusting the UA alone. Phones remain on the smartphone design in desktop-site mode and installed PWAs, while high-DPI desktops and tablets stay desktop.
* Phone UI chrome and reader typography compensate wide virtual viewports with Dantalian's `--phone-font-size` approach: the menu, slider, notifications, panels, reader text and padding keep their physical phone sizes, including across rotation and text-size changes. Device pixel ratio never enlarges a phone by itself.
* Added device-classification unit coverage and `node tests/browser/phone-typography.mjs` (included in `bun run test:browser`) for high-DPI Android phones, desktop-site virtual widths, standalone PWAs, rotation and desktop regressions.

The reader and `zzz` packages are versioned `2.4.5`; `bun run archive` generates `Bibi-v2.4.5.zip`.


### v2.4.4

* Managed Embedded startup now waits up to 120 seconds (previously 30) for the book to become operable on slow devices such as iPad, configurable via `openTimeout`.
* Managed host handshake now allows 30 seconds (previously 10) with longer hello retries so slow startup does not tear down the session early.

The reader and `zzz` packages are versioned `2.4.4`; `bun run archive` generates `Bibi-v2.4.4.zip`.


### v2.4.3

* Compact phones and narrow layouts now use one measured text-line width at each page edge instead of four, keeping vertical prose readable while preserving a bezel margin. Tablets and roomier desktop layouts retain the four-line gutter.
* Browser regression coverage now checks compact phone widths, compact devices with desktop-class virtual widths, enlarged reader fonts, narrow desktop windows, and roomy desktop layouts.

The reader and `zzz` packages are versioned `2.4.3`; `bun run archive` generates `Bibi-v2.4.3.zip`.


### v2.4.2

* Updated DOMPurify, js-yaml, JSZip and the development, browser testing and build dependencies. Building now requires Node.js 24.15+ on the 24.x line or Node.js 26+.

The reader and `zzz` packages are versioned `2.4.2`; `bun run archive` generates `Bibi-v2.4.2.zip`.


### v2.4.1

* Updated the build-time CSS selector parser `css-what` to 8.1.0 to fix selector injection and stack exhaustion in parsing and serialization.



### v2.4.0

* Added opt-in Managed Embedded reading for trusted same-origin hosts. EPUB, PDF and image ZIP reading runs in an independent iframe without replacing the host document or its audio player.
* Reused the schemaVersion 1 reading-position API for managed state/position notifications, identity-checked restore and close preparation. Series/back navigation is delegated to the host rather than navigating the iframe.
* Kept ordinary embedding and Jo unchanged. Managed sessions require a document-pinned preset and a validated handshake; query parameters alone cannot enable them.
* Added the host client `bibi/and/managed-host.mjs` and [Japanese integration contract](MANAGED_EMBEDDED_HOST_ja.md), including lifecycle, security, iPad PWA and audio limitations.

### v2.3.8

* Reworked manga, fixed-layout EPUB, and PDF memory management for memory-constrained devices such as iPad: `at-once` archive extraction now retains raw zip entries lazily instead of eagerly decoding every page into memory/Blob URLs up front, and `on-the-fly` extraction avoids loading unused entries, adds bounded blob/archive caches, and tears down worker/stream state on book unload or error.
* Added sliding-window eviction for decoded image/fixed-layout iframes and PDF page rasters, cancelling queued/in-flight renders on fast turns and releasing object URLs and transitive CSS resources when pages leave the active window.
* Improved PC and touch responsiveness by switching layout/scroll/slider/visibility hot paths to coalesced `requestAnimationFrame` scheduling, incremental progress/visibility updates, and compositor-friendly transforms.
* Fixed reader bugs across Unicode case-folded search offset mapping, rotated PDF text-layer sizing, scroll/layout resize recovery, host-navigation boundary detection, and stale async search focus callbacks.
* Added regression coverage in `tests/performance-and-bugs.test.js` and `node tests/browser/ipad-memory-eviction.mjs` (included in `bun run test:browser`) verifying bounded live iframes/rasters across multi-page image ZIP, fixed-layout EPUB, and PDF navigation.
* Refreshed locked dependencies (`dompurify`, `minimatch`, `cross-spawn`, `terser`) to resolve published security advisories.

The reader and `zzz` packages are versioned `2.3.8`; `bun run archive` generates `Bibi-v2.3.8.zip`.


### v2.3.7

* In iPad standalone PWAs, paged reading uses native `click` recognition and the released pointer's reader coordinates. This avoids rejecting taps when WebKit clips the pressed point to a different coordinate.
* Touch swipes no longer turn pages or cross volume boundaries in that mode. Native text selection, EPUB links, and center-tap menus remain available without a transparent overlay. Ordinary Safari tabs, desktop input, and scrolling views retain their existing gesture behavior.
* EPUB left/right spread hints now join only two fixed-layout items. A reflowable credit/text page can no longer force a following fixed image into an oversized, clipped spread.
* Half-width paired panes no longer receive the legacy single-page 50% side translation a second time; fitted images stay inside their assigned pane.
* `node tests/browser/ipad-pwa-input.mjs` exercises clipped image-page taps, stray movement, cancellation, selection, links, and mixed/fixed spread bounds after a build; it requires Playwright WebKit. The existing repeated-tap preset policy remains unchanged.

The reader and `zzz` packages are versioned `2.3.7`; `bun run archive` generates `Bibi-v2.3.7.zip`.


### v2.3.6

* Horizontal EPUB TOC blocks are centered without centering individual headings or changing the link hierarchy.
* Page taps use the rendered reader bounds and client coordinates, not a potentially stale window width. Solo landscape pages use outer thirds; actual paired pages retain outer sixths.
* The outermost reader pixels now accept page taps; only coordinates outside the reader or inside an occupied scrollbar are excluded. Custom host presets without double/triple-tap actions should set `recognize-repeated-taps-separately: true`, as the default preset already does, to avoid the 300ms multi-tap wait and discarded rapid page taps.
* WebKit uses dynamic CSS viewport width instead of freezing `visualViewport.width` into a pixel width, and refreshes layout on page restoration and foreground return. Resize events arriving during pagination are retained and applied after that layout finishes.
* Targeted touch/layout regressions run with `BIBI_TEST_BROWSER=webkit,chromium node tests/browser/ipad-layout.mjs` after a build (install the requested Playwright browsers first). Inspection of 2.3.5 on a real iPadOS 18.7.2 Safari tab and standalone PWA confirmed the multi-tap delay and extreme-edge rejection, but did not reproduce the reported black region. Desktop WebKit does not substitute for device verification of that symptom.
* Append `buildstamp=1` to the reader URL to show window/visual/body/stage sizes, standalone mode, scrollbars, and the latest tap coordinates. Before/after screenshots distinguish a reader-layout mismatch from a WebKit paint-area failure without requiring remote Web Inspector.

The reader and `zzz` packages are versioned `2.3.6`; `bun run archive` generates `Bibi-v2.3.6.zip`.


### v2.3.5

* Touch devices get 44px hit areas for menu, subpanel, table-of-contents, search bar, slider history, and PoweredBy controls. Tap tolerance and flick distance are unified to a 10px pointer-jitter budget so small finger drift still turns pages.
* Panels, sliders, the help bar, nombre, notifier, and the PoweredBy bar now clear device safe areas (notches, home indicators, gesture bars) on phones and tablets.
* Coarse-pointer devices that the UA does not expose as iOS/Android — iPadOS in desktop mode, dual-screen foldables, touchscreen laptops — receive the touch UI via `pointer: coarse` media queries.
* The left padding of the book-info panel uses the correct `env(safe-area-inset-left)` inset on `nav-ttb`, and the after padding uses `inset-left` on `nav-rtl`.

The reader and `zzz` packages are versioned `2.3.5`; `bun run archive` generates `Bibi-v2.3.5.zip`.


### v2.3.4

* A server that ignores a Range probe and returns the complete EPUB is downloaded only once. Its response bytes are passed directly to full extraction, including credentialed cross-origin redirects and dynamically generated EPUBs without a Content-Length.
* Authentication, rate-limit, and server errors retain their HTTP status. A failed EPUB request is no longer retried as a folder that conceals the original failure behind a misleading 404.
* Received book bytes exist only within the current browser reading operation; no persistent book cache is added.

The reader and `zzz` packages are versioned `2.3.4`; `bun run archive` generates `Bibi-v2.3.4.zip`.


### v2.3.3

* Portrait illustrations already placed at the following prose's head can move into a preceding vacant pane when later loading, text settings, or resizing changes the prose layout.
* Both prose flows are repaginated after the move; the original illustration spine links and CFIs still reach the picture, and its emptied source remains collapsed.

The reader and `zzz` packages are versioned `2.3.3`; `bun run archive` generates `Bibi-v2.3.3.zip`.


### v2.3.2

* Standalone PDF and image ZIP reading directions are saved per book when `keep-settings` is enabled and restored before the first layout. Saved choices take precedence over PDF detection or the configured default.
* Direction preferences use the same book/user/revision identity as reading positions. `keep-settings: no` disables direction saving and restoration without disabling reading-position restoration; EPUB and Zine directions are unchanged.
* Image ZIP preloading follows complete two-pane openings in both reading directions, starting when the book opens and refreshing after image dimensions change the pairing. Already decoded pages are not reloaded or cleared when pending loads are reprioritized.

The reader and `zzz` packages are versioned `2.3.2`; `bun run archive` generates `Bibi-v2.3.2.zip`.


### v2.3.1

This patch opens image-only ZIP archives as books, without EPUB conversion:

* ZIP entries identify EPUB, BibiZine, or image-book content, in that order. Invalid archives and archives without supported content fail explicitly.
* PNG, JPEG, GIF, WebP, AVIF and BMP pages use the existing fixed-layout renderer, natural filename order and subfolder support. Directories, non-images, hidden paths and OS auxiliary files are excluded.
* Range delivery lists the archive first and fetches images on demand, even with UI placeholders disabled. Servers without Range support and local ZIP files use full extraction.
* Image ZIPs share the PDF left-to-right / right-to-left toggle. Direction changes pin the current source page in both paged and scrolled modes and retain the view mode; the configured default applies when reopened.
* The fixed reader shell no longer becomes a horizontal scroll container during direction changes; paired pages stay within the viewport.
* The schemaVersion 1 position/host APIs, revision identity and credential policy are unchanged. Filenames remain literal ZIP entry names and are never inserted as unescaped markup.

The reader and `zzz` packages are versioned `2.3.1`; `bun run archive` generates `Bibi-v2.3.1.zip`.


### v2.3.0

This release adds PDF support without changing the schemaVersion 1 reading-position or host-navigation APIs:

* A PDF given by the `book` query opens as a book: every page of the document becomes a page of the reader.
* A PDF chosen from a local file opens as a book in the same way: it is read by pdf.js from its bytes in the device, and it is never uploaded.
* A PDF in an EPUB becomes pages of that book. Its item reference is replaced, in place, by one item reference per page, so the reading order of the book is kept. A PDF that is only linked from the content is appended at the end of the book, and an inline embedded PDF object becomes a link to its pages.
* The pages are rasterized on demand with pdf.js: only the pages around the current position are rendered, and a rendered page is freed when the reader leaves it. A document with hundreds of pages is never rasterized all at once.
* The text of a page is a text layer: it can be selected, it can be searched (the pages that have not been rendered yet are searched through their extracted text), and it can be used as the reading position.
* A PDF that cannot be read never keeps the book it belongs to from opening.
* Standalone PDFs infer their reading direction from sampled text coordinates: vertical text opens right-to-left, horizontal text left-to-right, and undecidable documents retain the configured default. PDFs inside EPUBs retain the EPUB's direction.
* Portrait PDF pairs use the existing EPUB shared-spine alignment rather than centering each page separately in its half of the opening.
* A standalone PDF's View Mode menu ends with a left-to-right / right-to-left toggle, so automatic detection can be corrected without changing the current page.
* The archive toolchain overrides `minimatch` to the patched 11.x line to address [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).

The reader and `zzz` packages are versioned `2.3.0`; `bun run archive` generates `Bibi-v2.3.0.zip`.


### v2.2.2

This patch fixes front-matter illustrations and paired-page navigation without changing the schemaVersion 1 reading-position or host-navigation APIs:

* Percentage-width front matter classifies wide illustrations by their intrinsic size, not a transient iframe width; fitted image bounds round outward to prevent clipped edges.
* Paired pages reserve a full-height opening and focus together, including at the end of a book, keeping unequal-height pictures visible and forward/backward page turns in order.

The reader and `zzz` packages are versioned `2.2.2`; `bun run archive` generates `Bibi-v2.2.2.zip`.


### v2.2.1

This patch fixes reader layout and menubar visibility without changing the schemaVersion 1 reading-position or host-navigation APIs:

* Fractional-width panes no longer enter orthogonal-flow gutter pagination and push title-page content out of view.
* Native horizontal-text figures retain publisher-defined sizing, alignment, spacing, and flow; foreign wrapper margins are reset only for adopted illustrations.
* Fitted single-picture covers use image-page navigation and stay centered in their standalone opening instead of exposing the following page.
* Moving out of the menubar or switching away from the reader clears hover-only visibility so the controls do not remain stuck on screen.
* Reflowable books default to 48px of padding at both the top and bottom, for vertical and horizontal text. Left/right padding remains 24px; fixed-layout pages are unchanged.


### v2.2.0

This release preserves the schemaVersion 1 reading-position API and adds host-controlled volume navigation:

* Configured standalone readers show a previous/next-volume boundary page before leaving the book. A separate outward action navigates; an inward action returns to the real page. Wheel momentum and held keys cannot immediately cross volumes.
* The opt-in **戻る** button appears beside the TOC. Destinations are refreshed and verified against the current book/file identity and the host's same-origin path allowlist.
* Only a document-pinned or preloaded preset can enable host navigation. URL-selected presets, ordinary readers and iframe readers cannot enable it.
* The toolbar and reader geometry account for safe-area insets and the visual viewport. Page-sized tap bands use each outer page's third: each viewport sixth in two-pane mode, each third in single-pane mode.

The complete deployment/API contract is [HOST_SERIES_NAVIGATION_ja.md](HOST_SERIES_NAVIGATION_ja.md).


### Table of Contents

1. [How to Setup &amp; Read/Publish EPUB Books](#how-to-setup--readpublish-epub-books) (for Users/Publishers)
2. [How to Arrange Development Environment](#how-to-arrange-development-environment) (for Developers)
3. [License](#license)
4. [Special Thanks](#special-thanks)
5. [Supported by](#supported-by)




--------------------------------------------------------------------------------------------------------------------------------




How to Setup &amp; Read/Publish EPUB Books
--------------------------------------------------------------------------------------------------------------------------------

Bibi supports 3 ways to read/publish EPUB books:

* Read in browsers on your offline machine.
* Publish on the web to have your books read by someone.
* Use as an online EPUB viewer for your or visitors' local EPUBs.

In all cases,

1. Download Bibi from [this repository's GitHub release page](https://github.com/Rumia-Channel/bibi/releases).
2. And unzip it at first.



### Are you an user of BiB/i older than v1.0.0? 

The folder structure and default public URL has changed in Bibi v1.0.0.
But don't worry. You still can use not only the new style URL but also the same old style URL as before.

If you already published books on the web with BiB/i which version is older than v1.0.0, and want to update Bibi to v1.0.0 or newer, but do not want to change the public URLs of the books,

* Please download `Bibi-vX.Y.Z_with_BackCompatKit.zip`, and follow the document in it.



### Read in browsers on your local machine 

1. Open `bibi/index.html` in your browser, and
2. Drag and drop an EPUB book into the window.
3. That's all!



### Publish on the web

[Demo](https://bibi.epub.link/#demo).

You can publish both unzipped folder and zipped EPUB archive.

Using unzipped folder is recommended for the book which is heavy or contains many files.
Using zipped EPUB file is recommended for the book which is light and contains less files.

In both ways, at first, upload `bibi` and 'bibi-bookshelf' folders to the same directory on your web server.
`bibi` contains all programs of Bibi, and 'bibi-bookshelf' is for the storage of the books you upload.
You can use different directory for the bookshelf instead of 'bibi-bookshelf' by editing "bookshelf" option in 'bibi/presets/default.js'.


#### Publish unzipped folders

1. Upload `bibi` and 'bibi-bookshelf' folders to the same directory on your web server.
2. Unzip an EPUB book,
    1. Change the file extension from `.epub` to `.zip` (`BOOKNAME.epub` -> `BOOKNAME.zip`), and
    2. Unzip the file with some tool.
3. Upload the unzipped folder `BOOKNAME` into `bibi-bookshelf` directory, and
4. Access to `https://your.web.site/somewhere/bibi/?book=BOOKNAME` by your browser. (note that it has no extension)
5. Or embed code below into your blog entry or other webpages, and visit the entry.

````
<a href="https://your.web.site/somewhere/bibi/?book=BOOKNAME" data-bibi="embed" data-bibi-style="[[ CSS for embeded Bibi frame, as you like ]]">[[ Title of the Book ]]</a><script src="https://your.web.site/somewhere/bibi/and/jo.js"></script>
````


#### Publish zipped EPUB files

1. Upload `bibi` and 'bibi-bookshelf' folders to the same directory on your web server.
2. Upload your EPUB book (ex. `BOOKNAME.epub`) to `bibi-bookshelf` directory, and
3. Access to `https://your.web.site/somewhere/bibi/?book=BOOKNAME.epub` by your browser.
4. Or embed code below into your blog entry or other webpages, and visit the entry.

````
<a href="https://your.web.site/somewhere/bibi/?book=BOOKNAME.epub" data-bibi="embed" data-bibi-style="[[ CSS for embeded Bibi frame, as you like ]]">[[ Title of the Book ]]</a><script src="https://your.web.site/somewhere/bibi/and/jo.js"></script>
````


### Use as an online EPUB viewer

1. Upload `bibi` folder on your web server.
2. Navigate visitors to `https://your.web.site/somewhere/bibi/`.
3. Visitors can read one's local EPUBs by draging and dropping EPUBs into the window.

If you want to disable local file loading, set `"accept-local-file"` to `"no"` in `bibi/presets/default.js`.

### Book content and script policy

`allow-scripts-in-content` defaults to `false` in `bibi/presets/default.js`.
With this setting, Bibi sanitizes EPUB content and navigation documents, including EPUB 2 NCX links.
Book titles, authors, publishers, and local filenames are displayed as text, not executable HTML.
Only enable content scripts for books you trust; book content runs in the reader's origin.

### Paged illustrations

In paged mode on viewports at least 4:3 wide, portrait illustrations use one pane rather than a whole opening.
Vertical-text pages can share the other pane with prose without wrapping prose on both sides of a picture.
A standalone portrait fills the preceding prose's vacant pane when it fits. If that opening is already occupied, the portrait opens the following prose instead: portrait on the right and text on the left for right-to-left books.
Eligibility uses the rendered prose's occupied width and page bands, not a character-count threshold. Pairing is recomputed after relayout until the pane groups settle, and illustration zones are reused across resizes.
An illustration already placed at the following prose's head is reconsidered when later layout reveals a preceding vacancy. Moving it also repaginates its former prose flow, so the old picture zone does not leave a blank opening.
Reflowable books may declare individual illustration pages `pre-paginated`, even with `spread-none` and a centered page spread; those standalone portraits remain eligible. An adopted illustration's emptied source page is removed from the physical scroll flow. Pane widths use the current page band, not the auto-sized body's previous image width.
This is atomic pane placement, not unrestricted floating: landscape illustrations, small inline images, wholly fixed-layout books, covers, explicit multi-page spreads, captioned figures, and headings/navigation without prose do not opt into portrait/prose adoption.
Landscape illustrations can still use the full opening. Links to an adopted illustration's original EPUB spine entry remain usable.
Small inline images retain publisher-defined spacing across relayouts; only adopted illustrations have their foreign wrapper margins reset. Fractional-width horizontal-text panes use normal pagination rather than orthogonal-flow gutters.
Native horizontal-text figures are not converted into picture panes. Fitted single-picture covers remain centered when opened or revisited, even inside a reflowable book.
Standalone picture classification uses intrinsic media dimensions even when the EPUB sets the image width to `100%`. Paired pages share a stage-height opening; focusing either member keeps both pages in view.

### Image ZIP books

A ZIP needs no EPUB metadata when it contains supported bitmap images (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.avif`, `.bmp`, case-insensitive). Open it through `?book=/books/comic.zip` or the local file picker. It remains a ZIP: no conversion or renamed extension is required. Image decoding support follows the browser.

Pages follow natural path order (`1`, `2`, `10`), including images in subfolders. Directories, non-image files, hidden paths, `__MACOSX`, `Thumbs.db` and `desktop.ini` are not pages. An EPUB container takes precedence over Zine metadata, which takes precedence over image detection; malformed metadata does not silently fall back to an image book.

Each image is an ordinary fixed-layout spine item, fitted without changing its aspect ratio. Existing preset defaults determine the initial reading direction and display mode. The last control in **View Mode** switches **Left-to-right reading** / **Right-to-left reading**, with click, Enter or Space, just as for standalone PDFs. It retains the current page and view mode. With `keep-settings` enabled, the chosen direction is saved per book alongside its reading position and restored when reopened. It does not change EPUB or Zine reading directions.

Range-capable delivery reads the ZIP directory without expanding every image, then fetches and decodes pages around the current position. This deferral remains enabled when `allow-placeholders` is false. Without Range support the ZIP is downloaded and expanded at once, but decoding still follows page loading. Extensionless routes require `extract-if-necessary` to include `""`; cookie/CORS rules are the same as for EPUB ZIPs.

Two-pane preloading fetches and decodes both halves of each nearby opening together. Cached images remain displayed while an uncached mate loads; paging does not reload the cached half. Turning faster than fetching or decoding can complete can still expose an unloaded page.

Reading positions use the unchanged schemaVersion 1 API and spine-item progress. Hosts should continue supplying stable `book-key` and `content-hash` values for revision-aware save/restore.


### PDF documents

Bibi reads PDF documents with [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0). Its files are shipped beside the reader (`bibi/resources/pdf/`, with its LICENSE) and are loaded only when a PDF is actually opened.

A PDF given by the `book` query opens as a book: every page of the document becomes a page of the reader.

A PDF chosen from a local file (the file picker of the reader's start screen, or a drop on it) opens as a book in the same way. It is read by pdf.js from its bytes in the device, so it is never uploaded.

A PDF in an EPUB becomes pages of that book. Its item reference is replaced, in place, by one item reference per page, so the reading order of the book is kept. A PDF that is only linked from the content is appended at the end of the book, and an inline embedded PDF object (`object`, `embed` or `iframe`) becomes a link to its pages. A PDF that cannot be read (broken, encrypted or missing) never keeps the book it belongs to from opening.

The pages are rasterized on demand: only the pages around the current position are rendered, and a rendered page is freed when the reader leaves it. A document with hundreds of pages is therefore never rasterized all at once.

The text of a page is a text layer: it can be selected and it can be searched. The search covers the pages that have not been rendered yet as well: their text is read without rendering them, and a matching page is rendered when its result is selected. The text of a PDF is not markup and is never shown as such.

A PDF is fetched like any other book, so the `request-with-credentials` option applies to it. The `accept-pdf` option of a preset says whether a PDF may be opened; it is `yes` by default.

For standalone PDFs, the last item of **View Mode** switches **Left-to-right reading** / **Right-to-left reading** (Japanese: **左読み（左 → 右）** / **右読み（右 → 左）**). It starts from the detected/default direction, including documents without text. The current page and the selected view mode are retained. Enter or Space also activates the focused toggle. With `keep-settings` enabled, the override is saved per book using the same storage identity as reading positions and takes precedence over automatic detection when reopened. Disabling `keep-settings` uses detection/defaults again and does not save direction changes. EPUB writing-mode settings are unaffected.

#### PDF writing-mode analysis

The reader's `PDF` module provides asynchronous `getPageWritingMode(Source, PageNo, Options?)` (one-based page numbers) and `getDocumentWritingMode(Source, Options?)`. `Source` is the existing manifest source, for example a PDF item's `Source`. Both return `{ mode, confidence, evidence: { verticalScore, horizontalScore, analyzedCharacters } }`, with mode `vertical`, `horizontal` or `unknown` and confidence in `[0, 1]`. Confidence is a heuristic score margin, not a calibrated probability.

Analysis combines vertical-font/direction metadata with font-size-relative coordinate alignment, contiguous rows/columns, content order and placement regularity. Character quantity, rather than text-object count, weights the result; small ruby/annotations are downweighted. Page rotation and text transforms are applied before comparing coordinates. Sparse, image-only and closely balanced mixed pages stay `unknown`; unknown pages do not count as horizontal in document aggregation. Sparse covers are likewise unknown; cover semantics cannot be recognized from coordinates alone.

Options include `minCharacters` (10), `minAlignedCharacters` (8), `decisionMargin` (0.15), `toleranceFactor` (0.5), `maxLineGap` (1.4), `smallGlyphSizeRatio` (0.6), `smallGlyphWeight` (0.25), and `minDocumentCharacters` (50). Document analysis samples at most 12 evenly distributed pages by default (`samplePages` overrides the limit), weights decided pages by their character quantity, and yields to the UI between pages. Default analysis results and in-flight requests are cached until the book changes. Custom thresholds reuse extracted text but do not reuse default decisions. Search, analysis and the positioned text layer share pdf.js text extraction.

This does not reconstruct paragraphs, reflow PDF text, perform OCR or add image recognition. Glyph positions within a multi-character text run are approximated from its advance; complex tables, unusual font metrics, rotated decorative text or an unrepresentative page sample can remain unknown or be misclassified. Scanned documents without a text layer remain unknown. The original page raster and selectable text positions are preserved.

To check external PDF files locally, pass them to `node tests/browser/pdf-real-check.mjs <PDF file> [PDF file ...]`. The checker accepts paths at runtime and reports only anonymous numeric diagnostics, not titles or extracted text. Do not add personal paths or private PDF files to the repository.

How to Arrange Development Environment
--------------------------------------------------------------------------------------------------------------------------------



### Requirements

* [Bun](https://bun.sh/) 1.4.2 or newer
    - [Installation](https://bun.sh/docs/installation/).
    - Used for dependency installation, tests, and the local `zzz` CLI.
* [Node.js](https://nodejs.org/) 24.2 or newer (24 LTS recommended)
    - Used for webpack and the development server. The full webpack watch build was observed to become unresponsive with growing CPU/memory usage under Bun on Windows; the server deliberately uses Node.js.
    - No native build tools like Python / Visual C++ are needed.
* Note for Windows: this repository renames the local build tool directory `zzz...` (named so in the upstream repository) to `zzz`, because trailing dots are not a valid directory name on Windows/NTFS.



### Arrangements

1. Clone [this repository](https://github.com/Rumia-Channel/bibi/).
2. $ `cd <the local repository>`
3. $ `bun install`


### Host integration (schemaVersion 1)

The reader exposes `Bibi.API` directly and Jo exposes `Bucket.api` for iframe embedding. `schemaVersion` is `1`. Jo methods return promises; direct `getState()` and `getPosition()` are synchronous. Subscribe before embedding, then await `Bucket.api.ready` before navigating.

```javascript
const url = new URL('/vendor/bibi/', location.origin);
url.search = new URLSearchParams({
    book: '/epubs/book.epub',
    'autostart-embedded': 'yes',
    'book-key': 'book-123',
    'content-hash': 'file-sha256',
    'storage-namespace': 'my-library',
    'storage-user': 'opaque-user-id'
});
const bucket = new window['bibi:jo'].Bucket({ 'bibi-href': url.href });
const unsubscribe = bucket.api.subscribe('bibi:position-changed', event => {
    console.log(event.bookKey, event.contentHash, event.sessionId, event.position);
});
document.body.append(bucket.Anchor);
bucket.embed();
await bucket.api.ready;
const state = await bucket.api.getState();
const position = await bucket.api.getPosition();
const restored = await bucket.api.restorePosition(position.location, {
    bookKey: 'book-123', contentHash: 'file-sha256'
});
console.log(state, restored.position);
// Before replacing or removing this reader:
unsubscribe();
bucket.api.dispose();
bucket.Frame.remove();
bucket.Anchor.remove();
```

| API / field | Contract |
| --- | --- |
| `getState()` | Identity, `status` (`loading`, `ready`, `error`), `operable`, `error`, and `initialRestore`. A ready reader can temporarily be inoperable during movement or relayout. |
| `getPosition()` | `{ location: { p, cfi }, progress, progressBasis, atEnd, layout: { iipp, pageIndex, pageCount } }`. Save `location`, not layout diagnostics. |
| `restorePosition(location, identity?)` | Loads a lazy spine item when necessary, moves to the source point, and returns `{ requestedLocation, position }` with the actual visible position. A page's leading point can precede the requested character. |
| `subscribe(type, listener)` | Public `bibi:state-changed`, `bibi:position-changed` and `bibi:host-navigation-changed` envelopes; returns an unsubscribe function. Notifications carry schema, session, book, and content identities. |
| `ready` / `dispose()` | Jo readiness promise / release listeners and outstanding requests. Use a new Bucket when replacing a book. |
| `getHostNavigationState()` | `{ enabled, loading, navigating, visibleBoundary, error }`. Boundary UI does not change the real position or page count. |
| `refreshHostNavigation()` | Refreshes verified host metadata. Rejects with `HOST_NAVIGATION_DISABLED` outside a configured standalone deployment. |

Locations refer to the original sanitized source DOM before pagination and illustration transfer. Point CFIs use `/6/<even-spine-step>!/4/...` and UTF-16 text offsets; P identifies a source element and cannot distinguish characters in a long paragraph. CFI takes precedence when both are present. Range CFIs, nested indirections, nonlinear spine targets, missing nodes, and out-of-range offsets are rejected rather than silently clamped or replaced with P.

On mixed image/prose pages, the leading location can belong to the illustration's original spine item; prose does not override an earlier visible illustration.

Progress weights each linear spine item equally. `spine-text` uses the source UTF-16 text fraction inside the item, excluding whitespace-only nodes; fixed-layout and textless items use `(itemIndex + 1) / itemCount` with `spine-items`. Progress does not use rendered page count. `atEnd` means the end is currently visible, **not** that the user has finished the book. The host owns server saving, synchronization, and finished-state decisions.

For initial restoration, put the JSON location in the `location` query parameter using `URLSearchParams`. Explicit `location` / legacy URL destinations take precedence over local Automark, which takes precedence over the book head. `state.initialRestore` reports the outcome, error, and actual `position` once operable, including the head fallback when an explicit location is invalid; that fallback is not treated as a successful restore. Live errors reject with `code`, including `NOT_READY`, `BUSY`, `INVALID_LOCATION`, `LOCATION_NOT_FOUND`, `INVALID_IDENTITY`, `IDENTITY_MISMATCH`, and `RESTORE_FAILED`; Jo also reports `TIMEOUT`, `SESSION_CHANGED`, and `DISPOSED`.

Jo's request/response transport correlates `requestId` and checks the exact origin and iframe window. Session and host book/file identities separate readers and reject stale notifications. Existing typed `move`, `focus`, `changeView`, and `togglePanel` helpers remain available after startup.

`storage-namespace` replaces the legacy book storage label with a tuple of namespace, `storage-user`, `book-key`, and `content-hash`; book key and hash are required. This isolates users and revisions even when EPUB metadata identifiers match and survives reader/preset path changes within the same origin. It is not cross-origin or cross-device synchronization. Without the namespace, legacy labels remain unchanged: `sugar-for-biscuits` is an **additive** discriminator when enabled, not a replacement for deployment/preset identity.

Serve the complete `bibi/` tree unchanged, preferably on the host's origin. Extensionless ZIP routes such as `/epubs/<hash>` require a host preset with `"extract-if-necessary": [".epub", ".zip", ""]`. Keep `"allow-scripts-in-content": false`. ZIP fetches include same-origin cookies by default; `"request-with-credentials": true` explicitly enables cross-origin credentials. A signed cross-origin redirect needs CORS and exposed Range response headers; do not forward authentication secrets in reader URLs. CSP must permit the reader's scripts, worker/WASM execution, blob content frames, styles, images, fonts, and the intended book endpoints. A restrictive iframe sandbox without script/same-origin permissions is incompatible with the reader; allowing both does not make trusted same-origin reader code an isolation boundary.


### Project structure

* `__src/bibi/resources/scripts/bibi.js` exposes the reader API; `bibi.heart.js` loads the engine modules.
* `bibi.heart.context.mjs` holds shared state and sML compatibility helpers; `lifecycle` and `settings` handle startup and configuration.
* `location` records original-source P / point-CFI anchors; `api` exposes versioned state, settled positions, and restoration; `storage` defines host-scoped book labels.
* `loader` and `operator` handle EPUB packages, resources, and navigation; `reader` handles pagination, destinations, and wide-screen two-pane layouts.
* `interface` implements controls, search, bookmarks, and reading-position persistence.
* `__src/bibi/extensions` contains ZIP extraction, content sanitization, and BibiZine YAML support.
* `__src/bibi/and/jo.js` supports embedding; `wardrobe` and `resources/styles` provide the UI styles. `__src__back-compat` contains the optional legacy URL kit.
* `zzz` and `webpack.config.mjs` generate `__dist` and release ZIPs. `tests` covers engine/build behavior; `tests/browser` exercises only distribution reader assets in Chromium.


### How to Develop

1. $ `bun start`
    1. `zzz/serve.mjs` uses `webpack-dev-middleware` on Node.js to compile the development version in memory and watch its sources.
    2. It opens `http://localhost:62222/bibi/?book=` in your browser.
2. Edit source files.
    1. Source changes are recompiled and served automatically.
    2. HMR applies accepted JavaScript updates. Changes to HTML, standalone CSS, and files in `__dist` reload the browser.
    3. Reader extensions share the reader's webpack runtime so their HMR callbacks cannot overwrite each other. Jo keeps its host-page runtime; Wand and the ZIP bootstrap keep standalone worker runtimes.
    4. Restart the server after changing `webpack.config.mjs`; that configuration is loaded at startup, unlike watched application source files.

`bun run serve` starts the same server directly. For development files on disk, use `bun run develop` (one build) or `bun run develop+watch` (watch without an HTTP server).
The server listens only on `127.0.0.1`, rejects foreign Host/Origin headers, and sends `Cache-Control: no-store`. Use `bun run serve --no-open` to avoid opening a browser, or `bun run serve --port 62223` to choose a different port.
Always run `bun run build` to generate production files in `__dist` before publishing; do not publish the development server's bundles.

To open a PDF on the development server, put it in `__dist/` (the directory the server serves statically) and open `http://localhost:62222/bibi/?book=/name.pdf`; or choose it with the file picker of `http://localhost:62222/bibi/`, which reads it in the device. A PDF is never uploaded, and `bun run build` clears `__dist/` again.

| Distribution                            | Source                                                                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `__dist/bibi/*.html`                    | `__src/bibi/*.html`                                                                                   |
| `__dist/bibi/and/jo.js`                 | `__src/bibi/and/jo.js` + `__src/bibi/and/jo.scss`                                                     |
| `__dist/bibi/extensions/**`             | `__src/bibi/extensions/**`                                                                            |
| `__dist/bibi/presets/*.js`              | `__src/bibi/presets/*.js`                                                                             |
| `__dist/bibi/resources/scripts/bibi.js` | `__src/bibi/resources/scripts/*.js` + `__src/bibi/resources/scripts/bibi.book.scss`                   |
| `__dist/bibi/resources/styles/bibi.css` | `__src/bibi/resources/styles/*.scss`                                                                  |
| `__dist/bibi/wardrobe/**/*.css`         | Read documents in `__src/bibi/wardrobe/README-DRESS_ja` (Sorry..., currently README is Japanese only) |

Files in the `Distribution` column are written by `bun run develop`, `bun run develop+watch`, or `bun run build`; `bun start` serves the corresponding development assets in memory.
If you want to modify them, please edit files in the `Source` column instead of editing these files in `__dist` directly.


### How to Build to publish

* $ `bun run build`
    - The production version of Bibi is generated in `__dist` folder.
    - You can upload them to your online webserver.
    - `bibi/build-manifest.json` records version, source commit/dirty state, deterministic timestamp, lockfile SHA-256, toolchain versions, and every reader asset's size/SHA-256. Required reader, Jo, CSS, preset, sanitizer, and ZIP-worker files are checked.
    - Run `bun run verify:dist` before importing the distribution. Use a clean fixed-ref checkout for publication; a dirty-source manifest is diagnostic evidence, not a clean-release claim.


### How to Make a Ditribution Package (Zip Archive)

* $ `bun run archive`
    1. A zipped archive of the production version of Bibi is generated in `__archives` folder.
    2. Temporary output is written under `__archives/.tmp/.dist`, using directory names valid on Windows.
    3. The CLI waits for ZIP completion and exits unsuccessfully if packaging fails.
    4. Packaging verifies the manifest, required assets, CRC, paths, and each file's digest before reporting success. Jo is required in both build output and ZIP.
    5. Entries are sorted; DOS timestamps derive from `SOURCE_DATE_EPOCH` or the source commit time, with fixed permissions and UTC handling. Identical source, lockfile, toolchain, and build inputs produce identical ZIP bytes; output folder creation times and timezones do not affect ZIP metadata.
    6. To verify an existing ZIP, run `bun zzz/distribution.mjs verify-zip <archive-path>`.


### GitHub Releases

The CI workflow tests, audits, builds, and runs artifact-only Chromium integration scenarios on branch pushes and pull requests. A `v*` tag push also runs `bun run archive` and publishes `Bibi-<tag>.zip` on GitHub Releases.

Update the reader and `zzz` versions and the lockfile on `develop` first, merge into `master` with `--no-ff`, then create and push an annotated `v<version>` tag from `master`. Publishing rejects a tag that does not match `package.json` or whose commit is not included in `master`.

For an existing tag, run the **CI** workflow manually with its `tag` input, or use `gh workflow run ci.yml --ref master -f tag=v2.0.0`. The build checks out that tag, not the current branch, so existing tags do not need to be moved.

Only the publishing job has `contents: write`; it uses the built-in `GITHUB_TOKEN`, without a separate secret. New releases stay drafts until the ZIP has been attached. Prerelease versions are marked as prereleases. Re-running the workflow reuses the release and replaces its matching ZIP asset without replacing its title or notes.

### How to Verify

* $ `bun test`
    - Exercises two-pane grouping and destination geometry (LTR, RTL, and vertical), sML compatibility behavior, real ZIP extraction, CLI/archive success and failure paths, cleanup preservation of user books, and development-server host/origin protection and ZIP byte ranges.
    - Tests of source spelling/import wiring have been removed; they did not exercise the reader.
* Browser smoke checks:
    - Open both sample EPUBs, use the index and page controls, and check paged and scrolling modes.
    - Open a local reflowable EPUB and verify navigation, pagination, and resizing. In wide-screen two-pane mode, index links and search ranges must resolve against actual page spacing, not the full viewport width.
    - With content scripts disabled, verify that metadata and navigation event handlers do not execute, unsafe navigation links are removed, and ordinary internal links still work.
    - Check development updates: accepted JavaScript modules update without a page reload; HTML and standalone CSS edits refresh the page.

* $ `bunx playwright install chromium` then `bun run build && bun run test:browser`
    - Exercises character-level restore across fonts/viewports, TOC and typed Jo navigation, paged/scrolling and fixed layouts, illustration source anchors, lazy spine loading, initial-location precedence, namespaces across deployment/user/revision changes, multiple iframe/session/source isolation, end/load-failure states, cookie authentication, and signed-style CORS/Range redirects.
    - CI installs Chromium with `--with-deps` and `fonts-noto-cjk`. Japanese fixtures explicitly select `Noto Serif CJK JP` or Windows `MS Mincho`, rather than relying on a Latin serif fallback with unusable vertical CJK advances. Books require suitable system or embedded fonts; real Wasabi configuration and production CSP/authentication still require host acceptance checks.
    - Failed CI browser checks upload the actual surface as the `browser-failure` artifact. Portrait-flow checks require the illustration on the right and a fully visible source character in the left pane, not a sliver of the following page.
* $ `bun audit`
    - Checks installed packages for vulnerabilities; a nonzero exit must not be treated as success.
    - The dependency lockfile includes range-safe fixes for 15 advisories found during the October 2026 review.
    - The remaining [`braces`, GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) dependency was removed: the server no longer uses `webpack-dev-server`/`http-proxy-middleware`, and cleanup uses Bun's native Glob plus `fs.rmSync` instead of `del`/`globby`/`fast-glob`. Deletion outside the working directory remains forbidden.
    - The reviewed lockfile reports no known vulnerabilities. No advisory suppression, fabricated patched version, or local dependency fork is used. Re-run `bun audit` after dependency updates; a clean audit is not a guarantee against undisclosed vulnerabilities.
    - `bun audit fix --dry-run` previews range-safe fixes before changing the lockfile.
* $ `bun outdated`
    - Lists dependencies newer than the pinned ranges. Empty output means fully tracking latest.
* $ `bun run build`
    - The production version of Bibi is generated in `__dist` folder. A passing build (`compiled ...` + `wove (production)`) proves the dependency set works.




License
--------------------------------------------------------------------------------------------------------------------------------



### Bibi ([ja](https://bibi.epub.link) / [en](https://github.com/satorumurmur/bibi))

* © [Satoru Matsushima](https://string-letters.com) ([@satorumurmur](https://twitter.com/satorumurmur))
* Open source under [the MIT License](https://github.com/satorumurmur/bibi/blob/master/LICENSE)



### Bibi is including and powered by these open source softwares:

* Core:
    - [sML.js](https://github.com/satorumurmur/sML) : © Satoru Matsushima / Licensed under [the MIT License](https://github.com/satorumurmur/sML/blob/master/LICENSE)
* UI:
    - [Material Symbols](https://fonts.google.com/icons) : © Google / Licensed under [the Apache License version 2.0](https://www.apache.org/licenses/LICENSE-2.0.html) (Outlined woff2 self-hosted in `__src/bibi/resources/styles/fonts/`, see its LICENSE)
* Extensions:
    - [Bibi Zip Loader](https://github.com/lunascape/bibi-zip-loader) : © Lunascape / Licensed under [the MIT License](https://github.com/lunascape/bibi-zip-loader/blob/master/LICENSE)
    - [DOMPurify](https://github.com/cure53/DOMPurify) : © Mario Heiderich / Dual licensed under [the Apache License Version 2.0 or the Mozilla Public License Version 2.0](https://github.com/cure53/DOMPurify/blob/master/LICENSE)
    - [JSZip](http://stuk.github.io/jszip) : © Stuart Knightley / Dual licensed under [the MIT License or the GPLv3](https://github.com/Stuk/jszip/blob/HEAD/LICENSE.markdown)
    - [JS-YAML](http://nodeca.github.io/js-yaml/) : © Vitaly Puzrin / Licensed under [the MIT License](https://github.com/nodeca/js-yaml/blob/master/LICENSE)
    - [pdf.js](https://mozilla.github.io/pdf.js/) : © Mozilla and contributors / Licensed under [the Apache License 2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE) (shipped in `bibi/resources/pdf/`)
 *  - [NoSleep.js](https://github.com/richtr/NoSleep.js) : © Rich Tibbett / Licensed under [the MIT License](https://github.com/richtr/NoSleep.js/blob/master/LICENSE)




Special Thanks
--------------------------------------------------------------------------------------------------------------------------------

Thanks to the contributors and the users around the world!




Supported by
--------------------------------------------------------------------------------------------------------------------------------



### [Media Do Co.,Ltd](https://www.mediado.jp)

* Bibi v1.2.0 was developed with the huge support and many feedbacks from Media Do Co.,Ltd.



### [Lunascape](https://www.lunascape.tv)

* Bibi v1.0.0 was developed with greateful support and sponsoring from Lunascape.
* Lunascape also developed [Bibi Zip Loader](https://github.com/lunascape/bibi-zip-loader) especially for Bibi, which realized fast progressive loading of zipped EPUBs.



