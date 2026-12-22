import { describe, expect, test } from "bun:test";
import { BIBI_PHONE_MAX_SHORT_SIDE, BIBI_PHONE_SCALE_MAX, classifyBibiDevice, collectBibiDeviceEnvironment, detectBibiReportedOs, screenShape } from "../__src/bibi/resources/scripts/bibi.heart.device.mjs";

const ANDROID_PHONE_UA = "Mozilla/5.0 (Linux; Android 16; SM-S942B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const ANDROID_TABLET_UA = "Mozilla/5.0 (Linux; Android 15; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15";
const DESKTOP_WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const DESKTOP_LINUX_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

const touchScreen = (over = {}) => ({ screenWidth: 412, screenHeight: 915, viewportWidth: 412, viewportHeight: 915, documentWidth: 412, documentHeight: 915, pointerCoarse: true, pointerFine: false, anyPointerCoarse: true, anyPointerFine: false, maxTouchPoints: 5, ...over });
const androidPhone = (over = {}) => touchScreen({ userAgent: ANDROID_PHONE_UA, userAgentDataMobile: true, userAgentDataPlatform: "Android", platform: "Linux armv8l", ...over });
const desktop = (over = {}) => ({ screenWidth: 1920, screenHeight: 1080, viewportWidth: 1280, viewportHeight: 800, documentWidth: 1280, documentHeight: 800, pointerCoarse: false, pointerFine: true, anyPointerCoarse: false, anyPointerFine: true, maxTouchPoints: 0, userAgent: DESKTOP_WINDOWS_UA, userAgentDataMobile: false, userAgentDataPlatform: "Windows", platform: "Win32", ...over });

describe("Bibi device classification", () => {
    test("a high-DPI Android phone is a phone and is not scaled by devicePixelRatio", () => {
        for(const dpr of [1, 1.5, 2, 3, 4]) {
            const state = classifyBibiDevice(androidPhone({ devicePixelRatio: dpr }));
            expect(state.device).toBe("smartphone");
            expect(state.reportedOs).toBe("android");
            expect(state.uiScale).toBe(1);
        }
        expect(classifyBibiDevice(androidPhone({ screenWidth: 360, screenHeight: 780, viewportWidth: 360, viewportHeight: 780, documentWidth: 360, documentHeight: 780, devicePixelRatio: 4.25 })).uiScale).toBe(1);
    });

    test("a phone in desktop-site mode stays a phone and compensates the virtual width", () => {
        const virtual = androidPhone({ userAgent: DESKTOP_LINUX_UA, userAgentDataMobile: false, userAgentDataPlatform: "Linux", platform: "Linux x86_64", screenWidth: 412, screenHeight: 915, viewportWidth: 980, viewportHeight: 1900, documentWidth: 980, documentHeight: 1900, devicePixelRatio: 3 });
        const state = classifyBibiDevice(virtual);
        expect(state.device).toBe("smartphone");
        expect(state.reportedOs).toBe("linux");
        expect(state.uiScale).toBeCloseTo(980 / 412, 10);
        expect(state.physicalLayoutWidth).toBe(412);
        expect(state.reason).toContain("compact touch screen");
    });

    test("a desktop UA, including UA-CH platform Windows, cannot hide compact touch phone hardware", () => {
        const state = classifyBibiDevice(desktop({ userAgent: DESKTOP_WINDOWS_UA, userAgentDataPlatform: "Windows", platform: "Win32", screenWidth: 412, screenHeight: 915, viewportWidth: 980, viewportHeight: 1900, documentWidth: 980, documentHeight: 1900, pointerCoarse: true, pointerFine: false, anyPointerCoarse: true, anyPointerFine: false, maxTouchPoints: 5 }));
        expect(state.device).toBe("smartphone");
        expect(state.reportedOs).toBe("windows");
        expect(state.uiScale).toBeCloseTo(980 / 412, 10);
    });

    test("installed PWA display modes keep a compact phone on the phone design", () => {
        for(const mode of [{ displayStandalone: true }, { displayFullscreen: true }, { displayMinimalUi: true }, { iosStandalone: true }]) {
            const wide = classifyBibiDevice({ ...desktop({ screenWidth: 412, screenHeight: 915, viewportWidth: 980, viewportHeight: 1900, documentWidth: 980, documentHeight: 1900, pointerCoarse: true, pointerFine: false, anyPointerCoarse: true, anyPointerFine: false, maxTouchPoints: 5, userAgent: DESKTOP_LINUX_UA, userAgentDataMobile: false, userAgentDataPlatform: "Linux", platform: "Linux x86_64" }), ...mode });
            expect(wide.device).toBe("smartphone");
            expect(wide.installed).toBe(true);
            expect(wide.uiScale).toBeCloseTo(980 / 412, 10);
            const normal = classifyBibiDevice({ ...androidPhone(), ...mode });
            expect(normal.device).toBe("smartphone");
            expect(normal.displayMode).toBe(mode.iosStandalone ? "standalone" : mode.displayFullscreen ? "fullscreen" : mode.displayMinimalUi ? "minimal-ui" : "standalone");
            expect(normal.uiScale).toBe(1);
        }
        const unknownScreen = classifyBibiDevice({ userAgent: DESKTOP_LINUX_UA, pointerCoarse: true, maxTouchPoints: 5, displayStandalone: true });
        expect(unknownScreen.device).toBe("smartphone");
        expect(unknownScreen.reason).toContain("installed display");
    });

    test("PWA standalone does not turn a desktop or a tablet into a phone", () => {
        const desktopPwa = classifyBibiDevice(desktop({ displayStandalone: true, viewportWidth: 1200, documentWidth: 1200 }));
        expect(desktopPwa.device).toBe("desktop");
        expect(desktopPwa.installed).toBe(true);
        expect(desktopPwa.uiScale).toBe(1);
        const tabletPwa = classifyBibiDevice(touchScreen({ screenWidth: 800, screenHeight: 1280, viewportWidth: 800, viewportHeight: 1280, documentWidth: 800, documentHeight: 1280, userAgent: ANDROID_TABLET_UA, userAgentDataMobile: false, userAgentDataPlatform: "Android", displayStandalone: true }));
        expect(tabletPwa.device).toBe("tablet");
        expect(tabletPwa.uiScale).toBe(1);
    });

    test("iPhone desktop-site mode is classified from compact Apple touch hardware", () => {
        const state = classifyBibiDevice(touchScreen({ screenWidth: 393, screenHeight: 852, viewportWidth: 980, viewportHeight: 1900, documentWidth: 980, documentHeight: 1900, userAgent: IPAD_DESKTOP_UA, platform: "MacIntel", vendor: "Apple Computer, Inc.", maxTouchPoints: 5 }));
        expect(state.device).toBe("smartphone");
        expect(state.reportedOs).toBe("ios");
        expect(state.uiScale).toBeCloseTo(980 / 393, 10);
    });

    test("iPadOS desktop-class UA remains a tablet", () => {
        const state = classifyBibiDevice(touchScreen({ screenWidth: 820, screenHeight: 1180, viewportWidth: 820, viewportHeight: 1180, documentWidth: 820, documentHeight: 1180, userAgent: IPAD_DESKTOP_UA, platform: "MacIntel", vendor: "Apple Computer, Inc.", maxTouchPoints: 5 }));
        expect(state.device).toBe("tablet");
        expect(state.reportedOs).toBe("ipados");
        expect(state.installed).toBe(false);
        expect(state.uiScale).toBe(1);
    });

    test("touch laptops, narrow desktop windows and mouse-connected desktops do not become phones", () => {
        const touchLaptop = classifyBibiDevice(desktop({ screenWidth: 1920, screenHeight: 1080, maxTouchPoints: 10, anyPointerCoarse: true }));
        expect(touchLaptop.device).toBe("desktop");
        expect(touchLaptop.touchCapable).toBe(true);
        const narrowWindow = classifyBibiDevice(desktop({ viewportWidth: 420, viewportHeight: 900, documentWidth: 420, documentHeight: 900 }));
        expect(narrowWindow.device).toBe("desktop");
        expect(narrowWindow.uiScale).toBe(1);
        const smallDisplay = classifyBibiDevice(desktop({ screenWidth: 1366, screenHeight: 768, viewportWidth: 766, viewportHeight: 700, documentWidth: 766, documentHeight: 700 }));
        expect(smallDisplay.device).toBe("desktop");
        expect(smallDisplay.uiScale).toBe(1);
    });

    test("Android tablets stay tablets even without the Mobile token", () => {
        const state = classifyBibiDevice(touchScreen({ screenWidth: 800, screenHeight: 1280, viewportWidth: 800, viewportHeight: 1280, documentWidth: 800, documentHeight: 1280, userAgent: ANDROID_TABLET_UA, userAgentDataMobile: false, userAgentDataPlatform: "Android" }));
        expect(state.device).toBe("tablet");
        expect(state.uiScale).toBe(1);
    });

    test("pinch zoom, keyboard height and DPR never alter the phone width compensation", () => {
        const base = androidPhone({ userAgent: DESKTOP_LINUX_UA, userAgentDataMobile: false, userAgentDataPlatform: "Linux", platform: "Linux x86_64", viewportWidth: 980, viewportHeight: 1900, documentWidth: 980, documentHeight: 1900 });
        for(const visualViewportScale of [0.42, 1, 2]) for(const dpr of [1, 2, 3, 4]) {
            expect(classifyBibiDevice({ ...base, visualViewportScale, devicePixelRatio: dpr, viewportHeight: 350, documentHeight: 1900 }).uiScale).toBeCloseTo(980 / 412, 10);
        }
        expect(classifyBibiDevice({ ...base, documentWidth: 412, documentHeight: 915, viewportWidth: 412, viewportHeight: 915 }).uiScale).toBe(1);
    });

    test("rotation compares against the physical width of the current orientation", () => {
        const portrait = classifyBibiDevice(androidPhone({ userAgent: DESKTOP_LINUX_UA, userAgentDataMobile: false, userAgentDataPlatform: "Linux", platform: "Linux x86_64", viewportWidth: 980, viewportHeight: 1900, documentWidth: 980, documentHeight: 1900 }));
        expect(portrait.uiScale).toBeCloseTo(980 / 412, 10);
        const landscape = classifyBibiDevice(androidPhone({ userAgent: DESKTOP_LINUX_UA, userAgentDataMobile: false, userAgentDataPlatform: "Linux", platform: "Linux x86_64", viewportWidth: 915, viewportHeight: 412, documentWidth: 915, documentHeight: 412 }));
        expect(landscape.device).toBe("smartphone");
        expect(landscape.physicalLayoutWidth).toBe(915);
        expect(landscape.uiScale).toBe(1);
        // A slight virtual-width excess (below the 1.1 ratio) is left alone, just like normal viewport differences.
        const landscapeNearlyPhysical = classifyBibiDevice(androidPhone({ userAgent: DESKTOP_LINUX_UA, userAgentDataMobile: false, userAgentDataPlatform: "Linux", platform: "Linux x86_64", viewportWidth: 980, viewportHeight: 450, documentWidth: 980, documentHeight: 450 }));
        expect(landscapeNearlyPhysical.uiScale).toBe(1);
    });

    test("compensation is capped and missing evidence stays unknown", () => {
        const hugeVirtual = classifyBibiDevice(androidPhone({ viewportWidth: 2000, viewportHeight: 3000, documentWidth: 2000, documentHeight: 3000 }));
        expect(hugeVirtual.uiScale).toBe(BIBI_PHONE_SCALE_MAX);
        const unknown = classifyBibiDevice({});
        expect(unknown.device).toBe("unknown");
        expect(unknown.uiScale).toBe(1);
        expect(screenShape({ screenWidth: 360, screenHeight: 800 }).form).toBe("compact");
        expect(BIBI_PHONE_MAX_SHORT_SIDE).toBe(600);
    });

    test("environment collector reads browser media features and screen geometry without using DPR for identity", () => {
        const media = new Map([["(pointer: coarse)", true], ["(display-mode: standalone)", true]]);
        const Win = { innerWidth: 980, innerHeight: 1900, devicePixelRatio: 3, matchMedia: query => ({ matches: media.get(query) === true }), navigator: { userAgent: DESKTOP_LINUX_UA, platform: "Linux x86_64", maxTouchPoints: 5, userAgentData: { mobile: false, platform: "Linux" } }, screen: { width: 412, height: 915 }, visualViewport: { width: 980, height: 1900, scale: 1 }, document: { documentElement: { clientWidth: 980, clientHeight: 1900 } } };
        const env = collectBibiDeviceEnvironment(Win, Win.document);
        expect(env.pointerCoarse).toBe(true);
        expect(env.pointerFine).toBe(false);
        expect(env.displayStandalone).toBe(true);
        expect(env.displayBrowser).toBe(false);
        expect(detectBibiReportedOs(env, screenShape(env), true)).toBe("linux");
        const state = classifyBibiDevice(env);
        expect(state.device).toBe("smartphone");
        expect(state.displayMode).toBe("standalone");
        expect(state.uiScale).toBeCloseTo(980 / 412, 10);
    });
});
