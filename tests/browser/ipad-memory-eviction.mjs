import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import JSZip from 'jszip';
import { createLargeImageZipFixture, createPDFFixture } from './fixtures.mjs';

const Repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const Distribution = path.join(Repository, '__dist/bibi');

// 30-page ImageZIP served WITHOUT Range (exercises at-once lazy extraction + Turner LRU eviction on iPad).
const MangaZipBuf = await createLargeImageZipFixture(30, 320, 480);

// 30-page Fixed-Layout EPUB manga served WITHOUT Range (exercises at-once placeholders + child image blob revocation).
const BaseZip = await JSZip.loadAsync(MangaZipBuf);
const PngBytes = await BaseZip.file('001.png').async('uint8array');
const Fxl = new JSZip();
Fxl.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
Fxl.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);
const Manifest = [], Spine = [];
for(let i = 1; i <= 30; i++) {
    const n = String(i).padStart(3, '0');
    Fxl.file(`OEBPS/img/${n}.png`, PngBytes);
    Fxl.file(`OEBPS/p${n}.xhtml`, `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><meta name="viewport" content="width=320, height=480"/></head><body style="margin:0"><img src="img/${n}.png" style="width:320px;height:480px"/></body></html>`);
    Manifest.push(`<item id="i${n}" href="img/${n}.png" media-type="image/png"/><item id="p${n}" href="p${n}.xhtml" media-type="application/xhtml+xml"/>`);
    Spine.push(`<itemref idref="p${n}"/>`);
}
Fxl.file('OEBPS/package.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">fxl-30</dc:identifier><dc:title>FXL 30</dc:title><dc:language>ja</dc:language><meta property="rendition:layout">pre-paginated</meta></metadata><manifest>${Manifest.join('')}</manifest><spine page-progression-direction="rtl">${Spine.join('')}</spine></package>`);
const FxlBuf = await Fxl.generateAsync({ type: 'nodebuffer' });

// 40-page PDF
const PdfBuf = createPDFFixture(40, 320, 480);

const Server = http.createServer(async (Request, Response) => {
    const Name = new URL(Request.url, 'http://localhost').pathname;
    if(Name === '/manga-atonce.zip') { Response.writeHead(200, { 'Content-Type': 'application/zip', 'Cache-Control': 'no-store' }); Response.end(MangaZipBuf); return; }
    if(Name === '/manga-fxl.epub') { Response.writeHead(200, { 'Content-Type': 'application/epub+zip', 'Cache-Control': 'no-store' }); Response.end(FxlBuf); return; }
    if(Name === '/manga.pdf') { Response.writeHead(200, { 'Content-Type': 'application/pdf', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' }); Response.end(PdfBuf); return; }
    if(!Name.startsWith('/bibi/')) { Response.writeHead(404); Response.end(); return; }
    const File = path.resolve(Distribution, Name.slice(6) || 'index.html');
    if(!File.startsWith(Distribution + path.sep)) { Response.writeHead(403); Response.end(); return; }
    try {
        const Ext = path.extname(File);
        const Type = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' }[Ext] || 'application/octet-stream';
        Response.writeHead(200, { 'Content-Type': Type, 'Cache-Control': 'no-store' });
        Response.end(await fs.readFile(File));
    } catch { Response.writeHead(404); Response.end(); }
});
await new Promise(Resolve => Server.listen(0, '127.0.0.1', Resolve));
const Origin = 'http://127.0.0.1:' + Server.address().port;

const Browser = await chromium.launch();
try {
    const Context = await Browser.newContext({ ...devices['iPad Pro 11'], viewport: { width: 834, height: 1194 } });
    const verifyBook = async (Label, UrlPath, ExpectedMaxLoaded, IsPdf = false) => {
        const Page = await Context.newPage();
        const Errors = [];
        Page.on('pageerror', Err => Errors.push(Err.message));
        await Page.goto(`${Origin}/bibi/?book=${encodeURIComponent(Origin + UrlPath)}&autostart=yes&reader-view-mode=paged&keep-settings=no&resume-from-last-position=no`);
        await Page.waitForFunction(() => window.Bibi?.API?.getState().operable, { timeout: 20000 });
        const snap = () => Page.evaluate(Pdf => ({
            touch: !!O.TouchOS,
            policy: B.ExtractionPolicy,
            items: R.Items.length,
            loaded: R.Items.filter(Item => Item.Loaded).length,
            iframes: document.querySelectorAll('iframe.item').length,
            blobURLs: B.BlobURLs ? B.BlobURLs.size : -1,
            pdfLive: Pdf ? PDF.Live.size : 0,
            pdfLimits: Pdf ? PDF.Limits : null,
            unextracted: Object.values(B.Package.Manifest).filter(Src => Src && Src.ArchiveName && !Src.Content && !Src.URI).length,
        }), IsPdf);

        const AtOpen = await snap();
        console.log(`[${Label}] OPEN:`, JSON.stringify(AtOpen));
        assert.equal(AtOpen.touch, true, `${Label}: must detect iPad TouchOS`);
        assert.ok(AtOpen.loaded <= ExpectedMaxLoaded, `${Label}: open loaded ${AtOpen.loaded} > ${ExpectedMaxLoaded}`);
        assert.ok(AtOpen.iframes <= ExpectedMaxLoaded, `${Label}: open iframes ${AtOpen.iframes} > ${ExpectedMaxLoaded}`);
        if(!IsPdf) assert.ok(AtOpen.unextracted >= 20, `${Label}: large at-once archive must defer most binaries (${AtOpen.unextracted})`);

        let PeakLoaded = AtOpen.loaded, PeakIframes = AtOpen.iframes, PeakBlobs = AtOpen.blobURLs, PeakPdf = AtOpen.pdfLive;
        for(let Idx = 2; Idx <= 26; Idx += 2) {
            await Page.evaluate(i => R.focusOn({ Item: R.Items[i] }, { Duration: 0 }), Idx);
            await Page.waitForFunction(i => R.Items[i]?.Loaded && R.Items[i]?.contentDocument?.querySelector('img')?.naturalWidth > 0, Idx, { timeout: 10000 });
            await Page.waitForTimeout(120);
            const Snap = await snap();
            PeakLoaded = Math.max(PeakLoaded, Snap.loaded);
            PeakIframes = Math.max(PeakIframes, Snap.iframes);
            PeakBlobs = Math.max(PeakBlobs, Snap.blobURLs);
            PeakPdf = Math.max(PeakPdf, Snap.pdfLive);
        }
        const AfterWalk = await snap();
        console.log(`[${Label}] AFTER 26p WALK:`, JSON.stringify(AfterWalk), 'PEAKS:', { PeakLoaded, PeakIframes, PeakBlobs, PeakPdf });
        assert.ok(AfterWalk.loaded <= ExpectedMaxLoaded + 2, `${Label}: loaded items must stay bounded (${AfterWalk.loaded})`);
        assert.ok(AfterWalk.iframes <= ExpectedMaxLoaded + 2, `${Label}: mounted iframes must stay bounded (${AfterWalk.iframes})`);
        assert.ok(AfterWalk.blobURLs <= ExpectedMaxLoaded + 6, `${Label}: blob URLs must stay bounded (${AfterWalk.blobURLs})`);
        if(IsPdf) assert.ok(AfterWalk.pdfLive <= 6, `${Label}: PDF.Live must stay <= 6 on iPad (${AfterWalk.pdfLive})`);

        const EvictedP0 = await Page.evaluate(() => !R.Items[0].Loaded);
        await Page.evaluate(() => R.focusOn({ Item: R.Items[0] }, { Duration: 0 }));
        await Page.waitForFunction(() => R.Items[0]?.Loaded && R.Items[0]?.contentDocument?.querySelector('img')?.naturalWidth > 0, { timeout: 10000 });
        console.log(`PASS ${Label}: evictedP0=${EvictedP0}, peakIframes=${PeakIframes}, peakBlobs=${PeakBlobs}, peakPdf=${PeakPdf}`);
        assert.equal(EvictedP0, true, `${Label}: page 0 must have been evicted after walking to page 26`);
        assert.deepEqual(Errors, [], `${Label}: must have zero pageerrors`);
        await Page.close();
    };

    await verifyBook('iPad ImageZIP 30p (at-once)', '/manga-atonce.zip', 8, false);
    await verifyBook('iPad Fixed-Layout EPUB 30p (at-once)', '/manga-fxl.epub', 8, false);
    await verifyBook('iPad PDF 40p', '/manga.pdf', 8, true);
} finally {
    await Browser.close();
    Server.close();
}
