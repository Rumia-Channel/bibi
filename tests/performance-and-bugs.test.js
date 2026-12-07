import assert from 'node:assert/strict';
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import JSZip from 'jszip';

const SavedGlobals = new Map();
const GlobalNames = ['ENV_VERSION', 'ENV_DEVELOPMENT', 'window', 'document', 'Worker', 'Bibi', 'B', 'S', 'I', 'O', 'R', 'L', 'C', 'E'];

let Context, BookMod, ZipMod, PdfMod, WritingModeMod;
let createTurner;

beforeAll(async () => {
    for(const Name of GlobalNames) SavedGlobals.set(Name, Object.getOwnPropertyDescriptor(globalThis, Name));
    globalThis.ENV_VERSION = 'test';
    globalThis.ENV_DEVELOPMENT = false;
    globalThis.window = globalThis;
    globalThis.document = {
        currentScript: { src: 'http://localhost/bibi/resources/scripts/bibi.js' },
        documentElement: { classList: { add() {}, remove() {}, toggle() {} } },
        body: { clientWidth: 1024, clientHeight: 768 },
        createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
        addEventListener() {}
    };
    globalThis.Worker = class extends EventTarget {};
    Context = await import('../__src/bibi/resources/scripts/bibi.heart.context.mjs');
    BookMod = await import('../__src/bibi/resources/scripts/bibi.heart.book.mjs');
    ZipMod = await import('../__src/bibi/resources/scripts/bibi.heart.zip.mjs');
    await import('../__src/bibi/resources/scripts/bibi.heart.operator.mjs');
    PdfMod = await import('../__src/bibi/resources/scripts/bibi.heart.pdf.mjs');
    WritingModeMod = await import('../__src/bibi/resources/scripts/bibi.heart.pdf.writing-mode.mjs');
    await import('../__src/bibi/resources/scripts/bibi.heart.interface.mjs');
    createTurner = Context.I.Turner.create;
});

const flush = () => new Promise(resolve => setImmediate(resolve));

describe('iPad/low-memory Turner LRU eviction', () => {
    let SavedState;
    beforeEach(() => {
        const { R, I, O, L, S, C, E } = Context;
        const { B } = BookMod;
        SavedState = [R, I, O, L, S, C, E, B].map(Target => [Target, Object.getOwnPropertyDescriptors(Target)]);
        const Events = new EventTarget();
        E.add = (Names, Listener) => { for(const Name of Array.isArray(Names) ? Names : [Names]) Events.addEventListener(Name, Listener); };
        E.bind = E.add;
        E.dispatch = Name => Events.dispatchEvent(new Event(Name));
        O.log = () => {};
        O.RangeLoader = null;
        O.TouchOS = true; // Constrained iPad/mobile profile (MaxLiveItems = 8)
        B.Type = 'ImageZIP';
        S['allow-placeholders'] = true;
        C.L_AXIS_D = 1;
        R.DoNotTurn = false;
        R.TwoPane = false;
        R.Orientation = 'portrait';
        R.PDFEvicted = false;
        R.Items = Array.from({ length: 30 }, (_, Index) => ({
            Index, Loaded: false, Turned: 'Down', AllowPlaceholder: true, PrePaginated: true
        }));
        R.Spreads = R.Items.map(Item => {
            const Spread = { Index: Item.Index, Items: [Item] };
            Item.Spread = Spread;
            return Spread;
        });
        I.ScrollObserver = { History: [2, 1] };
        I.PageObserver = { Current: { List: [{ Page: { Item: R.Items[0] } }], Items: [R.Items[0]] }, IntersectingPages: [] };
        L.loadItem = async (Item, { AllowPlaceholder }) => {
            if(AllowPlaceholder) { Item.Loaded = false; Item.Turned = 'Down'; return Item; }
            Item.Loaded = true;
            Item.Turned = 'Up';
            return Item;
        };
        R.layOutItem = async Item => Item;
        R.layOutSpread = async Spread => Spread;
        I.Turner.LiveItems = new Set();
        createTurner();
    });

    afterEach(async () => {
        Context.I.Turner.TurningProcessID = null;
        await flush();
        for(const [Target, Descriptors] of SavedState) {
            for(const Key of Reflect.ownKeys(Target)) if(!Object.hasOwn(Descriptors, Key)) delete Target[Key];
            Object.defineProperties(Target, Descriptors);
        }
    });

    test('flipping through 25+ manga pages evicts distant pages and bounds live items on TouchOS', async () => {
        const { R, I } = Context;
        for(let i = 0; i < 25; i++) {
            I.PageObserver.Current = { List: [{ Page: { Item: R.Items[i] } }], Items: [R.Items[i]] };
            I.Turner.turnItems({ Origin: R.Items[i] });
            for(let k = 0; k < 6; k++) await flush();
        }
        const LiveIndices = R.Items.filter(Item => Item.Loaded && Item.Turned === 'Up').map(Item => Item.Index);
        expect(LiveIndices.length).toBeLessThanOrEqual(8);
        expect(LiveIndices).toContain(24); // current page stays loaded
        expect(LiveIndices).not.toContain(0); // distant page 0 was evicted
        expect(LiveIndices).not.toContain(1);
    });

    test('returning to an evicted page reloads it cleanly', async () => {
        const { R, I } = Context;
        for(let i = 0; i < 20; i++) {
            I.PageObserver.Current = { List: [{ Page: { Item: R.Items[i] } }], Items: [R.Items[i]] };
            I.Turner.turnItems({ Origin: R.Items[i] });
            for(let k = 0; k < 6; k++) await flush();
        }
        expect(R.Items[0].Loaded).toBe(false);
        I.PageObserver.Current = { List: [{ Page: { Item: R.Items[0] } }], Items: [R.Items[0]] };
        I.Turner.turnItems({ Origin: R.Items[0] });
        for(let k = 0; k < 6; k++) await flush();
        expect(R.Items[0].Loaded).toBe(true);
        expect(R.Items[0].Turned).toBe('Up');
    });
});

describe('at-once large binary archive lazy extraction & O.releaseSource', () => {
    test('archives with >16 binary images defer decompression and re-extract lazily via O.file', async () => {
        const { O, B: CtxB } = { O: Context.O, B: BookMod.B };
        const SavedB = Object.getOwnPropertyDescriptors(CtxB);
        const SavedGlobal = {
            Bibi: globalThis.Bibi, B: globalThis.B, S: globalThis.S, I: globalThis.I, O: globalThis.O
        };
        try {
            globalThis.Bibi = { ErrorMessages: { DataInvalid: 'Data Invalid', NotFound: 'Not Found' }, x: () => init => init() };
            globalThis.B = CtxB;
            globalThis.S = { autostart: true };
            globalThis.I = { Catcher: {} };
            globalThis.O = O;
            CtxB.Package = { Source: {}, Metadata: {}, Manifest: {}, Spine: [] };
            CtxB.Archive = null;
            CtxB.BlobURLs = new Set();
            CtxB.ExtractionPolicy = 'at-once';
            await import('../__src/bibi/extensions/extractor/at-once.js?perf-test');

            const Zip = new JSZip();
            for(let i = 1; i <= 20; i++) Zip.file(`manga/${String(i).padStart(3, '0')}.png`, `img-bytes-${i}`);
            const Bytes = await Zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
            await O.loadZippedBookData(new File([Bytes], 'manga.zip'));

            expect(CtxB.Type).toBe('ImageZIP');
            expect(CtxB.Archive).toBeTruthy();
            expect(CtxB.ImagePaths.length).toBe(20);
            // Deferred binary entries must NOT be eagerly decompressed into Content
            const FirstEntry = CtxB.Package.Manifest['manga/001.png'];
            expect(FirstEntry.Content).toBeUndefined();
            expect(FirstEntry.ArchiveName).toBe('manga/001.png');

            // Lazy extraction on demand via O.file succeeds
            const Loaded = await O.file(FirstEntry);
            expect(Loaded.Content).toBeInstanceOf(Blob);
            expect(await Loaded.Content.text()).toBe('img-bytes-1');

            // Releasing source frees Content & URI, and re-extracting works again
            Loaded.URI = 'blob:http://localhost/fake-1';
            O.releaseSource(Loaded, []);
            expect(Loaded.URI).toBe('');
            expect(Loaded.Content).toBe('');

            const Reloaded = await O.file(Loaded);
            expect(await Reloaded.Content.text()).toBe('img-bytes-1');
        } finally {
            for(const Key of Reflect.ownKeys(CtxB)) if(!Object.hasOwn(SavedB, Key)) delete CtxB[Key];
            Object.defineProperties(CtxB, SavedB);
            Object.assign(globalThis, SavedGlobal);
        }
    });
});

describe('Verified bug fixes & guards', () => {
    test('O.getElementCoord terminates safely when offsetParent chain ends before OPa', () => {
        const Root = { tagName: 'DIV', offsetLeft: 10, offsetTop: 20, offsetParent: null };
        const Child = { tagName: 'SPAN', offsetLeft: 5, offsetTop: 7, offsetParent: Root };
        const UnrelatedParent = { tagName: 'MAIN' };
        expect(Context.O.getElementCoord(Child, UnrelatedParent)).toEqual({ X: 15, Y: 27 });
    });

    test('O.revokeAllBlobURLs preserves Bibi.BookStyleURL while revoking book URLs', () => {
        const Revoked = [];
        const OrigRevoke = URL.revokeObjectURL;
        URL.revokeObjectURL = url => Revoked.push(url);
        const PrevStyle = Context.Bibi.BookStyleURL;
        try {
            Context.Bibi.BookStyleURL = 'blob:http://localhost/book-style';
            BookMod.B.BlobURLs = new Set(['blob:http://localhost/book-style', 'blob:http://localhost/page-1', 'blob:http://localhost/cover']);
            const Count = Context.O.revokeAllBlobURLs();
            expect(Count).toBe(2);
            expect(Revoked).toEqual(['blob:http://localhost/page-1', 'blob:http://localhost/cover']);
            expect(BookMod.B.BlobURLs.has('blob:http://localhost/book-style')).toBe(true);
        } finally {
            URL.revokeObjectURL = OrigRevoke;
            Context.Bibi.BookStyleURL = PrevStyle;
        }
    });

    test('zip classification rejects path traversal segments (zip-slip hardening)', () => {
        expect(ZipMod.isExcludedPath('../secret.png')).toBe(true);
        expect(ZipMod.isExcludedPath('manga/../../escape.jpg')).toBe(true);
        expect(ZipMod.isExcludedPath('manga/001.jpg')).toBe(false);
        const Classified = ZipMod.classifyEntries(['../escape.png', 'manga/001.png', 'manga/002.png']);
        expect(Classified.Type).toBe('ImageZIP');
        expect(Classified.ImagePaths).toEqual(['manga/001.png', 'manga/002.png']);
    });

    test('PDF.Limits dynamically adapts to O.TouchOS', () => {
        const PrevTouch = Context.O.TouchOS;
        try {
            Context.O.TouchOS = true;
            expect(PdfMod.PDF.Limits.Constrained).toBe(true);
            expect(PdfMod.PDF.Limits.LiveLimit).toBe(6);
            expect(PdfMod.PDF.Limits.MaxConcurrentRenders).toBe(1);
            Context.O.TouchOS = false;
            expect(PdfMod.PDF.Limits.Constrained).toBe(false);
            expect(PdfMod.PDF.Limits.LiveLimit).toBe(12);
            expect(PdfMod.PDF.Limits.MaxConcurrentRenders).toBe(2);
        } finally {
            Context.O.TouchOS = PrevTouch;
        }
    });

    test('writing-mode analyzer respects maxPageGlyphs cap without losing direction signal', () => {
        const Items = Array.from({ length: 100 }, (_, i) => ({
            str: 'あいうえおかきくけこ'.repeat(10),
            transform: [12, 0, 0, 12, 500 - i * 16, 700],
            width: 12,
            height: 1200,
            dir: 'ttb',
            fontName: 'vfont'
        }));
        const Result = WritingModeMod.analyzePageWritingMode(Items, { vfont: { vertical: true } }, { maxPageGlyphs: 200 });
        assert.equal(Result.mode, WritingModeMod.WritingMode.Vertical);
    });

    test('O.releaseSource tracks transitive CSS -> image dependencies without premature revocation', () => {
        const Revoked = [];
        const OrigRevoke = URL.revokeObjectURL;
        URL.revokeObjectURL = url => Revoked.push(url);
        const PrevPolicy = BookMod.B.ExtractionPolicy;
        const PrevArchive = BookMod.B.Archive;
        const PrevCover = BookMod.B.CoverImage;
        try {
            BookMod.B.ExtractionPolicy = 'on-the-fly';
            BookMod.B.Archive = null;
            BookMod.B.CoverImage = {};
            const SharedImg = { Path: 'img/shared.png', URI: 'blob:http://localhost/shared', Content: '' };
            const PrivateImg = { Path: 'img/private.png', URI: 'blob:http://localhost/private', Content: '' };
            const CssA = { Path: 'css/a.css', URI: 'blob:http://localhost/css-a', Content: '', Resources: [SharedImg, PrivateImg] };
            const CssB = { Path: 'css/b.css', URI: 'blob:http://localhost/css-b', Content: '', Resources: [SharedImg] };
            const PageA = { Path: 'p1.xhtml', URI: 'blob:http://localhost/p1', Content: '', Resources: [CssA] };
            const PageB = { Path: 'p2.xhtml', URI: 'blob:http://localhost/p2', Content: '', Resources: [CssB] };

            Context.O.releaseSource(PageA, [{ Source: PageB, Loaded: true }]);
            expect(Revoked).toContain('blob:http://localhost/p1');
            expect(Revoked).toContain('blob:http://localhost/css-a');
            expect(Revoked).toContain('blob:http://localhost/private');
            expect(Revoked).not.toContain('blob:http://localhost/shared');
            expect(SharedImg.URI).toBe('blob:http://localhost/shared');
            expect(PrivateImg.URI).toBe('');
        } finally {
            URL.revokeObjectURL = OrigRevoke;
            BookMod.B.ExtractionPolicy = PrevPolicy;
            BookMod.B.Archive = PrevArchive;
            BookMod.B.CoverImage = PrevCover;
        }
    });

    test('RangeFinder._find maps Unicode case-folding length expansion (U+0130) to exact original offsets', () => {
        const { I, S, E } = Context;
        const SavedRF = I.RangeFinder;
        const SavedUseSearch = S['use-search'];
        const SavedEAdd = E.add, SavedEDispatch = E.dispatch;
        try {
            S['use-search'] = false;
            E.add = () => {};
            E.dispatch = () => {};
            I.RangeFinder.create();
            const TextNode = { nodeType: 3, textContent: 'İabc', childNodes: [] };
            const Edges = I.RangeFinder._find(TextNode, 'b', { CaseSensitive: false });
            expect(Edges).toBeTruthy();
            expect(Edges[0].Offsets).toEqual([2, 3]);
            expect(Edges[0].Content).toBe('b');
            const EdgesI = I.RangeFinder._find(TextNode, 'c', { CaseSensitive: false });
            expect(EdgesI[0].Offsets).toEqual([3, 4]);
            expect(EdgesI[0].Content).toBe('c');
        } finally {
            I.RangeFinder = SavedRF;
            S['use-search'] = SavedUseSearch;
            E.add = SavedEAdd;
            E.dispatch = SavedEDispatch;
        }
    });
});
