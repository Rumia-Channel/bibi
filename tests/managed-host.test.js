import { describe, expect, test } from 'bun:test';
import {
    MANAGED_HOST_MESSAGE_LIMIT, buildHello, buildReady, buildNavigate, validateInitMessage,
    validateNavigationResult, validateEstablishedMessage, validateAPIRequestMessage,
    isSameManagedInit, parseManagedMessage, createAPIRequestDeduper, createClosePreparation, sanitizeDiagnosticMessage
} from '../__src/bibi/resources/scripts/bibi.heart.managed-host.protocol.mjs';
import { getHostNavigationConfig } from '../__src/bibi/resources/scripts/bibi.heart.host-navigation.protocol.mjs';

const reader = { schemaVersion: 1, sessionId: 'reader-1', bookKey: 'book:2', contentHash: 'hash-2' };
const identity = { ...reader, hostSessionId: 'host-1' };
const init = () => ({ type: 'bibi:managed-host:init', protocolVersion: 1, requestId: 'init-1', ...identity, capabilities: { navigation: true }, environment: { standalonePWA: true } });
const request = (overrides = {}) => ({ type: 'bibi:api:request', protocolVersion: 1, ...identity, requestId: 'request-1', method: 'restorePosition', params: { location: { cfi: '/6/2!/4/1:12' }, identity: { bookKey: reader.bookKey, contentHash: reader.contentHash } }, ...overrides });
const result = (overrides = {}) => ({ type: 'bibi:managed-host:navigation-result', protocolVersion: 1, ...identity, requestId: 'navigation-1', accepted: false, ...overrides });
const reject = (code, operation) => {
    let caught;
    try { operation(); } catch(error) { caught = error; }
    expect(caught?.code).toBe(code);
};

describe('managed handshake and transport', () => {
    test('hello and ready preserve independent reader/host sessions and current identity', () => {
        const hello = buildHello(reader);
        expect(hello).toMatchObject({ type: 'bibi:managed-host:hello', protocolVersion: 1, sessionId: reader.sessionId, bookKey: reader.bookKey, contentHash: reader.contentHash });
        expect(hello.capabilities).toMatchObject({ mode: 'managed-embedded', embedded: true, preservesAudio: true, canGetPosition: true, canRestorePosition: true, canClose: true });
        const accepted = validateInitMessage(init(), reader);
        const state = { ...reader, status: 'loading', operable: false };
        const ready = buildReady({ init: accepted, state });
        expect(ready).toMatchObject({ type: 'bibi:managed-host:ready', requestId: 'init-1', hostSessionId: identity.hostSessionId, sessionId: reader.sessionId, state });
    });
    test('init validates version, bounded IDs and the exact echoed book/session', () => {
        for(const [change, code] of [
            [{ protocolVersion: 2 }, 'UNSUPPORTED_PROTOCOL_VERSION'], [{ sessionId: 'old-reader' }, 'SESSION_MISMATCH'],
            [{ bookKey: 'other' }, 'IDENTITY_MISMATCH'], [{ contentHash: 'other' }, 'IDENTITY_MISMATCH'],
            [{ requestId: '' }, 'INVALID_MESSAGE'], [{ requestId: 'x'.repeat(129) }, 'INVALID_MESSAGE'],
            [{ hostSessionId: '' }, 'INVALID_MESSAGE'], [{ hostSessionId: 'x'.repeat(129) }, 'INVALID_MESSAGE'],
            [{ capabilities: {} }, 'INVALID_MESSAGE'], [{ environment: { standalonePWA: 'yes' } }, 'INVALID_MESSAGE']
        ]) reject(code, () => validateInitMessage({ ...init(), ...change }, reader));
        reject('INVALID_MESSAGE', () => validateInitMessage([], reader));
    });
    test('environment hints never become capabilities and duplicate init cannot switch sessions', () => {
        const first = validateInitMessage({ ...init(), environment: { standalonePWA: true, navigation: true, evil: true }, capabilities: { navigation: false, arbitrary: true } }, reader);
        expect(first.environment).toEqual({ standalonePWA: true });
        expect(first.capabilities).toEqual({ navigation: false });
        expect(isSameManagedInit(first, structuredClone(first))).toBe(true);
        expect(isSameManagedInit(first, { ...first, hostSessionId: 'host-2' })).toBe(false);
        expect(isSameManagedInit(first, { ...first, requestId: 'init-2' })).toBe(false);
    });
    test('established messages reject stale host/reader and book/file identities independently', () => {
        for(const [change, code] of [
            [{ protocolVersion: 2 }, 'UNSUPPORTED_PROTOCOL_VERSION'], [{ hostSessionId: 'old' }, 'SESSION_MISMATCH'],
            [{ sessionId: 'old' }, 'SESSION_MISMATCH'], [{ bookKey: 'other' }, 'IDENTITY_MISMATCH'], [{ contentHash: 'other' }, 'IDENTITY_MISMATCH']
        ]) reject(code, () => validateEstablishedMessage({ ...request(), ...change }, identity));
        expect(validateAPIRequestMessage(request(), identity).method).toBe('restorePosition');
        reject('UNSUPPORTED_SCHEMA', () => validateAPIRequestMessage(request({ schemaVersion: 2 }), identity));
        reject('INVALID_REQUEST', () => validateAPIRequestMessage(request({ requestId: '' }), identity));
        reject('SESSION_MISMATCH', () => validateAPIRequestMessage(request({ sessionId: null, method: 'getState' }), identity));
    });
    test('bounded string parsing rejects oversized valid JSON as well as malformed values', () => {
        for(const raw of [null, {}, 'not-json', '[]', 'null', '{}', '{"type":42}']) expect(parseManagedMessage(raw)).toBeNull();
        expect(parseManagedMessage(JSON.stringify({ type: 'bibi:api:request', params: 'x'.repeat(MANAGED_HOST_MESSAGE_LIMIT) }))).toBeNull();
        expect(parseManagedMessage(JSON.stringify(request()))).toMatchObject({ requestId: 'request-1' });
    });
});

describe('managed navigation protocol', () => {
    test('source and target book identities remain separate for series and return requests', () => {
        const target = { bookKey: 'book:3', contentHash: 'hash-3', title: '第3巻' };
        const next = buildNavigate({ requestId: 'next-1', identity, kind: 'next', destination: '/reader/?book=3', targetIdentity: target, returnTo: '/books/' });
        expect(next).toMatchObject({ bookKey: 'book:2', contentHash: 'hash-2', hostSessionId: 'host-1', sessionId: 'reader-1', kind: 'next', destination: { href: '/reader/?book=3' }, targetIdentity: target });
        const back = buildNavigate({ requestId: 'back-1', identity, kind: 'return', destination: '/books/', targetIdentity: null, returnTo: '/books/' });
        expect(back.targetIdentity).toBeNull();
        reject('INVALID_IDENTITY', () => buildNavigate({ requestId: 'same', identity, kind: 'next', destination: '/reader/', targetIdentity: { ...target, bookKey: reader.bookKey }, returnTo: '/books/' }));
    });
    test('navigation results require the same transport identity and a boolean decision', () => {
        expect(validateNavigationResult(result({ accepted: true }), identity).accepted).toBe(true);
        expect(validateNavigationResult(result(), identity).error.code).toBe('NAVIGATION_REJECTED');
        reject('INVALID_MESSAGE', () => validateNavigationResult(result({ accepted: 'yes' }), identity));
        for(const [change, code] of [[{ protocolVersion: 2 }, 'UNSUPPORTED_PROTOCOL_VERSION'], [{ hostSessionId: 'old' }, 'SESSION_MISMATCH'], [{ sessionId: 'old' }, 'SESSION_MISMATCH'], [{ contentHash: 'old' }, 'IDENTITY_MISMATCH']]) reject(code, () => validateNavigationResult(result(change), identity));
    });
    test('diagnostics remove signed URLs, authentication values and control characters', () => {
        const message = sanitizeDiagnosticMessage('https://storage.invalid/book?signature=private token=private\nblocked', 'blocked');
        expect(message).not.toContain('private');
        expect(message).not.toContain('storage.invalid');
        expect(message).not.toContain('\n');
        expect(validateNavigationResult(result({ error: { code: 'NAVIGATION_REJECTED', message: 'https://storage.invalid/book?signature=private' } }), identity).error.message).not.toContain('private');
    });
});

describe('API request replay and bounds', () => {
    test('inflight duplicates join one restore; completed replay never executes it again', async () => {
        const dedup = createAPIRequestDeduper();
        let release, position = 'before', executions = 0;
        const execute = async () => { executions++; await new Promise(resolve => { release = resolve; }); position = 'restored'; return { ok: true, result: { position } }; };
        const first = dedup.execute(request(), execute);
        const duplicate = dedup.execute(structuredClone(request()), execute);
        await Promise.resolve(); release();
        expect(await first).toEqual(await duplicate);
        expect(executions).toBe(1);expect(position).toBe('restored');
        position = 'moved-after-restore';
        expect((await dedup.execute(request(), execute)).ok).toBe(true);
        expect(position).toBe('moved-after-restore');expect(executions).toBe(1);
    });
    test('request ID reuse with a different payload is rejected, including while pending', async () => {
        const dedup = createAPIRequestDeduper();let release;
        const pending = dedup.execute(request(), () => new Promise(resolve => { release = resolve; }));
        await Promise.resolve();
        const changed = request({ method: 'getPosition' });
        expect((await dedup.execute(changed, () => { throw new Error('must not execute'); })).error.code).toBe('INVALID_REQUEST');
        release({ ok: true });await pending;
        expect((await dedup.execute(changed, () => { throw new Error('must not execute'); })).error.code).toBe('INVALID_REQUEST');
    });
    test('bounded inflight work rejects overflow without evicting a live request', async () => {
        const dedup = createAPIRequestDeduper({ inflightLimit: 1, completedLimit: 1 });let release;
        const pending = dedup.execute(request(), () => new Promise(resolve => { release = resolve; }));await Promise.resolve();
        expect((await dedup.execute(request({ requestId: 'second' }), () => ({ ok: true }))).error.code).toBe('BUSY');
        release({ ok: true });await pending;
        expect((await dedup.execute(request({ requestId: 'second' }), () => ({ ok: true }))).ok).toBe(true);
        let executed = false;
        await dedup.execute(request(), () => { executed = true;return { ok: true }; });
        expect(executed).toBe(true);
    });
    test('deeply nested requests fail without throwing out of the message receiver', async () => {
        let deep = {};for(let i=0;i<100;i++) deep={child:deep};
        const result=await createAPIRequestDeduper().execute(request({params:deep}),()=>{throw new Error('must not execute');});
        expect(result.error.code).toBe('INVALID_REQUEST');
    });
});

describe('close preparation', () => {
    test('captures and saves the stable final position once, before stopping operations', () => {
        let position={location:{p:'0.25'},progress:0.25},saved=null,stopped=false,state=null;
        const close=createClosePreparation({
            capturePosition:()=>({position:structuredClone(position),stable:!stopped}),
            flushPosition:()=>{},savePosition:()=>{saved=structuredClone(position);},
            stopOperations:()=>{stopped=true;},publishState:()=>{state={closing:stopped};}
        });
        const result=close();position={location:{p:'0.9'},progress:0.9};
        expect(close()).toEqual(result);expect(saved).toEqual(result.position);expect(saved.progress).toBe(0.25);expect(state.closing).toBe(true);
    });
    test('busy or hidden geometry never overwrites the last stable Automark', () => {
        const last={location:{p:'0.5'},progress:0.5};let saved=last,closed=false;
        const close=createClosePreparation({capturePosition:()=>({position:last,stable:false}),flushPosition:()=>{throw new Error('unstable flush');},savePosition:()=>{saved=null;},stopOperations:()=>{closed=true;},publishState:()=>{}});
        expect(close().position).toBe(last);expect(saved).toBe(last);expect(closed).toBe(true);
    });
    test('storage failure does not prevent closing a reader or returning its final position', () => {
        let closed=false;const position={location:{p:'0.5'}};
        const close=createClosePreparation({capturePosition:()=>({position,stable:true}),flushPosition:()=>{},savePosition:()=>{throw new Error('QuotaExceededError');},stopOperations:()=>{closed=true;},publishState:()=>{}});
        expect(close()).toEqual({closed:true,position});expect(closed).toBe(true);
    });
});

describe('host navigation mode gating', () => {
    const origin='https://reader.invalid';
    const preset={'use-host-navigation':true,'host-navigation-api':'/api/navigation','host-navigation-paths':['/','/reader/','/books/']};
    test('standalone stays enabled; ordinary embedded stays disabled; managed requires strict true', () => {
        expect(getHostNavigationConfig(preset,origin,false,true)).not.toBeNull();
        for(const managed of [undefined,false,1,'true',{}]) expect(getHostNavigationConfig(preset,origin,true,true,managed)).toBeNull();
        expect(getHostNavigationConfig(preset,origin,true,true,true)).not.toBeNull();
        expect(getHostNavigationConfig(preset,origin,true,false,true)).toBeNull();
    });
    test('managed does not relax URL/path endpoint validation', () => {
        for(const change of [{'host-navigation-api':'//other.invalid/api'},{'host-navigation-paths':['*']},{'use-host-navigation':false}]) expect(getHostNavigationConfig({...preset,...change},origin,true,true,true)).toBeNull();
    });
});
