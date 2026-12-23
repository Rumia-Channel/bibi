// Bibi device classification for phone typography and touch layout. Pure helpers; no DOM at import time.
// Mirrors Dantalian's device.js: OS/user-agent hints are evidence, not the sole authority.
// A compact touch screen is a phone even when a browser's desktop-site mode or an installed PWA
// reports a desktop user agent and a wide virtual viewport.
// Android browsers do not always expose compact CSS-pixel hardware here: during desktop-site rendering
// documentElement.clientWidth can describe only the zoomed-out visual width while window.innerWidth is
// the real 980px layout width, and Edge/PWA can expose device pixels (or the virtual width) through
// screen.width. Layout width therefore uses the largest viewport reading, and non-compact screen
// metrics are converted back to CSS pixels with DPR before phone hardware is judged. DPR never makes a
// phone larger; it only repairs the units of those screen metrics.

export const BIBI_PHONE_MAX_SHORT_SIDE = 600; // CSS px; Dantalian's small-touch threshold
export const BIBI_PHONE_SCALE_MAX = 3;       // does not magnify beyond 3x virtual width
export const BIBI_PHONE_SCALE_MIN_RATIO = 1.1;

const isFiniteNumber = (Value) => typeof Value === 'number' && Number.isFinite(Value);
const positiveNumber = (Value) => isFiniteNumber(Value) && Value > 0 ? Value : null;
const nonNegativeNumber = (Value) => isFiniteNumber(Value) && Value >= 0 ? Value : null;
const lower = (Value) => typeof Value === 'string' ? Value.trim().toLowerCase() : '';
const booleanOrNull = (Value) => typeof Value === 'boolean' ? Value : null;

export const collectBibiDeviceEnvironment = (Win = typeof window !== 'undefined' ? window : null, Doc = Win?.document) => {
    const Nav = Win?.navigator || {};
    const Scr = Win?.screen || {};
    const Root = Doc?.documentElement || {};
    const Visual = Win?.visualViewport || {};
    const UAD = Nav.userAgentData || {};
    const Media = (Query) => { try { return typeof Win?.matchMedia === 'function' ? !!Win.matchMedia(Query).matches : null; } catch(Err) { return null; } };
    return {
        userAgent: typeof Nav.userAgent === 'string' ? Nav.userAgent : '',
        userAgentDataMobile: booleanOrNull(UAD.mobile),
        userAgentDataPlatform: typeof UAD.platform === 'string' ? UAD.platform : '',
        platform: typeof Nav.platform === 'string' ? Nav.platform : '',
        vendor: typeof Nav.vendor === 'string' ? Nav.vendor : '',
        maxTouchPoints: nonNegativeNumber(Nav.maxTouchPoints),
        screenWidth: positiveNumber(Scr.width),
        screenHeight: positiveNumber(Scr.height),
        viewportWidth: positiveNumber(Win?.innerWidth),
        viewportHeight: positiveNumber(Win?.innerHeight),
        documentWidth: positiveNumber(Root.clientWidth),
        documentHeight: positiveNumber(Root.clientHeight),
        bodyWidth: positiveNumber(Doc?.body?.clientWidth),
        bodyHeight: positiveNumber(Doc?.body?.clientHeight),
        visualViewportWidth: positiveNumber(Visual.width),
        visualViewportHeight: positiveNumber(Visual.height),
        visualViewportScale: positiveNumber(Visual.scale),
        devicePixelRatio: positiveNumber(Win?.devicePixelRatio),
        iosStandalone: booleanOrNull(Nav.standalone),
        pointerCoarse: Media('(pointer: coarse)'),
        pointerFine: Media('(pointer: fine)'),
        anyPointerCoarse: Media('(any-pointer: coarse)'),
        anyPointerFine: Media('(any-pointer: fine)'),
        displayStandalone: Media('(display-mode: standalone)'),
        displayFullscreen: Media('(display-mode: fullscreen)'),
        displayMinimalUi: Media('(display-mode: minimal-ui)'),
        displayBrowser: Media('(display-mode: browser)'),
    };
};

export const detectBibiReportedOs = (Env, Shape = screenShape(Env), TouchCapable = false) => {
    const UA = lower(Env?.userAgent), UADPlatform = lower(Env?.userAgentDataPlatform), Platform = lower(Env?.platform), Vendor = lower(Env?.vendor);
    const Text = `${ UADPlatform } ${ UA } ${ Platform }`;
    const TouchPoints = nonNegativeNumber(Env?.maxTouchPoints) || 0;
    if(Text.includes('android')) return 'android';
    if(/\b(iphone|ipod)\b/.test(Text)) return 'ios';
    if(/\bipad\b/.test(Text)) return 'ipados';
    const MacLike = /\b(macintosh|mac os x|macos|macintel)\b/.test(Text) || UADPlatform === 'macos';
    if(MacLike) {
        // iPadOS in desktop-class mode reports Macintosh; a touch-capable compact Apple screen is an iPhone in desktop mode.
        if(TouchCapable && (TouchPoints > 1 || Env?.pointerCoarse === true || (Vendor.includes('apple') && (TouchPoints > 0 || Env?.anyPointerCoarse === true)))) {
            return Shape.shortest && Shape.shortest <= 480 ? 'ios' : 'ipados';
        }
        return 'macos';
    }
    if(/\b(cros|chrome os|chromeos)\b/.test(Text)) return 'chromeos';
    if(UA.includes('windows') || Platform.includes('win32') || Platform.includes('win64')) return 'windows';
    if(UA.includes('linux') || UA.includes('x11') || Platform.includes('linux') || Platform.includes('x11')) return 'linux';
    return 'unknown';
};

export function screenShape(Env = {}) {
    const Width = positiveNumber(Env.screenWidth), Height = positiveNumber(Env.screenHeight);
    if(!Width || !Height) return { shortest: null, longest: null, ratio: null, form: 'unknown' };
    const Shortest = Math.min(Width, Height), Longest = Math.max(Width, Height);
    return { shortest: Shortest, longest: Longest, ratio: Longest / Shortest, form: Shortest <= 480 ? 'compact' : Shortest <= 840 ? 'medium' : 'large' };
};

export const bibiDisplayModeOf = (Env = {}) => {
    if(Env.iosStandalone === true || Env.displayStandalone === true) return 'standalone';
    if(Env.displayFullscreen === true) return 'fullscreen';
    if(Env.displayMinimalUi === true) return 'minimal-ui';
    if(Env.displayBrowser === true) return 'browser';
    return 'unknown';
};

const largestPositive = (...Values) => {
    const Valid = Values.filter(Value => typeof Value === 'number' && Number.isFinite(Value) && Value > 0);
    return Valid.length ? Math.max(...Valid) : null;
};

export const classifyBibiDevice = (Env = {}) => {
    const RawShape = screenShape(Env);
    const RawScreenWidth = positiveNumber(Env.screenWidth), RawScreenHeight = positiveNumber(Env.screenHeight);
    const DPR = positiveNumber(Env.devicePixelRatio);
    const TouchPoints = nonNegativeNumber(Env.maxTouchPoints) || 0;
    const PointerCoarse = Env.pointerCoarse === true;
    const PointerFine = Env.pointerFine === true;
    const AnyPointerCoarse = Env.anyPointerCoarse === true;
    const TouchCapable = TouchPoints > 0 || PointerCoarse || AnyPointerCoarse;
    const DisplayMode = bibiDisplayModeOf(Env);
    const Installed = DisplayMode === 'standalone' || DisplayMode === 'fullscreen' || DisplayMode === 'minimal-ui' || Env.iosStandalone === true;
    const UA = lower(Env.userAgent);
    const MobileHint = Env.userAgentDataMobile === true || /(^|[^a-z])mobile\b/.test(UA);
    // Unlike documentElement.clientWidth, window.innerWidth and the laid-out body keep the true layout viewport
    // width while the browser zooms a 980px desktop-site page out to fit the phone. Never let a smaller root reading hide it.
    const LayoutWidth = largestPositive(Env.documentWidth, Env.bodyWidth, Env.viewportWidth, Env.visualViewportWidth) || RawShape.shortest;
    const LayoutHeight = largestPositive(Env.documentHeight, Env.bodyHeight, Env.viewportHeight, Env.visualViewportHeight) || RawShape.longest;
    const LayoutShort = LayoutWidth && LayoutHeight ? Math.min(LayoutWidth, LayoutHeight) : null;
    const PreliminaryOs = detectBibiReportedOs(Env, RawShape, TouchCapable);
    const MobileLike = ['android', 'ios', 'ipados'].includes(PreliminaryOs) || MobileHint || (PointerCoarse && !PointerFine && DPR >= 2.5);
    let ScreenWidth = RawScreenWidth, ScreenHeight = RawScreenHeight, ScreenNormalization = 'css';
    const EstimatedShortSide = RawShape.shortest && DPR ? RawShape.shortest / DPR : null;
    if(RawShape.shortest && RawShape.shortest >= BIBI_PHONE_MAX_SHORT_SIDE && TouchCapable && DPR >= 1.5 && MobileLike && EstimatedShortSide >= 220 && EstimatedShortSide < BIBI_PHONE_MAX_SHORT_SIDE) {
        // Raw screen.* is larger than the laid-out viewport: it is either device pixels (e.g. 1440x3120 at
        // DPR 3.5 in desktop-site mode) or an inflated virtual reading on an already phone-sized viewport.
        const RawIsInflated = !!LayoutShort && RawShape.shortest > LayoutShort * BIBI_PHONE_SCALE_MIN_RATIO;
        const LayoutIsAlreadyPhoneSized = !!LayoutShort && LayoutShort < BIBI_PHONE_MAX_SHORT_SIDE;
        // Very large raw values paired with a high DPR are device pixels even when a buggy browser uses the
        // same number for the layout viewport (e.g. both report 1440 on a 411 CSS px phone).
        const RawLooksLikeLargeDevicePixels = RawShape.shortest >= 1000 && DPR >= 2.5;
        // An installed PWA can instead report its virtual desktop-like width (around 945-980) as screen.*.
        const LooksLikeInstalledVirtualScreen = Installed && PointerCoarse && !PointerFine && DPR >= 2.5 && RawShape.shortest >= 900 && !!LayoutShort && RawShape.shortest <= LayoutShort * BIBI_PHONE_SCALE_MIN_RATIO;
        if(RawIsInflated && LayoutIsAlreadyPhoneSized) {
            // The layout viewport is already the physical phone width; keep that width instead of shrinking it twice.
            const Factor = LayoutShort / RawShape.shortest;
            ScreenWidth = RawScreenWidth * Factor; ScreenHeight = RawScreenHeight * Factor; ScreenNormalization = 'layout-viewport';
        } else if(RawIsInflated || RawLooksLikeLargeDevicePixels) {
            ScreenWidth = RawScreenWidth / DPR; ScreenHeight = RawScreenHeight / DPR; ScreenNormalization = 'device-pixels';
        } else if(LooksLikeInstalledVirtualScreen) {
            ScreenWidth = RawScreenWidth / DPR; ScreenHeight = RawScreenHeight / DPR; ScreenNormalization = 'installed-virtual-screen';
        }
    }
    const Shape = screenShape({ screenWidth: ScreenWidth, screenHeight: ScreenHeight });
    const ReportedOs = detectBibiReportedOs(Env, Shape, TouchCapable);
    const WidthKnown = !!Shape.shortest;
    const CompactScreen = WidthKnown && Shape.shortest < BIBI_PHONE_MAX_SHORT_SIDE; // < 600 CSS px, as in Dantalian
    const CompactTouch = TouchCapable && CompactScreen;
    const SmallTabletTouch = TouchCapable && PointerCoarse && WidthKnown && Shape.shortest <= 840;
    let Device = 'unknown', Reason = 'insufficient evidence';
    if(ReportedOs === 'ios') { Device = 'smartphone'; Reason = 'iOS'; }
    else if(ReportedOs === 'ipados') { Device = 'tablet'; Reason = 'iPadOS'; }
    else if(ReportedOs === 'android') {
        if(MobileHint) { Device = 'smartphone'; Reason = 'Android mobile'; }
        else if(CompactTouch) { Device = 'smartphone'; Reason = 'Android compact touch screen'; }
        else if(WidthKnown && Shape.shortest >= 600) { Device = 'tablet'; Reason = 'Android tablet screen'; }
    }
    // Phone hardware wins over desktop-site UA and virtual viewport. Installed PWAs on a phone stay phones too.
    else if(CompactTouch) { Device = 'smartphone'; Reason = Installed ? 'compact touch screen in installed display mode' : 'compact touch screen with non-mobile UA'; }
    else if(Installed && !WidthKnown && TouchCapable && (PointerCoarse || MobileHint)) { Device = 'smartphone'; Reason = 'installed display with phone-class touch input'; }
    else if(SmallTabletTouch) { Device = 'tablet'; Reason = 'coarse touch screen'; }
    else if(['windows', 'macos', 'chromeos'].includes(ReportedOs) && !MobileHint) { Device = 'desktop'; Reason = `${ ReportedOs } desktop`; }
    else if(ReportedOs === 'linux' && (PointerFine || !TouchCapable)) { Device = 'desktop'; Reason = 'Linux desktop input'; }
    else if(MobileHint && TouchCapable) { Device = 'smartphone'; Reason = 'mobile hints with touch'; }
    else if(ReportedOs === 'linux' && WidthKnown && Shape.shortest > 840) { Device = 'desktop'; Reason = 'large Linux display'; }

    // Dantalian's phone font compensation: only a wide virtual viewport on real phone hardware is enlarged.
    // The physical layout width follows current orientation; pinch zoom, screen normalization and keyboard height never change it.
    const LayoutLandscape = LayoutWidth && LayoutHeight ? LayoutWidth > LayoutHeight : false;
    const PhysicalLayoutWidth = Shape.shortest ? (LayoutLandscape ? Shape.longest : Shape.shortest) : null;
    const NeedsScale = Device === 'smartphone' && CompactScreen && PhysicalLayoutWidth && LayoutWidth > PhysicalLayoutWidth * BIBI_PHONE_SCALE_MIN_RATIO;
    const UiScale = NeedsScale ? Math.min(BIBI_PHONE_SCALE_MAX, LayoutWidth / PhysicalLayoutWidth) : 1;
    return {
        device: Device,
        reportedOs: ReportedOs,
        displayMode: DisplayMode,
        installed: Installed,
        touchCapable: TouchCapable,
        pointerCoarse: PointerCoarse,
        pointerFine: PointerFine,
        anyPointerCoarse: AnyPointerCoarse,
        maxTouchPoints: TouchPoints,
        layoutWidth: LayoutWidth,
        physicalLayoutWidth: PhysicalLayoutWidth,
        screenShortest: Shape.shortest,
        screenLongest: Shape.longest,
        rawScreenShortest: RawShape.shortest,
        screenWidth: ScreenWidth,
        screenHeight: ScreenHeight,
        screenNormalization: ScreenNormalization,
        uiScale: UiScale,
        reason: Reason,
    };
};
