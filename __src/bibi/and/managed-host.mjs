const fail = (code, message) => Object.assign(new Error(message), { code });
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
const uuid = () => crypto.randomUUID();
const identityMatches = (message, expected) => message.bookKey === expected.bookKey && message.contentHash === expected.contentHash;
const protocol = 1;
const DEFAULT_OPEN_TIMEOUT = 120000;
const capabilities = Object.freeze({ mode: 'managed-embedded', embedded: true, preservesAudio: true, canClose: true, canGetPosition: true, canRestorePosition: true });
const serialize = message => {
    let raw;
    try { raw = typeof message === 'string' ? message : JSON.stringify(message); }
    catch { throw fail('INVALID_REQUEST', 'The message must be JSON serializable.'); }
    if(typeof raw !== 'string' || raw.length > 65536) throw fail('INVALID_REQUEST', 'The message exceeds the managed transport limit.');
    return raw;
};

// One client per iframe/document. Install the receiver before setting iframe.src.
// The host still owns routing, book resolution, audio, and removal of the iframe.
export class ManagedBibiHost {
    constructor(frame, options = {}) {
        this.frame = frame;
        this.options = options;
        this.window = frame.ownerDocument.defaultView;
        this.origin = this.window.location.origin;
        this.hostSessionId = uuid();
        this.sessionId = null;
        this.identity = null;
        this.connected = false;
        this.disposed = false;
        this.closing = false;
        this.state = null;
        this.pending = new Map();
        this.navigations = new Map();
        this.listeners = new Set();
        this.receive = this.receive.bind(this);
        this.window.addEventListener('message', this.receive);
    }

    get capabilities() { return capabilities; }

    open(url, identity) {
        if(this.opened || this.disposed) return Promise.reject(fail('READER_DISPOSED', 'Use a new client and iframe for each reading session.'));
        const target = new URL(url, this.window.location.href);
        if(target.origin !== this.origin || !/^https?:$/.test(target.protocol) || target.username || target.password) return Promise.reject(fail('INVALID_DESTINATION', 'A same-origin HTTP(S) reader URL is required.'));
        if(!object(identity) || !['bookKey', 'contentHash'].every(key => typeof identity[key] === 'string' && identity[key].length > 0 && identity[key].length <= 1024)) return Promise.reject(fail('INVALID_IDENTITY', 'An explicit bookKey and contentHash are required.'));
        this.opened = true;
        this.identity = { bookKey: identity.bookKey, contentHash: identity.contentHash };
        this.ready = new Promise((resolve, reject) => { this.resolveOpen = resolve; this.rejectOpen = reject; });
        this.ready.catch(() => {});
        this.openTimer = setTimeout(() => this.rejectOpening(fail('HOST_HANDSHAKE_TIMEOUT', 'The reader did not become operable within the host deadline.')), this.options.openTimeout ?? DEFAULT_OPEN_TIMEOUT);
        this.frame.src = target.href;
        return this.ready;
    }

    post(message) {
        const raw = serialize(message);
        if(!this.disposed && this.frame.contentWindow) this.frame.contentWindow.postMessage(raw, this.origin);
    }

    envelope(message) {
        return { protocolVersion: protocol, hostSessionId: this.hostSessionId, sessionId: this.sessionId, ...this.identity, ...message };
    }

    rejectOpening(error) {
        if(!this.rejectOpen) return;
        clearTimeout(this.openTimer);
        this.rejectOpen(error);
        this.resolveOpen = this.rejectOpen = null;
    }
    validState(state) {
        return object(state) && state.schemaVersion === 1 && state.sessionId === this.sessionId && identityMatches(state, this.identity)
            && ['loading', 'ready', 'error'].includes(state.status) && typeof state.operable === 'boolean';
    }


    updateState(state) {
        if(!this.validState(state)) return false;
        this.state = state;
        if(state.status === 'error') this.rejectOpening(fail(state.error?.code || 'LOAD_FAILED', 'The book could not be opened.'));
        else if(this.connected && state.operable && !this.closing && this.resolveOpen) {
            clearTimeout(this.openTimer);
            this.resolveOpen(state);
            this.resolveOpen = this.rejectOpen = null;
        }
        return true;
    }

    receive(event) {
        if(this.disposed || !this.opened || event.origin !== this.origin || event.source !== this.frame.contentWindow || typeof event.data !== 'string' || event.data.length > 65536) return;
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if(!object(data) || !identityMatches(data, this.identity) || data.protocolVersion !== protocol) return;
        if(data.type === 'bibi:managed-host:hello') {
            if(this.closing || !id(data.sessionId)) return;
            if(this.sessionId && data.sessionId !== this.sessionId) {
                this.state = { ...this.state, operable: false, error: { code: 'SESSION_MISMATCH', message: 'The iframe was reloaded. Create a new managed client.' } };
                this.dispose();
                return;
            }
            this.sessionId = data.sessionId;
            this.initId ||= uuid();
            this.post(this.envelope({ type: 'bibi:managed-host:init', requestId: this.initId,
                capabilities: { navigation: typeof this.options.onNavigate === 'function', close: true },
                environment: { standalonePWA: typeof this.options.environment?.standalonePWA === 'boolean' ? this.options.environment.standalonePWA : !!(this.window.navigator.standalone || this.window.matchMedia('(display-mode: standalone)').matches) }
            }));
            return;
        }
        if(data.sessionId !== this.sessionId || data.hostSessionId !== this.hostSessionId) return;
        if(data.type === 'bibi:managed-host:ready') {
            if(this.closing || data.requestId !== this.initId || !this.validState(data.state) || !object(data.capabilities) || data.capabilities.canGetPosition !== true || data.capabilities.canRestorePosition !== true || data.capabilities.canClose !== true) return;
            this.connected = true;
            this.updateState(data.state);
        } else if(!this.connected) return;
        else if(data.type === 'bibi:api:response') {
            const pending = this.pending.get(data.requestId);
            if(!pending || data.schemaVersion !== 1 || typeof data.ok !== 'boolean') return;
            clearTimeout(pending.timer);
            this.pending.delete(data.requestId);
            if(data.ok) pending.resolve(data.result);
            else pending.reject(fail(data.error?.code || 'REQUEST_FAILED', data.error?.message || 'The reader rejected the request.'));
        } else if(data.type === 'bibi:state-changed') {
            if(data.schemaVersion !== 1 || !this.updateState(data.state)) return;
        } else if(data.type === 'bibi:position-changed') {
            if(data.schemaVersion !== 1 || !object(data.position) || !object(data.position.location) || !Number.isFinite(data.position.progress)) return;
        } else if(data.type === 'bibi:host-navigation-changed') {
            if(data.schemaVersion !== 1 || !object(data.state) || typeof data.state.enabled !== 'boolean') return;
        } else if(data.type === 'bibi:managed-host:navigate') this.navigate(data);
        if(['bibi:state-changed', 'bibi:position-changed', 'bibi:host-navigation-changed'].includes(data.type)) {
            for(const entry of this.listeners) if(entry.type === data.type) entry.listener(data);
        }
    }

    subscribe(type, listener) {
        if(!['bibi:state-changed', 'bibi:position-changed', 'bibi:host-navigation-changed'].includes(type) || typeof listener !== 'function') throw new TypeError('Use a public reader event and a listener.');
        const entry = { type, listener };
        this.listeners.add(entry);
        return () => this.listeners.delete(entry);
    }

    request(method, params) {
        if(this.disposed || this.closing && !['getState', 'getPosition', 'getHostNavigationState', 'prepareClose'].includes(method)) return Promise.reject(fail('READER_DISPOSED', 'The reader is closing.'));
        if(!this.connected) return Promise.reject(fail('HOST_NOT_CONNECTED', 'The managed reader is not connected.'));
        const requestId = uuid();
        let raw;
        try { raw = serialize(this.envelope({ type: 'bibi:api:request', schemaVersion: 1, requestId, method, params })); }
        catch(error) { return Promise.reject(error); }
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => { this.pending.delete(requestId); reject(fail('REQUEST_TIMEOUT', 'The reader API request timed out.')); }, this.options.requestTimeout ?? 5000);
            this.pending.set(requestId, { resolve, reject, timer });
            this.post(raw);
        });
    }

    getState() { return this.state; }
    getPosition() { return this.request('getPosition'); }
    restorePosition(location) { return this.request('restorePosition', { location, identity: this.identity }); }

    async navigate(message) {
        if(this.closing || !id(message.requestId)) return;
        const reply = result => this.post(this.envelope({ type: 'bibi:managed-host:navigation-result', requestId: message.requestId, ...result }));
        const signature = JSON.stringify([message.kind, message.destination, message.targetIdentity, message.returnTo]);
        const previous = this.navigations.get(message.requestId);
        if(previous) {
            reply(previous.signature === signature ? await previous.work : { accepted: false, error: { code: 'INVALID_REQUEST', message: 'The request ID was reused.' } });
            return;
        }
        if(this.navigations.size >= 64) {
            const oldest = [...this.navigations].find(([, entry]) => entry.settled);
            if(oldest) this.navigations.delete(oldest[0]);
            else { reply({ accepted: false, error: { code: 'BUSY', message: 'Too many navigation requests.' } }); return; }
        }
        const entry = { signature, settled: false, controller: new AbortController() };
        const busy = !!this.activeNavigation;
        if(!busy) this.activeNavigation = entry;
        const isCurrent = () => !this.disposed && !this.closing && this.activeNavigation === entry && !entry.controller.signal.aborted;
        entry.work = Promise.resolve().then(async () => {
            if(busy) return { accepted: false, error: { code: 'BUSY', message: 'A navigation is already in progress.' } };
            let timer, onAbort;
            try {
                if(!['previous', 'next', 'return'].includes(message.kind)) throw fail('INVALID_DESTINATION', 'Unknown navigation kind.');
                for(const href of [message.destination?.href, message.returnTo]) {
                    if(typeof href !== 'string' || !href.startsWith('/') || href.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(href)) throw fail('INVALID_DESTINATION', 'Navigation requires an app-local path.');
                    const url = new URL(href, this.origin);
                    if(url.origin !== this.origin || !this.options.navigationPaths?.includes(url.pathname)) throw fail('INVALID_DESTINATION', 'The host does not allow this navigation path.');
                }
                const target = message.targetIdentity;
                if(target !== null && (!object(target) || typeof target.bookKey !== 'string' || !target.bookKey || target.bookKey === this.identity.bookKey || typeof target.contentHash !== 'string' || !target.contentHash)) throw fail('INVALID_IDENTITY', 'The destination book identity is invalid.');
                if(typeof this.options.onNavigate !== 'function') throw fail('NAVIGATION_REJECTED', 'The host does not support navigation.');
                if(!isCurrent()) throw fail('READER_DISPOSED', 'The reader is closing.');
                const aborted = new Promise((_, reject) => {
                    onAbort = () => reject(entry.controller.signal.reason);
                    entry.controller.signal.addEventListener('abort', onAbort, { once: true });
                    timer = setTimeout(() => entry.controller.abort(fail('NAVIGATION_TIMEOUT', 'The host acceptance deadline expired.')), 8000);
                });
                const accepted = await Promise.race([this.options.onNavigate(message, { signal: entry.controller.signal, isCurrent }), aborted]);
                return accepted === true ? { accepted: true } : { accepted: false, error: { code: 'NAVIGATION_REJECTED', message: 'The host rejected navigation.' } };
            } catch(error) {
                return { accepted: false, error: { code: typeof error?.code === 'string' ? error.code : 'NAVIGATION_REJECTED', message: 'The host could not accept navigation.' } };
            } finally {
                clearTimeout(timer);
                if(onAbort) entry.controller.signal.removeEventListener('abort', onAbort);
            }
        });
        this.navigations.set(message.requestId, entry);
        const result = await entry.work;
        entry.settled = true;
        if(!busy && !result.accepted && this.activeNavigation === entry) this.activeNavigation = null;
        reply(result);
    }

    prepareClose() {
        if(this.closePromise) return this.closePromise;
        this.closing = true;
        this.activeNavigation?.controller.abort(fail('READER_DISPOSED', 'The reader is closing.'));
        this.rejectOpening(fail('READER_DISPOSED', 'The host closed the reader while it was opening.'));
        this.closePromise = this.connected ? this.request('prepareClose') : Promise.resolve({ closed: true, position: null });
        return this.closePromise;
    }

    // Always call dispose, even if prepareClose timed out. The host removes frame separately.
    dispose() {
        if(this.disposed) return;
        this.disposed = true;
        this.activeNavigation?.controller.abort(fail('READER_DISPOSED', 'The reader has been disposed.'));
        this.connected = false;
        this.rejectOpening(fail('READER_DISPOSED', 'The reader client has been disposed.'));
        clearTimeout(this.openTimer);
        this.window.removeEventListener('message', this.receive);
        for(const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(fail('READER_DISPOSED', 'The reader client has been disposed.')); }
        this.pending.clear();
        this.listeners.clear();
        this.navigations.clear();
    }
}
