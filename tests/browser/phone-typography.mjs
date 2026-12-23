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
        if(Name === '/phone.epub') return sendBook(Request, Response, Book);
        if(!Name.startsWith('/bibi/')) throw new Error('Unknown route');
        const File = path.resolve(Distribution, Name.slice(6) || 'index.html');
        if(!File.startsWith(Distribution + path.sep)) throw new Error('Outside distribution');
        Response.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }[path.extname(File)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        Response.end(await fs.readFile(File));
    } catch { Response.writeHead(404); Response.end(); }
});
await new Promise(Resolve => Server.listen(0, '127.0.0.1', Resolve));
const Origin = 'http://127.0.0.1:' + Server.address().port;
const ANDROID_PHONE_UA = 'Mozilla/5.0 (Linux; Android 16; SM-S942B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const DESKTOP_LINUX_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const DESKTOP_WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const EDGE_DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0';

async function openReader(Browser, ContextOptions, InitScript, InitArg) {
    const Context = await Browser.newContext(ContextOptions);
    try {
        const Page = await Context.newPage(), Errors = [];
        Page.on('pageerror', Error => Errors.push(Error.message));
        if(InitScript) await Context.addInitScript(InitScript, InitArg);
        const Parameters = new URLSearchParams({ book: Origin + '/phone.epub', autostart: 'yes', 'reader-view-mode': 'paged', 'keep-settings': 'no', 'resume-from-last-position': 'no' });
        await Page.goto(Origin + '/bibi/?' + Parameters);
        await Page.waitForFunction(() => window.Bibi?.API?.getState().operable, null, { timeout: 30000 });
        await Page.waitForTimeout(250);
        return { Context, Page, Errors, Close: async () => { await Context.close(); } };
    } catch(Error) { await Context.close(); throw Error; }
}

async function metrics(Page) {
    return Page.evaluate(() => {
        const Css = (Selector, Property) => { const Element = document.querySelector(Selector); return Element ? getComputedStyle(Element)[Property] : null; };
        const Box = Selector => { const Element = document.querySelector(Selector); if(!Element) return null; const Rect = Element.getBoundingClientRect(); return { x: Rect.x, y: Rect.y, width: Rect.width, height: Rect.height }; };
        const Item = document.querySelector('iframe.item');
        const RootStyle = getComputedStyle(document.documentElement);
        return {
            device: O.Device.device, reportedOs: O.Device.reportedOs, displayMode: O.Device.displayMode, installed: O.Device.installed,
            datasetDevice: document.documentElement.dataset.device, datasetDisplayMode: document.documentElement.dataset.displayMode,
            phoneScale: O.PhoneScale, rootFont: parseFloat(RootStyle.fontSize),
            screenShortest: O.Device.screenShortest, screenNormalization: O.Device.screenNormalization, layoutWidth: O.Device.layoutWidth, rawScreenShortest: O.Device.rawScreenShortest,
            menu: Box('#bibi-menu'), menuIcon: Box('#bibi-menu-l li .bibi-button-iconbox'), slider: Box('#bibi-slider'),
            notifierFont: parseFloat(Css('#bibi-notifier > div', 'fontSize')), nombreFont: parseFloat(Css('#bibi-nombre', 'fontSize')),
            subpanelFont: parseFloat(Css('#bibi-subpanel_config .bibi-button-label', 'fontSize')),
            bookFont: parseFloat(getComputedStyle(Item.contentDocument.body).fontSize),
            itemBox: Box('iframe.item'), innerWidth, innerHeight, scrollWidth: document.documentElement.scrollWidth,
            touchOS: O.TouchOS, touchClass: O.HTML.classList.contains('touch'), phoneClass: O.HTML.classList.contains('phone'),
            sliderSize: I.Slider?.Size, menuHeight: I.Menu?.Height,
            pages: R.Items[0]?.Pages?.length || 0, pageIndex: R.getPage()?.IndexInItem,
        };
    });
}

const near = (Actual, Expected, Tolerance, Label) => assert.ok(Math.abs(Actual - Expected) <= Tolerance, `${Label}: ${Actual} vs ${Expected} (tolerance ${Tolerance})`);
const normalized = (M) => ({ rootFont: M.rootFont / M.phoneScale, menuHeight: M.menu.height / M.phoneScale, menuWidth: M.menu.width / M.phoneScale, iconWidth: M.menuIcon.width / M.phoneScale, sliderHeight: M.slider.height / M.phoneScale, notifierFont: M.notifierFont / M.phoneScale, nombreFont: M.nombreFont / M.phoneScale, subpanelFont: M.subpanelFont / M.phoneScale, bookFont: M.bookFont / M.phoneScale, itemWidth: M.itemBox.width / M.phoneScale, itemLeft: M.itemBox.x / M.phoneScale, stageWidth: M.innerWidth / M.phoneScale });

// Simulates the metrics reported by an Android Edge/PWA shell on a 1440x3120 phone (DPR 3.5):
// screen.* exposes physical device pixels while the zoomed-out root clientWidth stays at visual width.
const stubEdgePhoneMetrics = ({ physicalWidth, physicalHeight, visualWidth, visualHeight, standalone }) => {
    const ScreenWidth = Object.getOwnPropertyDescriptor(Screen.prototype, 'width');
    const ScreenHeight = Object.getOwnPropertyDescriptor(Screen.prototype, 'height');
    if(ScreenWidth?.get) Object.defineProperty(Screen.prototype, 'width', { configurable: true, get() { return physicalWidth; } });
    if(ScreenHeight?.get) Object.defineProperty(Screen.prototype, 'height', { configurable: true, get() { return physicalHeight; } });
    const ClientWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
    const ClientHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
    if(ClientWidth?.get) Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get() { return this === document.documentElement ? visualWidth : ClientWidth.get.call(this); } });
    if(ClientHeight?.get) Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get() { return this === document.documentElement ? visualHeight : ClientHeight.get.call(this); } });
    if(standalone) {
        const Original = window.matchMedia.bind(window);
        window.matchMedia = Query => /\(\s*display-mode\s*:\s*standalone\s*\)/i.test(Query)
            ? { matches: true, media: Query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }
            : Original(Query);
    }
};

const stubStandaloneMedia = () => {
    const Original = window.matchMedia.bind(window);
    window.matchMedia = Query => /\(\s*display-mode\s*:\s*standalone\s*\)/i.test(Query)
        ? { matches: true, media: Query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }
        : Original(Query);
};

let Browser;
try {
    Browser = await chromium.launch();

    // A 4x-density Android phone at a normal viewport already gets the phone design; DPR alone must not magnify anything.
    const Normal = await openReader(Browser, { viewport: { width: 412, height: 915 }, screen: { width: 412, height: 915 }, deviceScaleFactor: 4, isMobile: true, hasTouch: true, userAgent: ANDROID_PHONE_UA });
    try {
        const M = await metrics(Normal.Page);
        assert.equal(M.device, 'smartphone'); assert.equal(M.reportedOs, 'android'); assert.equal(M.phoneScale, 1);
        assert.equal(M.touchOS, true); assert.equal(M.touchClass, true); assert.equal(M.phoneClass, true);
        near(M.rootFont, 16, 0.01, 'normal root font'); near(M.menu.height, 48, 0.2, 'normal menu height');
        near(M.menuIcon.width, 31, 0.2, 'normal menu icon width');
        near(M.notifierFont, 16, 0.05, 'normal notifier font'); near(M.subpanelFont, 13, 0.05, 'normal subpanel font');
        near(M.bookFont, 16, 0.05, 'normal book font'); assert.ok(M.pages > 1);
        assert.equal(M.scrollWidth, M.innerWidth); assert.deepEqual(Normal.Errors, []);
        const Reference = normalized(M);
        console.log('PASS high-DPI Android phone keeps the phone design without DPR scaling');

        // Same compact phone hardware pretending to be a desktop: 980px virtual viewport, 412px physical screen.
        const Scaled = await openReader(Browser, { viewport: { width: 980, height: 1900 }, screen: { width: 412, height: 915 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: DESKTOP_LINUX_UA });
        try {
            const ExpectedScale = 980 / 412;
            let S = await metrics(Scaled.Page);
            assert.equal(S.device, 'smartphone'); assert.ok(S.reportedOs !== 'android', 'desktop-site UA should not be trusted as Android');
            assert.equal(S.touchOS, true); assert.equal(S.touchClass, true); assert.equal(S.phoneClass, true);
            near(S.phoneScale, ExpectedScale, 0.0001, 'desktop-site phone scale');
            near(S.rootFont, 16 * ExpectedScale, 0.05, 'scaled root font');
            near(S.menu.height, 48 * ExpectedScale, 0.5, 'scaled menu height');
            near(S.menu.width, 980, 0.5, 'scaled menu width');
            near(S.notifierFont, 16 * ExpectedScale, 0.1, 'scaled notifier font'); near(S.subpanelFont, 13 * ExpectedScale, 0.1, 'scaled subpanel font'); near(S.nombreFont, 10 * ExpectedScale, 0.1, 'scaled nombre font');
            near(S.bookFont, 16 * ExpectedScale, 0.1, 'scaled book font'); near(S.menuIcon.width, 31 * ExpectedScale, 0.2, 'scaled menu icon');
            assert.ok(S.pages > 1); assert.equal(S.scrollWidth, S.innerWidth);
            const Physical = normalized(S);
            near(Physical.rootFont, Reference.rootFont, 0.05, 'physical root font parity');
            near(Physical.menuHeight, Reference.menuHeight, 0.5, 'physical menu height parity');
            near(Physical.iconWidth, Reference.iconWidth, 0.2, 'physical icon size parity');
            near(Physical.notifierFont, Reference.notifierFont, 0.1, 'physical notifier font parity');
            near(Physical.nombreFont, Reference.nombreFont, 0.1, 'physical nombre font parity');
            near(Physical.subpanelFont, Reference.subpanelFont, 0.1, 'physical subpanel font parity');
            near(Physical.bookFont, Reference.bookFont, 0.1, 'physical book font parity');
            near(Physical.itemWidth / Physical.stageWidth, Reference.itemWidth / Reference.stageWidth, 0.02, 'physical page-width ratio parity');
            console.log('PASS a phone in desktop-site mode renders the smartphone design at physical phone size');

            // The scaled chrome is real, tappable phone UI: center toggles utilities, edge turns a page.
            await Scaled.Page.touchscreen.tap(490, 1000);
            await Scaled.Page.waitForFunction(() => I.Utilities.UIState === 'active');
            await Scaled.Page.waitForFunction(Expected => document.querySelector('#bibi-slider').getBoundingClientRect().height >= Expected - 1, 64 * ExpectedScale, { timeout: 5000 });
            S = await metrics(Scaled.Page);
            near(S.slider.height, 64 * ExpectedScale, 1, 'scaled slider height');
            near(S.sliderSize, 64 * ExpectedScale, 1, 'cached slider size follows phone scale');
            near(S.menuHeight, 48 * ExpectedScale, 0.5, 'cached menu height follows phone scale');
            await Scaled.Page.touchscreen.tap(490, 1000);
            await Scaled.Page.waitForFunction(() => I.Utilities.UIState === 'default');
            const Before = await Scaled.Page.evaluate(() => R.getPage().IndexInItem);
            await Scaled.Page.touchscreen.tap(14, 1000);
            await Scaled.Page.waitForFunction(Previous => Bibi.API.getState().operable && R.getPage().IndexInItem === Previous + 1, Before, { timeout: 10000 });
            console.log('PASS scaled touch chrome opens at full size and edge taps still turn the page');

            // Rotate the same hardware: the physical width changes orientation, the compensation is recomputed and chrome caches clear.
            const CDP = await Scaled.Context.newCDPSession(Scaled.Page);
            const Rotate = (Width, Height) => CDP.send('Emulation.setDeviceMetricsOverride', { width: Width, height: Height, screenWidth: 412, screenHeight: 915, deviceScaleFactor: 3, mobile: true });
            await Rotate(915, 412);
            await Scaled.Page.waitForFunction(() => O.PhoneScale === 1 && R.Stage.Width === 915 && !R.LayingOut && Bibi.API.getState().operable, null, { timeout: 15000 });
            await Scaled.Page.waitForTimeout(350);
            S = await metrics(Scaled.Page);
            assert.equal(S.phoneScale, 1); near(S.rootFont, 16, 0.05, 'landscape root font'); near(S.menu.height, 48, 0.5, 'landscape menu height');
            near(S.bookFont, 16, 0.1, 'landscape book font'); near(S.sliderSize, 64, 0.5, 'landscape cached slider size'); near(S.menuHeight, 48, 0.5, 'landscape cached menu height');
            assert.ok(S.pages > 1);
            await Rotate(980, 1900);
            await Scaled.Page.waitForFunction(Scale => Math.abs((O.PhoneScale || 0) - Scale) < 0.001 && R.Stage.Width === 980 && !R.LayingOut && Bibi.API.getState().operable, ExpectedScale, { timeout: 15000 });
            await Scaled.Page.waitForTimeout(350);
            S = await metrics(Scaled.Page);
            near(S.phoneScale, ExpectedScale, 0.0001, 'rotated-back scale'); near(S.rootFont, 16 * ExpectedScale, 0.05, 'rotated-back root font'); near(S.menu.height, 48 * ExpectedScale, 0.5, 'rotated-back menu height'); near(S.bookFont, 16 * ExpectedScale, 0.1, 'rotated-back book font');
            assert.ok(S.pages > 1);
            console.log('PASS rotation drops and restores the phone font compensation with its cached chrome sizes');

            // A reader font-size step still multiplies the phone base rather than replacing it.
            await Scaled.Page.evaluate(() => I.TextSetter.change({ FontSize: { Step: 1 } }));
            await Scaled.Page.waitForFunction(() => !R.LayingOut && !O.Busy && I.TextSetter.X.get('FontSize').Setting.Step === 1, null, { timeout: 15000 });
            await Scaled.Page.waitForTimeout(350);
            const Changed = await metrics(Scaled.Page);
            near(Changed.bookFont / S.bookFont, 1.25, 0.03, 'font-size step keeps phone base');
            assert.deepEqual(Scaled.Errors, []);
            console.log('PASS text-size changes compose with the scaled phone base');
        } finally { await Scaled.Close(); }

        // An installed PWA with a desktop-like UA still uses the phone design on phone hardware, at both normal and virtual widths.
        for(const PwaViewport of [{ viewport: { width: 412, height: 915 }, expectedScale: 1 }, { viewport: { width: 980, height: 1900 }, expectedScale: 980 / 412 }]) {
            const Pwa = await openReader(Browser, { viewport: PwaViewport.viewport, screen: { width: 412, height: 915 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: DESKTOP_LINUX_UA }, stubStandaloneMedia);
            try {
                const M = await metrics(Pwa.Page);
                assert.equal(M.device, 'smartphone'); assert.equal(M.installed, true); assert.equal(M.displayMode, 'standalone');
                assert.equal(M.datasetDevice, 'smartphone'); assert.equal(M.datasetDisplayMode, 'standalone');
                assert.equal(M.touchOS, true); assert.equal(M.phoneClass, true); near(M.phoneScale, PwaViewport.expectedScale, 0.0001, 'PWA phone scale');
                near(M.rootFont / M.phoneScale, 16, 0.05, 'PWA physical root font'); near(M.bookFont / M.phoneScale, 16, 0.1, 'PWA physical book font');
                near(M.menu.height / M.phoneScale, 48, 0.5, 'PWA physical menu height'); assert.ok(M.pages > 1); assert.deepEqual(Pwa.Errors, []);
            } finally { await Pwa.Close(); }
        }
        console.log('PASS installed PWA on phone hardware always uses the phone design (normal and virtual widths)');

        // Galaxy S26 Edge PWA on Edge Android: 1440x3120 device-pixel screen metrics, DPR 3.5, a 980px desktop-site
        // layout viewport, and a root clientWidth that only reports the zoomed-out visual width (412px).
        for(const EdgeCase of [
            { name: 'physical screen pixels', physicalWidth: 1440, physicalHeight: 3120, expectedShortest: 1440 / 3.5, expectedScale: Math.min(3, 980 / (1440 / 3.5)), normalization: 'device-pixels' },
            { name: 'virtual screen width', physicalWidth: 945, physicalHeight: 3120, expectedShortest: 945 / 3.5, expectedScale: 3, normalization: 'installed-virtual-screen' },
        ]) {
            const Edge = await openReader(Browser, { viewport: { width: 980, height: 1900 }, screen: { width: 412, height: 915 }, deviceScaleFactor: 3.5, isMobile: true, hasTouch: true, userAgent: EDGE_DESKTOP_UA }, stubEdgePhoneMetrics, { physicalWidth: EdgeCase.physicalWidth, physicalHeight: EdgeCase.physicalHeight, visualWidth: 412, visualHeight: 915, standalone: true });
            try {
                const M = await metrics(Edge.Page);
                assert.equal(M.device, 'smartphone'); assert.equal(M.installed, true); assert.equal(M.displayMode, 'standalone');
                assert.equal(M.screenNormalization, EdgeCase.normalization); assert.equal(M.rawScreenShortest, EdgeCase.physicalWidth);
                near(M.screenShortest, EdgeCase.expectedShortest, 0.0001, 'Edge corrected screen shortest side');
                assert.equal(M.layoutWidth, 980);
                near(M.phoneScale, EdgeCase.expectedScale, 0.0001, 'Edge phone scale');
                near(M.rootFont, 16 * EdgeCase.expectedScale, 0.05, 'Edge scaled root font');
                near(M.menu.height, 48 * EdgeCase.expectedScale, 0.5, 'Edge scaled menu height');
                near(M.bookFont, 16 * EdgeCase.expectedScale, 0.1, 'Edge scaled book font');
                near(M.bookFont / M.phoneScale, 16, 0.1, 'Edge physical book font');
                assert.ok(M.pages > 1); assert.equal(M.scrollWidth, M.innerWidth); assert.deepEqual(Edge.Errors, []);
                console.log('PASS Galaxy S26 Edge PWA with ' + EdgeCase.name + ' keeps physical phone typography');
            } finally { await Edge.Close(); }
        }

        // Desktop PWA / high-DPI desktop and iPad-like wide touch hardware stay desktop; standalone alone never forces a phone.
        const Desktop = await openReader(Browser, { viewport: { width: 1200, height: 800 }, screen: { width: 1920, height: 1080 }, deviceScaleFactor: 2, userAgent: DESKTOP_WINDOWS_UA }, stubStandaloneMedia);
        try {
            const M = await metrics(Desktop.Page);
            assert.equal(M.device, 'desktop'); assert.equal(M.installed, true); assert.equal(M.displayMode, 'standalone');
            assert.equal(M.phoneScale, 1); assert.equal(M.touchOS, false); near(M.rootFont, 16, 0.01, 'desktop root font');
            near(M.menu.height, 39, 0.2, 'desktop menu height'); near(M.bookFont, 16, 0.05, 'desktop book font'); assert.ok(M.pages > 1); assert.deepEqual(Desktop.Errors, []);
        } finally { await Desktop.Close(); }
        console.log('PASS high-DPI desktop and desktop PWA remain desktop without phone scaling');
    } finally { await Normal.Close(); }

    console.log('PASS phone typography and PWA classification regressions');
} finally {
    if(Browser) await Browser.close();
    Server.closeAllConnections();
    await new Promise(Resolve => Server.close(Resolve));
}
