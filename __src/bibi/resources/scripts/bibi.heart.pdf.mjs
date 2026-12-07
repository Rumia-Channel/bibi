// Heart of Bibi — PDF (pdf.js): lazy-loaded parsing and page rasterizing (split from bibi.heart.js; peers via shared context, no cycles)

import { Bibi, O, R, I, S } from './bibi.heart.context.mjs';
import { analyzePageWritingMode, analyzeDocumentWritingMode, WritingMode } from './bibi.heart.pdf.writing-mode.mjs';

// pdf.js ships as plain ES modules beside the reader (never bundled into it): it is fetched only when a PDF is actually opened.
// The worker is a module worker; pdf.js falls back to its main-thread "fake worker" when a Worker cannot start.

const PDFjsURL       = () => O.versionedURL(new URL('../pdf/pdf.mjs',        Bibi.Script.src).href);
const PDFjsWorkerURL = () => O.versionedURL(new URL('../pdf/pdf.worker.mjs', Bibi.Script.src).href);
// The resource directories are addressed by prefix: pdf.js appends the file name, so these URLs carry no query.
const PDFjsResourceURL = (Name) => new URL('../pdf/' + Name, Bibi.Script.src).href;

const RasterScale = 2; // device pixels per PDF point: the page is fitted to the stage by a CSS transform, so a little headroom keeps it sharp
const MinReadableScale = 1.25; // fitting a page to the stage never makes its text smaller than this within the memory limit (a legal page on a phone stays readable)
const MaxDevicePixelRatio = 2; // the headroom over the CSS pixels of the stage: a 3x screen is not worth the memory it costs
const RangeChunkSize = 65536; // the bytes pdf.js asks for at once from a remote or a large local file
const RangeFileSize = 4 * 1024 * 1024; // a local file larger than this is read by ranges, never as a whole (a tablet cannot hold a big PDF twice)
const MaxPageContents = 64; // the pages whose text content is kept (a whole-document search must not keep every page it touches)

// The memory and render budget of the device. A touch device whose memory the browser does not reveal is given the constrained budget:
// a tablet that throws a tab away over a few hundred megabytes of raster is worse than a page that is a little less sharp.
const getLimits = () => {
    const DeviceMemory = (typeof navigator != 'undefined' && navigator) ? navigator.deviceMemory : undefined;
    const Constrained = !!(O.TouchOS || (typeof DeviceMemory == 'number' && DeviceMemory > 0 && DeviceMemory <= 4));
    return Constrained ? {
        Constrained: true,
        MaxRasterSide: 2560,
        MaxRasterPixels: 6 * 1024 * 1024,
        MaxTotalRasterPixels: 28 * 1024 * 1024,
        LiveLimit: 6,
        MaxConcurrentRenders: 1
    } : {
        Constrained: false,
        MaxRasterSide: 4096,
        MaxRasterPixels: 16 * 1024 * 1024,
        MaxTotalRasterPixels: 64 * 1024 * 1024,
        LiveLimit: 12,
        MaxConcurrentRenders: 2
    };
};

const devicePixelRatio = () => {
    const Ratio = (typeof window != 'undefined' && window && window.devicePixelRatio) || (typeof globalThis.devicePixelRatio == 'number' ? globalThis.devicePixelRatio : 0);
    return Math.min(Ratio > 0 ? Ratio : 1, MaxDevicePixelRatio);
};

// The scale of the raster: the headroom over the page size, bounded so that a large-format page cannot exhaust the memory.
// The bound always wins: the rounded size of the raster must fit the limits. The floor is a wish, not a right: it lifts a scale that is
// too small to read, as far as the limits allow.
const rasterScale = (Width, Height, Scale = RasterScale, Floor = 0) => {
    if(!(Width > 0) || !(Height > 0)) return Scale;
    const Limits = getLimits();
    const Target = Floor > 0 ? Math.max(Scale, Math.min(Floor, RasterScale)) : Scale;
    let Fit = Math.min(Target, Limits.MaxRasterSide / Width, Limits.MaxRasterSide / Height, Math.sqrt(Limits.MaxRasterPixels / (Width * Height)));
    for(let Guard = 0; Guard < 32; Guard++) {
        const RasterWidth = Math.ceil(Width * Fit), RasterHeight = Math.ceil(Height * Fit);
        if(RasterWidth <= Limits.MaxRasterSide && RasterHeight <= Limits.MaxRasterSide && RasterWidth * RasterHeight <= Limits.MaxRasterPixels) break;
        Fit /= 2;
    }
    return Fit;
};

// The scale at which a page is rasterized for the stage it is shown on: the reader fits the page to the stage by a CSS transform,
// so the raster only has to cover the CSS pixels of that fit, times the device pixel ratio. It depends on nothing but the page and the stage,
// so a page visited again within the same layout is rasterized to the same bytes (the caches of the reader and the browser's own image cache
// keep working, and an evicted page comes back looking exactly as it did).
const stageScale = (Width, Height) => {
    const Stage = R && R.Stage;
    const StageWidth = Stage ? Number(Stage.Width) : 0, StageHeight = Stage ? Number(Stage.Height) : 0;
    if(!(StageWidth > 0) || !(StageHeight > 0) || !(Width > 0) || !(Height > 0)) return { Scale: RasterScale, Floor: 0 };
    const Fit = Math.min(StageWidth / Width, StageHeight / Height);
    if(!(Fit > 0) || !isFinite(Fit)) return { Scale: RasterScale, Floor: 0 };
    return { Scale: Math.min(RasterScale, Fit * devicePixelRatio()), Floor: MinReadableScale };
};

let PDFjsLib = null, PDFjsLoading = null;

const loadPDFjs = () => {
    if(PDFjsLib) return Promise.resolve(PDFjsLib);
    if(PDFjsLoading) return PDFjsLoading;
    return PDFjsLoading = import(/* webpackIgnore: true */ PDFjsURL()).then(Lib => {
        Lib.GlobalWorkerOptions.workerSrc = PDFjsWorkerURL();
        return PDFjsLib = Lib;
    }).catch(Err => { PDFjsLoading = null; throw Err; });
};

const Documents = new Map(); // Source.Path → { Pending, Task } (one parsed document per file: every page item of a PDF shares it)

// Every reset (another book, a reload of the items) is a new generation. A parse or a raster that completes after it belongs to a reader
// that no longer exists: it must neither fill the caches of the new generation nor keep a blob URL alive.
let ResetGeneration = 0;
const isStale = (Generation) => Generation !== ResetGeneration;

const Live = new Map(); // Item → object URL of its rasterized page (insertion order: oldest first, the least recently viewed is evicted first)
const LivePixels = new Map(); // Item → the pixels of its rasterized page (the memory the rasters take, which the item itself does not say)
const Waiting = new Map(); // Item → what makes the item let go of the raster it waits for
const PageContents = new Map(); // "Source.Path#PageNo" → the text content of that page | the Promise of it; least recently used first
const PageWritingModes = new Map(); // "Source.Path#PageNo" → the writing mode of that page
const DocumentWritingModes = new Map(); // Source.Path → the writing mode of the document

const DocumentSamplePages = 12; // the pages that are looked at when the writing mode of a document is looked for (a document of 400 pages must not be read through)
const SourceKey = (Source) => Source.Path + '\n' + (Source.URI || ''); // two files of the reader (a local one and a remote one) may share a name
const pageKeyOf = (Source, PageNo) => 'page:' + SourceKey(Source) + '#' + PageNo; // a page is never keyed like its document

// Text content is bounded by the PageContents LRU (MaxPageContents) instead of retaining every visited PDFPageProxy's text forever.
const textContentOf = Page => Page.getTextContent();
// A cache hands back a promise of the value, and it is the promise the cache itself keeps: a load that awaited the kept promise (which it
// cannot: it is what is being loaded) would otherwise end with that promise as its value, and its caller would receive the promise rather
// than what it holds. The kept promise is settled once, and what a settled read returns is the value itself.
const cached = (Cache, Key, Load) => {
    if(Cache.has(Key)) return Promise.resolve(Cache.get(Key));
    let Resolve, Reject;
    const Reading = new Promise((o, x) => { Resolve = o, Reject = x; });
    Reading.catch(() => {}); // a load that cannot complete is reported to whoever asks for it, not as an unhandled rejection
    Cache.set(Key, Reading);
    Promise.resolve().then(Load).then(Data => { if(Cache.get(Key) === Reading) Cache.set(Key, Data); Resolve(Data); }, Err => { if(Cache.get(Key) === Reading) Cache.delete(Key); Reject(Err); });
    return Reading;
};

// The pages whose text content is kept: the least recently read one makes room for a new one (a search reads page after page).
const rememberPageContent = (Key, Content) => {
    PageContents.delete(Key);
    PageContents.set(Key, Content);
    while(PageContents.size > MaxPageContents) PageContents.delete(PageContents.keys().next().value);
};
const getPageContentEntry = (Key) => {
    const Entry = PageContents.get(Key);
    if(Entry === undefined) return undefined;
    if(!(Entry && typeof Entry.then == 'function')) { PageContents.delete(Key); PageContents.set(Key, Entry); } // it was read: it is the last to be forgotten
    return Entry;
};

// A raster that is asked to stop: the item was turned down, rasterized again, or the whole book was reset.
const Cancelled = (Reason) => Object.assign(new Error(Reason || 'The raster was cancelled.'), { name: 'AbortError', Cancelled: true });
const isCancellation = (Err) => !!(Err && (Err.Cancelled || Err.name == 'AbortError' || Err.name == 'RenderingCancelledException'));
const destroyTask = (Task) => { try { const Destroying = Task && Task.destroy && Task.destroy(); if(Destroying && Destroying.catch) Destroying.catch(() => {}); } catch(Err) {} };

// The renders that may run at once: a raster is the heaviest work the reader does, so a device that has few cores or little memory
// runs one of them at a time, and a device that has more runs two. The rasters of one page share their result: a page that is on its way
// already, or that was drawn in the same layout, is not drawn again.
const Queue = [];
const Jobs = new Map(); // "SourceKey@Generation#PageNo" → the RasterJob that draws it (waiting or being drawn)
let Running = 0;
const jobKey = (Source, PageNo, Generation) => SourceKey(Source) + '@' + Generation + '#' + PageNo;

// One raster of one page, shared while in flight. It can be cancelled while it waits for its turn or while pdf.js draws it.
// A cancelled raster settles with null, and its waiting items end with its error.
const cancelledIn = (Err, Job) => isCancellation(Err) || !!(Job && Job.Cancelled);
class RasterJob {
    constructor(Key) {
        this.Key = Key;
        this.Cancelled = false;
        this.Error = null;
        this.Step = 'queued';
        this.RenderTask = null;
        this.TextTask = null;
        this.Result = null; // { Blob, ... } once the page is drawn
        this.Waiters = 0;
        this.Done = new Promise(Resolve => { this.Resolve = Resolve; });
    }
    cancel(Reason) {
        if(this.Cancelled) return this;
        this.Cancelled = true;
        this.Error = this.Error || Cancelled(Reason);
        if(Jobs.get(this.Key) === this) Jobs.delete(this.Key); // immediately allow a fresh retry of the same page
        switch(this.Step) {
            case 'queued': this.End(null); break; // it never started: it leaves the queue quietly
            case 'render': try { this.RenderTask?.cancel?.(); } catch(Err) { this.End(null); } break; // pdf.js rejects its promise
            case 'text':   try { this.TextTask?.cancel?.(); }   catch(Err) { this.End(null); } break;
            default:       this.End(null); // nothing is being drawn: the raster ends where it is
        }
        return this;
    }
    End(Value) { if(this.Settled) return; this.Settled = true, this.Step = Value ? 'ended' : 'cancelled', this.Resolve(Value); }
}

// Asks for the raster of a page: returns { Job, Promise } synchronously so callers can cancel/release immediately.
const acquireRaster = (Doc, PageNo, Source, Generation, Drawer) => {
    const Key = jobKey(Source, PageNo, Generation);
    let Job = Jobs.get(Key);
    if(!Job) {
        Job = new RasterJob(Key);
        Job.Drawer = () => Drawer(Job);
        Jobs.set(Key, Job);
        Queue.push(Job);
        pump();
    }
    Job.Waiters++;
    return { Job, Promise: Job.Done };
};

// The number of items that wait for a raster: when every one of them lets go of it, the raster is cancelled.
const letGoOf = (Job) => {
    if(!Job || Job.Waiters < 1) return;
    Job.Waiters--;
    if(Job.Waiters < 1 && Jobs.get(Job.Key) === Job) Job.cancel('The items that showed the page let go of it.');
};

const pump = () => {
    const MaxConcurrent = getLimits().MaxConcurrentRenders;
    while(Running < MaxConcurrent && Queue.length) {
        const Job = Queue.shift();
        if(Job.Cancelled || Job.Step == 'ended') { if(Jobs.get(Job.Key) === Job) Jobs.delete(Job.Key); Job.End(null); continue; } // it was cancelled while it waited
        Running++;
        let Settled = false;
        const settle = (Result, Err) => {
            if(Settled) return;
            Settled = true, Running--;
            if(Err) Job.Error = Err;
            if(Job.Result === null && Result && !Job.Cancelled) Job.Result = Result;
            if(Jobs.get(Job.Key) === Job) Jobs.delete(Job.Key);
            Job.End(Job.Cancelled ? null : Job.Result);
            pump();
        };
        Promise.resolve().then(Job.Drawer).then(Result => settle(Result), Err => settle(null, Err));
    }
};

// The blob URLs of a page that is dropped: they are revoked, so nothing may keep showing them.
const dropLive = (Item, Evicted) => {
    const BlobURL = Live.get(Item);
    if(!BlobURL) return;
    Live.delete(Item);
    LivePixels.delete(Item);
    try { URL.revokeObjectURL(BlobURL); } catch(Err) {}
    if(Item.PDFBlobURL == BlobURL) { delete Item.PDFBlobURL; Item.PDFRasterized = false; }
    try {
        const Doc = Item.contentDocument;
        if(!Doc) return;
        const Img = Doc.querySelector('img.bibi-pdf-page');
        if(Img) Img.removeAttribute('src');
        if(!Evicted) return; // a released item stays on the stage: its picture is gone, and nothing else of it is taken apart
        // The text layer of an evicted page goes with its picture, and so does the whole document frame: clear all JS references so the detached Document can be GC'd.
        Doc.querySelectorAll('.bibi-pdf-text-layer').forEach(Layer => { if(Layer.parentNode) Layer.parentNode.removeChild(Layer); else Layer.remove?.(); });
        if(Item.contentWindow) try { Item.contentWindow.stop(); } catch(Err) {}
        if(Item.parentNode) Item.parentNode.removeChild(Item); // the reader builds it again when the page is turned up
        Item.src = '';
        const FallbackNode = (Item.Pages && Item.Pages[0]) || null;
        Item.HTML = Item.Head = Item.Body = Item.Foot = FallbackNode;
        [Item, Item.Box].forEach(Ele => { if(Ele && Ele.classList) { Ele.classList.remove('loaded', 'loading'); Ele.classList.add('placeholder'); } });
        Item.Loaded = false;
        Item.IsPlaceholder = true;
        Item.Turned = 'Down';
        R.PDFEvicted = true;
    } catch(Err) {}
};

const livePixels = (Result) => Result.Pixels || (Result.RasterWidth > 0 && Result.RasterHeight > 0 ? Result.RasterWidth * Result.RasterHeight : 0);
const totalLivePixels = () => { let Total = 0; for(const Pixels of LivePixels.values()) Total += Pixels; return Total; };

// The pages the reader is looking at right now: they are never evicted (the set is read afresh at the moment of an eviction).
const protectedItems = (Protect) => {
    const Protected = new Set(Protect || []);
    const Observer = I && I.PageObserver;
    try { (Observer && Observer.Current && Observer.Current.Items || []).forEach(Item => { if(Item) Protected.add(Item); }); } catch(Err) {}
    try { (Observer && Observer.Current && Observer.Current.Pages || []).forEach(Page => { if(Page && Page.Item) Protected.add(Page.Item); }); } catch(Err) {}
    try { (Observer && Observer.IntersectingPages || []).forEach(Page => { if(Page && Page.Item) Protected.add(Page.Item); }); } catch(Err) {}
    return Protected;
};

const evictLive = (Protect) => {
    const Limits = getLimits();
    if(Live.size <= Limits.LiveLimit && totalLivePixels() <= Limits.MaxTotalRasterPixels) return;
    const Protected = protectedItems(Protect);
    for(const Item of [...Live.keys()]) {
        if(Live.size <= Limits.LiveLimit && totalLivePixels() <= Limits.MaxTotalRasterPixels) break;
        if(Protected.has(Item) && !(LivePixels.get(Item) > Limits.MaxTotalRasterPixels)) continue; // a page of the stage is not given up (a page that is too large on its own always is)
        if(Live.size <= 1) break; // the one page that is live is never given up
        dropLive(Item, true);
    }
};

// The part of the PDF that pdf.js asks for in one range request of a large local file: only that part of the file is ever read.
const createBlobRangeTransport = (Lib, Blob, onReadError) => class BlobRangeTransport extends Lib.PDFDataRangeTransport {
    constructor() { super(Blob.size, null, true, null); this.Blob = Blob; this.Aborted = false; this.Requests = new Set(); }
    requestDataRange(Begin, End) {
        if(this.Aborted) return;
        const Request = Promise.resolve(this.Blob.slice(Begin, End).arrayBuffer()).then(Buffer => {
            this.Requests.delete(Request);
            if(this.Aborted) return; // the document was destroyed: nobody is waiting for this chunk
            this.onDataRange(Begin, new Uint8Array(Buffer));
        }, Err => {
            this.Requests.delete(Request);
            if(this.Aborted) return;
            this.Aborted = true;
            // PDFDataRangeTransport has no onDataError: tear down the loading task so readers fail fast instead of hanging.
            if(typeof onReadError == 'function') onReadError(Err);
        });
        this.Requests.add(Request);
    }
    abort() { this.Aborted = true; }
};

export const PDF = {

    Scale: RasterScale,

    // The memory and render budget this device is held to (evaluated dynamically after O.TouchOS is known).
    get Limits() { return getLimits(); },

    // The writing modes a PDF can have: vertical (縦書き), horizontal (横書き), and unknown when the PDF does not tell.
    WritingMode,

    // The spine property that tells which page of a PDF a spine item shows.
    pageProperty: PageNo => `rendition:layout-pre-paginated bibi:pdf-page-${PageNo}`,

    // The page number a spine property stands for (0 when it is not a PDF page property).
    pageOf: Property => {
        const Matched = String(Property || '').match(/^(?:rendition:layout-pre-paginated )?bibi:pdf-page-([\d]+)$/);
        return Matched ? parseInt(Matched[1], 10) : 0;
    },

    // Parses the document behind a manifest source. The file is read once (through a blob URL that every page item shares);
    // every page item of the PDF reuses the parsed document.
    // A remote file is read by pdf.js itself, by ranges (the rest of a large file is not buffered before the first page is shown);
    // a large local file is read by ranges as well, through a transport that reads the parts of it pdf.js asks for and nothing else.
    getDocument: (Source) => {
        const Key = SourceKey(Source);
        const Existing = Documents.get(Key);
        if(Existing) return Existing.Pending;
        const Generation = ResetGeneration;
        const Record = { Pending: null, Task: null };
        Record.Pending = (async () => {
            try {
                const Lib = await loadPDFjs();
                if(isStale(Generation)) throw Cancelled('The reader moved on.');
                const Remote = !Source.Content && Source.URI && /^https?:\/\//i.test(Source.URI);
                // A local file is read through the reader's own loader, so that its credential and caching settings apply to it.
                const Content = Remote ? null : (await O.file(Source)).Content;
                if(isStale(Generation)) throw Cancelled('The reader moved on.');
                const Params = {
                    cMapUrl: PDFjsResourceURL('cmaps/'),           // predefined CMaps (CJK encodings)
                    standardFontDataUrl: PDFjsResourceURL('standard_fonts/'),
                    wasmUrl: PDFjsResourceURL('wasm/'),            // JPEG2000 / JBIG2 / ICC decoders
                    iccUrl: PDFjsResourceURL('iccs/')
                };
                if(Remote) {
                    Record.Task = Lib.getDocument({
                        ...Params,
                        url: Source.URI,
                        withCredentials: !!S['request-with-credentials'],
                        rangeChunkSize: RangeChunkSize,
                        disableAutoFetch: true,
                        disableStream: true // prevent worker from draining the full HTTP body alongside range reads
                    });
                } else if(Content instanceof Blob && Content.size > RangeFileSize && Lib.PDFDataRangeTransport) {
                    const Transport = new (createBlobRangeTransport(Lib, Content, () => {
                        destroyTask(Record.Task);
                        if(Documents.get(Key) === Record) Documents.delete(Key);
                    }))();
                    Record.Task = Lib.getDocument({
                        ...Params,
                        range: Transport,
                        rangeChunkSize: RangeChunkSize,
                        disableAutoFetch: true,
                        disableStream: true
                    });
                } else {
                    const Bytes = Content instanceof Blob ? await Content.arrayBuffer() : Content;
                    if(isStale(Generation)) throw Cancelled('The reader moved on.');
                    if(!Bytes || !Bytes.byteLength) throw new Error('The PDF file is empty.');
                    if(Content) Source.Content = ''; // the bytes are handed over to pdf.js
                    Record.Task = Lib.getDocument({ ...Params, data: new Uint8Array(Bytes) });
                }
                const Loaded = await (Record.Task.promise || Record.Task);
                if(isStale(Generation)) throw Cancelled('The reader moved on.');
                return Loaded;
            } catch(Err) {
                // A document that arrived past its time (or that failed) holds a worker that the reader no longer wants.
                destroyTask(Record.Task);
                if(Documents.get(Key) === Record) Documents.delete(Key);
                throw Err;
            }
        })();
        Documents.set(Key, Record);
        return Record.Pending;
    },

    // The page box in CSS pixels (PDF points) at scale 1: this is the item's viewport.
    getPageSize: async (Doc, PageNo) => {
        const Page = await Doc.getPage(PageNo);
        const Viewport = Page.getViewport({ scale: 1 });
        return { Width: Math.ceil(Viewport.width), Height: Math.ceil(Viewport.height) };
    },

    // Rasterizes one page: the page is drawn on a canvas, encoded (WebP, or PNG where WebP is not available) and the canvas is given back.
    // The text layer of the page comes with it: it is the real text of the page, selectable and searchable.
    // A page that fails at a scale above its own size is tried once more on a canvas of a quarter of the pixels before it is given up.
    renderPage: async (Doc, PageNo, Scale = 0, PageSize = null, Raster = null) => {
        const Page = await Doc.getPage(PageNo);
        const Words = PageSize || Page.getViewport({ scale: 1 });
        const Stage = stageScale(Words.width, Words.height);
        const Fit = rasterScale(Words.width, Words.height, Scale > 0 ? Scale : Stage.Scale, Scale > 0 ? 0 : Stage.Floor);
        const Canvas = document.createElement('canvas');
        const Context = Canvas.getContext('2d');
        if(!Context) throw new Error('The canvas context is unavailable.');
        const cancelled = () => { if(Raster && Raster.Cancelled) throw Raster.Error || Cancelled(); };
        const draw = async (ScaleValue) => {
            cancelled();
            const Viewport = Page.getViewport({ scale: ScaleValue });
            Canvas.width = Math.ceil(Viewport.width), Canvas.height = Math.ceil(Viewport.height);
            const Rendering = Page.render({ canvasContext: Context, viewport: Viewport, canvas: Canvas });
            if(Raster) { Raster.Step = 'render', Raster.RenderTask = Rendering; }
            await Rendering.promise;
            return Viewport;
        };
        try {
            let Viewport;
            try {
                Viewport = await draw(Fit);
            } catch(Err) {
                if(cancelledIn(Err, Raster)) throw Err;
                if(!(Fit > 1)) throw Err; // a page drawn at its own size and failed is a page that cannot be drawn
                Canvas.width = 0, Canvas.height = 0; // the canvas of the failed size may be what failed: it is given back before another is made
                Viewport = await draw(Fit * 0.5);
            }
            cancelled();
            if(Raster) Raster.Step = 'text';
            let TextLayer = null;
            try { TextLayer = await PDF.renderTextLayer(Page, Words, Raster); }
            catch(Err) { if(cancelledIn(Err, Raster)) throw Err; TextLayer = null; } // a page without a text layer is still readable
            cancelled();
            if(Raster) Raster.Step = 'encode';
            const Blob = await new Promise((Resolve, Reject) => {
                try { Canvas.toBlob(Encoded => Encoded ? Resolve(Encoded) : Reject(new Error('The PDF page could not be rasterized.')), 'image/webp', 0.92); }
                catch(Err) { Reject(Err); }
            }).catch(() => new Promise((Resolve, Reject) => { // WebP is not available everywhere: PNG is the fallback
                try { Canvas.toBlob(Encoded => Encoded ? Resolve(Encoded) : Reject(new Error('The PDF page could not be rasterized.')), 'image/png'); }
                catch(Err) { Reject(Err); }
            }));
            if(!Blob) throw new Error('The PDF page could not be rasterized.');
            return { Blob, Width: Words.width, Height: Words.height, RasterWidth: Canvas.width, RasterHeight: Canvas.height, Pixels: Canvas.width * Canvas.height, TextLayer };
        } finally {
            // Whatever happened, the canvas gives its memory back at once, and pdf.js gives back what it set up to draw the page.
            Canvas.width = 0, Canvas.height = 0;
            if(Raster) Raster.RenderTask = Raster.TextTask = null;
            try { Page.cleanup(); } catch(Err) {}
        }
    },

    // The text layer of a page: the text of the page as positioned elements (the caller puts them over the picture).
    // The rotation of the page comes with it: the text of a turned page is put over the picture as it is shown.
    renderTextLayer: async (Page, PageSize, Raster = null) => {
        if(!PDFjsLib || !PDFjsLib.TextLayer) return null;
        const Container = document.createElement('div');
        Container.style.setProperty('--total-scale-factor', String(PageSize.scale || 1));
        const TextTask = new PDFjsLib.TextLayer({ textContentSource: await textContentOf(Page), container: Container, viewport: PageSize });
        if(Raster) { Raster.Step = 'text', Raster.TextTask = TextTask; }
        await TextTask.render();
        Container.style.width = PageSize.width + 'px';
        Container.style.height = PageSize.height + 'px';
        // The text layer is put into the item document, which is served as XHTML: a void element has to be closed there.
        // pdf.js writes a line break as a "br" element (with a "role" attribute), which would break the whole document.
        const HTML = Container.innerHTML.replace(/<br(\s[^>]*?)?\s*\/?>/gi, '<br$1/>');
        const Rotation = ((PageSize.rotation || 0) % 360 + 360) % 360;
        // pdf.js positions text as percentages of unrotated page dimensions and rotates the container via CSS.
        const RawWidth = (PageSize.rawDims && PageSize.rawDims.pageWidth) || (Rotation % 180 ? PageSize.height : PageSize.width);
        const RawHeight = (PageSize.rawDims && PageSize.rawDims.pageHeight) || (Rotation % 180 ? PageSize.width : PageSize.height);
        return { HTML, MinFontSize: Container.style.getPropertyValue('--min-font-size'), Rotation, Width: RawWidth, Height: RawHeight };
    },

    // The text content of a page: the items of the text, the styles of the fonts and the rotation of the page.
    // Parsing the content of a page is the expensive part of a PDF, so it is kept (a bounded number of pages) and shared by everything that needs it.
    getPageContent: (Source, PageNo) => {
        const Key = pageKeyOf(Source, PageNo);
        const Entry = getPageContentEntry(Key);
        if(Entry !== undefined) return Promise.resolve(Entry); // a page that was read is always handed back as a promise of it
        const Generation = ResetGeneration;
        let Resolve, Reject;
        const Reading = new Promise((o, x) => { Resolve = o, Reject = x; });
        Reading.catch(() => {}); // a page that cannot be read is reported to whoever asks for it, not as an unhandled rejection
        PageContents.set(Key, Reading);
        (async () => {
            try {
                const Doc = await PDF.getDocument(Source);
                const Page = await Doc.getPage(PageNo);
                const Content = await textContentOf(Page);
                if(isStale(Generation)) throw Cancelled('The reader moved on.');
                const Items = Content.items || [];
                const Data = { Items, Styles: Content.styles || {}, Rotation: Page.rotate || 0, Text: Items.map(Item => Item.str || '').join('') };
                if(PageContents.get(Key) === Reading) rememberPageContent(Key, Data); // the page that was read is what is kept
                Resolve(Data);
            } catch(Err) {
                if(PageContents.get(Key) === Reading) PageContents.delete(Key); // a page that could not be read is asked for again
                Reject(Err);
            }
        })();
        return Reading;
    },

    // The plain text of a page: it can be read without rasterizing the page.
    getPageText: async (Source, PageNo) => {
        try { return (await PDF.getPageContent(Source, PageNo)).Text; }
        catch(Err) { return ''; } // An unreadable page must not stop the search of the remaining pages.
    },

    // The writing mode of a page: vertical (縦書き) or horizontal (横書き).
    // The page tells nothing when it has too little text or when the two directions are too close to each other.
    getPageWritingMode: (Source, PageNo, Options = {}) => {
        const Analyze = async () => {
            const Content = await PDF.getPageContent(Source, PageNo);
            return analyzePageWritingMode(Content.Items, Content.Styles, { rotation: Content.Rotation, ...Options });
        };
        return Object.keys(Options).length ? Analyze() : cached(PageWritingModes, pageKeyOf(Source, PageNo), Analyze);
    },

    // The pages that are looked at when the writing mode of a document is looked for: a bounded number of them, spread over the document.
    samplePages: (Count, Limit = DocumentSamplePages) => {
        const Sample = Math.max(0, Math.min(Count, Limit));
        const Pages = [];
        for(let I = 0; I < Sample; I++) {
            const PageNo = Sample < 2 ? 1 : 1 + Math.round(I * (Count - 1) / (Sample - 1));
            if(!Pages.includes(PageNo)) Pages.push(PageNo);
        }
        return Pages;
    },

    // The writing mode of the document: a bounded number of pages spread over the document is looked at.
    // The pages are weighted by the number of characters they hold, and a page that could not be decided is left out.
    getDocumentWritingMode: (Source, Options = {}) => {
        const Analyze = async () => {
            const Generation = ResetGeneration;
            const Doc = await PDF.getDocument(Source);
            const Results = [];
            for(const PageNo of PDF.samplePages(Doc.numPages, Options.samplePages || DocumentSamplePages)) {
                if(isStale(Generation)) throw Cancelled('The reader moved on.');
                Results.push(await PDF.getPageWritingMode(Source, PageNo, Options));
                // Give rendering and input a turn between sampled pages.
                await new Promise(Resolve => setTimeout(Resolve, 0));
            }
            return analyzeDocumentWritingMode(Results, Options);
        };
        return Object.keys(Options).length ? Analyze() : cached(DocumentWritingModes, SourceKey(Source), Analyze);
    },

    // Rasterizes one page for an item and keeps the number of live rasterized pages (and their memory) bounded.
    renderInto: async (Item, Doc, PageNo, Protect = new Set()) => {
        const Generation = ResetGeneration;
        const Source = Item.Source || {};
        const Previous = Waiting.get(Item);
        if(Previous) Previous();
        const { Job, Promise: RasterPromise } = acquireRaster(Doc, PageNo, Source, Generation, (ActiveJob) => PDF.renderPage(Doc, PageNo, 0, null, ActiveJob));
        // The item lets go of the raster it waits for when the reader does not want it any more (another page, or none at all).
        let Waited = true;
        const LetGo = () => { if(Waited) Waited = false, letGoOf(Job); };
        Waiting.set(Item, LetGo);
        let Result;
        try { Result = await RasterPromise; }
        finally { LetGo(); if(Waiting.get(Item) === LetGo) Waiting.delete(Item); }
        // A raster that completed after the reader moved on (or after the item let go of it) must not show up on the item.
        if(isStale(Generation)) throw Cancelled('The reader moved on.');
        if(!Result) throw Job.Error || Cancelled('The raster was cancelled.');
        const URLString = Result.URL || (Result.Blob ? URL.createObjectURL(Result.Blob) : '');
        if(!URLString) throw Cancelled();
        if(isStale(Generation)) { try { URL.revokeObjectURL(URLString); } catch(Err) {} throw Cancelled('The reader moved on.'); }
        // The page the item showed before this one is the only thing that refers to its blob: it goes as soon as the new one is in place.
        if(Item.PDFBlobURL && Item.PDFBlobURL !== URLString) { try { URL.revokeObjectURL(Item.PDFBlobURL); } catch(Err) {} }
        Item.PDFBlobURL = URLString;
        Item.PDFRasterized = true;
        Live.delete(Item), LivePixels.delete(Item);
        Live.set(Item, URLString), LivePixels.set(Item, livePixels(Result));
        evictLive(new Set([...Protect, Item]));
        return { ...Result, URL: URLString };
    },

    // The item was looked at: its page becomes the last to be evicted.
    touch: (Item) => {
        if(!Live.has(Item)) return false;
        const BlobURL = Live.get(Item), Pixels = LivePixels.get(Item);
        Live.delete(Item), LivePixels.delete(Item);
        Live.set(Item, BlobURL), LivePixels.set(Item, Pixels);
        return true;
    },

    // Frees the rasterized page of an item (the item is turned down or discarded), and stops the raster it was waiting for.
    release: (Item) => {
        const LetGo = Waiting.get(Item);
        if(LetGo) Waiting.delete(Item), LetGo();
        dropLive(Item);
    },

    // Forgets every parsed document and every rasterized page: another book is opened, so nothing of the previous one may be reused.
    // (A local PDF is identified by its file name only: two local files of the same name are different documents.)
    // Every raster in flight is cancelled, every document task (a worker) is destroyed, and every blob URL is revoked.
    reset: () => {
        ResetGeneration++;
        const BlobURLs = new Set([...Live.values()]);
        for(const Job of new Set([...Jobs.values(), ...Queue])) {
            Job.cancel('The reader moved on.');
        }
        Queue.splice(0), Jobs.clear(), Waiting.clear();
        for(const Item of [...Live.keys()]) dropLive(Item, false);
        Live.clear();
        LivePixels.clear();
        BlobURLs.forEach(URLString => { try { URL.revokeObjectURL(URLString); } catch(Err) {} });
        for(const Record of Documents.values()) destroyTask(Record.Task);
        Documents.clear();
        PageContents.clear();
        PageWritingModes.clear();
        DocumentWritingModes.clear();
        // PageContents (bounded LRU) already cleared above.
    },

    // The items whose page is currently rasterized.
    Live

};
