import { Bibi, O, R, I, P, S, C, E } from './bibi.heart.context.mjs';
import { getHostNavigationConfig, validateHostNavigation } from './bibi.heart.host-navigation.protocol.mjs';
import { sanitizeDiagnosticMessage } from './bibi.heart.managed-host.protocol.mjs';

const failure = (code, message) => Object.assign(new Error(message), { code });
let Config = null, Context = null, Refresh = null, Navigating = false, Boundary = null, ErrorState = null, Managed = false;
let Page = null, Heading = null, Description = null, Action = null, Hint = null, ErrorBox = null, ReturnButton = null;
let Observed = null, SavedBook = null, Touch = null, LastWheel = 0, PointerSuppressedUntil = 0, NavigationGeneration = 0;
let RefreshController = null, RefreshGeneration = 0, NavigationEmitted = false, Closed = false;
const HandledKeys = new Set();
const control = target => !!target?.closest?.('button,input,textarea,select,[contenteditable="true"],.bibi-button,#bibi-menu,#bibi-panel,.bibi-subpanel');
const interactive = target => control(target) || !!target?.closest?.('a');
const KeyDirections = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' };
function isolateButton(Button) {
    for(const Type of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'wheel']) Button.addEventListener(Type, Event => Event.stopPropagation());
}
const ready = () => !Closed && !!Config && !!Bibi.API?.getState().operable;
const operable = () => ready() && !I.OpenedSubpanel && I.Panel?.UIState !== 'active';
const errorData = error => ({ code: error?.code || 'REQUEST_FAILED', message: sanitizeDiagnosticMessage(error?.message || String(error), 'The navigation request failed.') });
const getState = () => ({ enabled: !!Config && !Closed, loading: !!Refresh, navigating: Navigating, visibleBoundary: Boundary, error: ErrorState ? { ...ErrorState } : null });
const neighbor = () => Context?.[Boundary === 'head' ? 'previous' : 'next'];
const notify = () => {
    if(!Config) return;
    render();
    E.dispatch('bibi:changed-host-navigation', getState());
};

function render() {
    if(ReturnButton) ReturnButton.disabled = Navigating || !!Refresh;
    if(ErrorBox) {
        ErrorBox.hidden = !ErrorState;
        ErrorBox.textContent = ErrorState ? `移動できませんでした。${ErrorState.message}` : '';
    }
    if(!Page || !Boundary) return;
    const Target = neighbor();
    Heading.textContent = !Context ? '移動先を確認' : Target ? (Boundary === 'head' ? '前の巻へ' : '次の巻へ') : Context.returnTo.label;
    Description.textContent = Target ? Target.title + (Target.status === 'missing-file' ? '（EPUB 未登録）' : Target.status === 'unsupported-format' ? '（対応する EPUB ではありません）' : '') : '';
    Action.textContent = Heading.textContent;
    Action.disabled = Navigating || !!Refresh;
    Hint.textContent = I.usesNativeReaderClicks() ? 'さらに外側をタップすると移動します。本文方向をタップすると読書に戻れます。' : 'さらに外側へスクロールすると移動します。本文方向の操作で読書に戻れます。';
}

function ensureReturnButton() {
    if(ReturnButton || !Context || !S['use-menubar'] || !I.Panel?.Opener?.ButtonGroup) return;
    const Group = document.createElement('ul');
    Group.id = 'bibi-host-return-group';
    Group.className = 'bibi-buttongroup bibi-host-return-group';
    const Box = Group.appendChild(document.createElement('li'));
    Box.className = 'bibi-buttonbox';
    ReturnButton = Box.appendChild(document.createElement('button'));
    ReturnButton.type = 'button';
    ReturnButton.id = 'bibi-host-return';
    ReturnButton.textContent = '戻る';
    ReturnButton.setAttribute('aria-label', '元のページへ戻る');
    isolateButton(ReturnButton);
    ReturnButton.addEventListener('click', Event => { Event.stopPropagation(); navigate('return'); });
    I.Panel.Opener.ButtonGroup.insertAdjacentElement('afterend', Group);
    render();
}

async function refresh() {
    if(Closed || Bibi.API.getState().closing) throw failure('READER_DISPOSED', 'The reader is closing.');
    if(!Config) throw failure('HOST_NAVIGATION_DISABLED', 'Host navigation is not enabled on this site.');
    if(Refresh) return Refresh;
    const Identity = Bibi.API.getState();
    if(!Identity.operable) throw failure('NOT_READY', 'The book is not ready for host navigation.');
    const URL = new window.URL(Config.endpoint);
    URL.searchParams.set('book_key', Identity.bookKey);
    URL.searchParams.set('content_hash', Identity.contentHash);
    if(S['host-return-to']) URL.searchParams.set('return_to', S['host-return-to']);
    const Controller = RefreshController = new AbortController();
    const Generation = ++RefreshGeneration;
    const Timer = setTimeout(() => Controller.abort(), 15000);
    const Request = Refresh = (async () => {
        const Response = await fetch(URL, { credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', signal: Controller.signal });
        const Data = await Response.json();
        if(Generation !== RefreshGeneration) throw failure('NAVIGATION_CANCELLED', 'The navigation request was cancelled.');
        if(!Response.ok) throw failure(Data?.code || `HTTP_${Response.status}`, Data?.error || `Navigation request failed (${Response.status}).`);
        const Current = Bibi.API.getState();
        if(Current.sessionId !== Identity.sessionId || Current.bookKey !== Identity.bookKey || Current.contentHash !== Identity.contentHash) throw failure('SESSION_MISMATCH', 'The reader changed while navigation was being requested.');
        Context = validateHostNavigation(Data, Identity, Config);
        ErrorState = null;
        ensureReturnButton();
        return Context;
    })();
    notify();
    try { return await Request; }
    catch(Error) {
        if(Generation === RefreshGeneration) ErrorState = errorData(Error);
        throw Error;
    } finally {
        clearTimeout(Timer);
        if(Generation === RefreshGeneration) { Refresh = null; RefreshController = null; notify(); }
    }
}

async function navigate(Kind) {
    if((Kind === 'return' ? !ready() : !operable()) || Navigating) return;
    if(Bibi.API.getState().closing) return;
    Navigating = true;
    const Generation = ++NavigationGeneration;
    let Leaving = false;
    ErrorState = null;
    notify();
    try {
        if(Refresh) await Refresh.catch(() => null);
        if(Generation !== NavigationGeneration) return;
        const Data = await refresh();
        if(Generation !== NavigationGeneration) return;
        const Target = Kind === 'return' ? null : Data[Kind];
        if(Target && Target.status !== 'ready') throw failure('BOOK_UNAVAILABLE', Target.status === 'missing-file' ? '隣接巻には EPUB が登録されていません。' : '隣接巻は対応する EPUB ではありません。');
        // Navigation Executor: Standalone は自分で遷移し、Managed Embedded では検証済みの遷移先を
        // ホストへ委譲する。Bibi は親ホストや iframe の URL を直接変更しない。
        if(Managed) {
            NavigationEmitted = true;
            await executeManagedNavigation(Kind, Target, Data);
            if(Generation !== NavigationGeneration) return;
            Leaving = true; // Accepted remains locked until the host removes the iframe.
        } else {
            window.location.replace(Target ? Target.href : Data.returnTo.href);
            Leaving = true;
        }
    } catch(Error) {
        if(Generation === NavigationGeneration) ErrorState = errorData(Error);
    } finally {
        if(Generation === NavigationGeneration) {
            if(!Leaving) { Navigating = false; NavigationEmitted = false; }
            notify();
        }
    }
}

// Managed Embedded の遷移実行。要求をホストへ送り、受理・拒否・タイムアウトを待つ。
// 拒否・タイムアウトでは現在の本を維持し、エラーを表示する。
function executeManagedNavigation(Kind, Target, Data) {
    return Bibi.ManagedHost.navigate({
        kind: Kind,
        destination: Target ? Target.href : Data.returnTo.href,
        targetIdentity: Target ? { bookKey: Target.bookKey, contentHash: Target.contentHash, title: Target.title } : null,
        returnTo: Data.returnTo.href
    });
}

function isBoundary(Distance) {
    if(!operable() || !R.Pages?.length) return false;
    const Edge = Distance < 0 ? R.Pages[0] : R.Pages[R.Pages.length - 1];
    const Current = I.PageObserver.updateCurrent();
    const Intersection = I.PageObserver.getIntersectionStatus(Edge, true);
    return Current.Pages.includes(Edge) && !!Intersection && (Intersection.Contained || Intersection[Distance < 0 ? 'Headed' : 'Footed']);
}

// O(1) pre-check for a wheel tick: updateCurrent() (and the layout it forces) is only worth paying for when the viewport is
// already at (or one page from) the book edge, and even then only for an outward wheel direction.
const nearEdge = Distance => {
    if(!R.Pages?.length) return true;
    // Also check physical scroll bounds so a fast scroll landing at the edge before Current updates still triggers on the first outward tick.
    if(R.Main && C.L_OOBL_L && C.L_SIZE_L) {
        const Pos = R.Main['scroll' + C.L_OOBL_L], Max = Math.max(0, R.Main['scroll' + C.L_SIZE_L] - R.Main['client' + C.L_SIZE_L]);
        const PhysicalDir = Distance * (C.L_AXIS_D || 1);
        const Margin = Math.max(8, R.Main['client' + C.L_SIZE_L] || 0);
        if(PhysicalDir < 0 ? Pos <= Margin : Pos >= Max - Margin) return true;
    }
    const Pages = I.PageObserver?.Current?.Pages, Edge = R.Pages[Distance < 0 ? 0 : R.Pages.length - 1];
    if(!Pages || !Pages.length) return true; // unknown current view: let isBoundary decide
    const EdgeIndex = Edge?.Index;
    if(!Number.isInteger(EdgeIndex)) return true; // without the edge index the distance is unknown: stay conservative
    return Pages.some(Page => Page === Edge || !Number.isInteger(Page.Index) || Math.abs(Page.Index - EdgeIndex) <= 1);
};

function hide() {
    if(NavigationEmitted && !Closed) return;
    if(!Boundary && !Navigating) return;
    ++NavigationGeneration;
    if(Navigating) {
        Navigating = false;
        ++RefreshGeneration;
        RefreshController?.abort();
        Refresh = RefreshController = null;
        ErrorState = null;
    }
    Boundary = null;
    if(Page) Page.hidden = true;
    if(SavedBook) {
        R.Main.Book.style.visibility = SavedBook.visibility;
        R.Main.Book.inert = SavedBook.inert;
        if(SavedBook.aria === null) R.Main.Book.removeAttribute('aria-hidden');
        else R.Main.Book.setAttribute('aria-hidden', SavedBook.aria);
        SavedBook = null;
    }
    O.HTML.classList.remove('host-navigation-page-visible');
    notify();
}

function close() {
    if(Closed) return;
    Closed = true;
    NavigationEmitted = false;
    ++RefreshGeneration;
    RefreshController?.abort();
    Refresh = RefreshController = null;
    hide();
    ++NavigationGeneration;
    Navigating = false;
    notify();
}

function show(Distance) {
    if(!Page) {
        Page = O.Body.appendChild(document.createElement('section'));
        Page.className = 'bibi-host-navigation-page';
        Page.id = 'bibi-host-navigation-page';
        Page.setAttribute('aria-labelledby', 'bibi-host-navigation-heading');
        Heading = Page.appendChild(document.createElement('h2'));
        Heading.id = 'bibi-host-navigation-heading';
        Description = Page.appendChild(document.createElement('p'));
        Action = Page.appendChild(document.createElement('button'));
        Action.type = 'button';
        isolateButton(Action);
        Action.addEventListener('click', Event => { Event.stopPropagation(); if(performance.now() >= PointerSuppressedUntil) navigate(Boundary === 'head' ? 'previous' : 'next'); });
        Hint = Page.appendChild(document.createElement('p'));
        Hint.className = 'bibi-host-navigation-hint';
        Page.addEventListener('click', Event => {
            if(interactive(Event.target) || performance.now() < PointerSuppressedUntil) return;
            const Division = E.aBCD.getDivision(I.TouchObserver.getClickCoord(Event));
            const Direction = Division.X !== 'center' ? Division.X : Division.Y !== 'middle' ? Division.Y : null;
            if(Direction) advance(C.d2d(Direction, true), Event);
        });
    }
    Boundary = Distance < 0 ? 'head' : 'foot';
    SavedBook = { visibility: R.Main.Book.style.visibility, inert: R.Main.Book.inert, aria: R.Main.Book.getAttribute('aria-hidden') };
    I.ScrollObserver.forceStopScrolling();
    R.Main.Book.style.visibility = 'hidden';
    R.Main.Book.inert = true;
    R.Main.Book.setAttribute('aria-hidden', 'true');
    O.HTML.classList.add('host-navigation-page-visible');
    Page.hidden = false;
    notify();
}

function advance(Distance, Event) {
    if(!Distance || !operable()) return false;
    if(!Boundary && !isBoundary(Distance)) return false;
    if(Event?.repeat) return true;
    if(Boundary && (Distance < 0 && Boundary === 'foot' || Distance > 0 && Boundary === 'head')) { hide(); return true; }
    if(Navigating) return true;
    if(Event?.type === 'wheel' && (control(Event.target) || Event.BibiHostWheelFresh !== true && Boundary)) return true;
    if(!Event?.type?.startsWith('key') && Event?.type !== 'wheel' && Event?.type !== 'touchend' && performance.now() < PointerSuppressedUntil) return true;
    if(!Boundary) show(Distance);
    else navigate(Boundary === 'head' ? 'previous' : 'next');
    return true;
}

const direction = (X, Y) => C.d2d(Math.abs(X) > Math.abs(Y) ? (X < 0 ? 'left' : 'right') : (Y < 0 ? 'top' : 'bottom'), true);
const stop = Event => { Event.preventDefault(); Event.stopImmediatePropagation(); };
function onWheel(Event) {
    if(!Config) return;
    const Now = performance.now();
    Event.BibiHostWheelFresh = Now - LastWheel > 300;
    LastWheel = Now;
    if(!operable() || control(Event.target)) return;
    const Distance = direction(Event.deltaX, Event.deltaY);
    if(!Distance || !Boundary && (!nearEdge(Distance) || !isBoundary(Distance))) return;
    stop(Event);
    advance(Distance, Event);
}
function onKeyDown(Event) {
    if(!operable() || interactive(Event.target) || Event.ctrlKey || Event.altKey || Event.metaKey) return;
    const Direction = KeyDirections[Event.key];
    const Distance = Direction ? C.d2d(Direction, true) : Event.key === 'PageUp' ? -1 : Event.key === 'PageDown' ? 1 : Event.key === ' ' ? (Event.shiftKey ? -1 : 1) : 0;
    if(!Distance || !Boundary && !isBoundary(Distance)) return;
    stop(Event);
    HandledKeys.add(Event.code || Event.key);
    if(!Event.repeat) advance(Distance, Event);
}
function onKeyUp(Event) {
    if(HandledKeys.delete(Event.code || Event.key)) {
        const Name = I.KeyObserver?.getBibiKeyName(Event);
        if(Name && I.KeyObserver.ActiveKeys) delete I.KeyObserver.ActiveKeys[Name];
        stop(Event);
    }
}
function onTouchStart(Event) {
    if(!operable() || I.usesNativeReaderClicks() || interactive(Event.target) || Event.touches.length !== 1) { Touch = null; return; }
    Touch = { x: Event.touches[0].clientX, y: Event.touches[0].clientY, head: !!Boundary || isBoundary(-1), foot: !!Boundary || isBoundary(1), scrollLeft: R.Main.scrollLeft, scrollTop: R.Main.scrollTop, distance: 0, blocked: false };
}
function onTouchMove(Event) {
    if(!Touch) return;
    if(Event.touches.length !== 1) { Touch = null; return; }
    const X = Touch.x - Event.touches[0].clientX, Y = Touch.y - Event.touches[0].clientY;
    if(Math.hypot(X, Y) < 22) return;
    const Distance = direction(X, Y);
    if(Distance < 0 ? !Touch.head : !Touch.foot) return;
    if(!Touch.blocked) {
        I.FlickObserver?.Movement?.Started.Item?.HTML.classList.remove('bibi-flick-hot');
        I.FlickObserver?.cancel();
        R.Main.scrollLeft = Touch.scrollLeft;
        R.Main.scrollTop = Touch.scrollTop;
    }
    Touch.distance = Distance;
    Touch.blocked = true;
    stop(Event);
}
function onTouchEnd(Event) {
    const Gesture = Touch;
    Touch = null;
    if(!Gesture?.blocked) return;
    stop(Event);
    advance(Gesture.distance, Event);
    PointerSuppressedUntil = performance.now() + 400;
}
function observe(Doc) {
    if(Closed || !Config || !Doc || Observed.has(Doc)) return;
    Observed.add(Doc);
    const Target = Doc.defaultView || Doc;
    for(const [Type, Listener] of [['wheel', onWheel], ['keydown', onKeyDown], ['keyup', onKeyUp], ['touchstart', onTouchStart], ['touchmove', onTouchMove], ['touchend', onTouchEnd]]) Target.addEventListener(Type, Listener, { capture: true, passive: false });
}
async function start() {
    if(Config) return;
    // Managed Embedded 候補 (preset 有効かつ埋め込み) では、ホストナビゲーションの有効化判定が
    // ハンドシェイク結果に依存するため、確立・拒否・タイムアウトのいずれかまで待つ。
    let ManagedHostConnected = false;
    if(S['use-managed-host'] && (O.Embedded || window.parent !== window) && Bibi.ManagedHost) {
        ManagedHostConnected = await Bibi.ManagedHost.Ready;
    }
    if(Closed || Bibi.API.getState().closing) return;
    Managed = ManagedHostConnected === true;
    const ManagedNavigation = Managed && Bibi.ManagedHost.getState().capabilities?.navigation === true;
    Config = getHostNavigationConfig(P, window.location.origin, O.Embedded || window.parent !== window, Bibi.PresetTrusted, ManagedNavigation);
    if(!Config) return;
    Observed = new WeakSet();
    ErrorBox = O.Body.appendChild(document.createElement('p'));
    ErrorBox.id = 'bibi-host-navigation-error';
    ErrorBox.setAttribute('role', 'alert');
    ErrorBox.hidden = true;
    observe(document);
    for(const Item of R.Items || []) observe(Item.contentDocument);
    refresh().catch(() => {});
}

Bibi.HostNavigation = { getState, refresh, canHandle: Distance => operable() && (!!Boundary || isBoundary(Distance)), advance, hide, close };
document.addEventListener('bibi:started', () => queueMicrotask(start));
document.addEventListener('bibi:loaded-item', Event => observe(Event.detail?.contentDocument));
for(const Type of ['bibi:is-going-to:resize', 'bibi:is-going-to:lay-out', 'bibi:focused-on', 'bibi:changes-view']) document.addEventListener(Type, hide);
