import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createReflowFixture } from './fixtures.mjs';
import { sendBook } from './book-server.mjs';

const Repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const Distribution = path.join(Repository, '__dist/bibi');
const Book = await createReflowFixture(true);
const Server = http.createServer(async (Request, Response) => {
    try {
        const Name = new URL(Request.url, 'http://localhost').pathname;
        if(Name === '/vertical.epub') return sendBook(Request, Response, Book);
        if(!Name.startsWith('/bibi/')) throw new Error('Unknown route');
        const File = path.resolve(Distribution, Name.slice(6) || 'index.html');
        if(!File.startsWith(Distribution + path.sep)) throw new Error('Outside distribution');
        Response.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }[path.extname(File)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        Response.end(await fs.readFile(File));
    } catch { Response.writeHead(404); Response.end(); }
});
await new Promise(Resolve => Server.listen(0, '127.0.0.1', Resolve));
const Origin = 'http://127.0.0.1:' + Server.address().port;

const geometry = async (Name, Options) => {
    const Context = await Browser.newContext(Options.context);
    try {
        const Page = await Context.newPage(), Errors = [];
        Page.on('pageerror', Error => Errors.push(Error.message));
        const Parameters = new URLSearchParams({
            book: Origin + '/vertical.epub',
            autostart: 'yes',
            'reader-view-mode': 'paged',
            'keep-settings': 'no',
            'resume-from-last-position': 'no',
            'book-key': 'compact-gutter-' + Name,
            'content-hash': 'compact-gutter',
            'base-fontsize': String(Options.fontSize || 16)
        });
        await Page.goto(Origin + '/bibi/?' + Parameters);
        await Page.waitForFunction(() => window.Bibi?.API?.getState().operable);
        const Geometry = await Page.evaluate(() => {
            const Item = document.querySelector('iframe.item');
            return {
                stageWidth: innerWidth,
                screenWidth: screen.width,
                contentWidth: parseFloat(Item.style.width),
                outerWidth: Item.getBoundingClientRect().width,
                left: Item.getBoundingClientRect().left,
                fontSize: parseFloat(getComputedStyle(Item.contentDocument.body).fontSize),
                pages: document.querySelectorAll('.page').length
            };
        });
        assert.deepEqual(Errors, []);
        assert.ok(Geometry.pages > 1, JSON.stringify({ Name, Geometry }));
        return Geometry;
    } finally { await Context.close(); }
};

const gutterLinesOf = Geometry => ((Geometry.stageWidth - 48 - Geometry.contentWidth) / 2) / Geometry.fontSize;
const assertCompactGutter = Geometry => {
    const Lines = gutterLinesOf(Geometry);
    assert.ok(Lines >= 0.65 && Lines <= 1.6, JSON.stringify({ Geometry, Lines }));
    assert.ok(Geometry.contentWidth / Geometry.stageWidth >= 0.68, JSON.stringify({ Geometry, Lines }));
};

let Browser;
try {
    Browser = await chromium.launch();
    const CompactPhone = await geometry('phone', {
        context: { viewport: { width: 360, height: 640 }, screen: { width: 360, height: 780 }, isMobile: true, hasTouch: true }
    });
    assertCompactGutter(CompactPhone);

    const CompactVirtualWidth = await geometry('phone-desktop-width', {
        context: { viewport: { width: 980, height: 1440 }, screen: { width: 360, height: 780 }, isMobile: true, hasTouch: true }
    });
    assertCompactGutter(CompactVirtualWidth);

    const LargeFontPhone = await geometry('phone-large-font', {
        fontSize: 24,
        context: { viewport: { width: 360, height: 640 }, screen: { width: 360, height: 780 }, isMobile: true, hasTouch: true }
    });
    assertCompactGutter(LargeFontPhone);

    const NarrowDesktop = await geometry('narrow-desktop', {
        context: { viewport: { width: 360, height: 640 }, screen: { width: 1280, height: 1024 } }
    });
    assertCompactGutter(NarrowDesktop);

    const RoomyDesktop = await geometry('roomy-desktop', {
        context: { viewport: { width: 980, height: 1440 }, screen: { width: 1280, height: 1024 } }
    });
    assert.ok(RoomyDesktop.contentWidth / RoomyDesktop.stageWidth <= 0.9, JSON.stringify(RoomyDesktop));
    const RoomyLines = gutterLinesOf(RoomyDesktop);
    assert.ok(RoomyLines >= 3 && RoomyLines <= 4.8, JSON.stringify({ Geometry: RoomyDesktop, Lines: RoomyLines }));

    console.log('PASS compact surfaces keep a one-line text gutter while roomy surfaces keep four lines');
} finally {
    if(Browser) await Browser.close();
    Server.closeAllConnections();
    await new Promise(Resolve => Server.close(Resolve));
}
