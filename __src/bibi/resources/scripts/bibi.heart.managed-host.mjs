// Heart of Bibi — Managed Host Bridge (split from bibi.heart.js; peers via shared context, no cycles)
//
// 信頼された同一 Origin 親ホスト (Dantalian 等) との Managed Embedded 通信。
// Jo の M.judge/M.post/M.receive には触れず、独立した検証・送受信を行う。
// 扱うのは bibi:managed-host:* と bibi:api:request だけで、bibi:commands:* は無条件に捨てる。

import { Bibi, O, S, E, M, P } from './bibi.heart.context.mjs';
import {
    MANAGED_HOST_PROTOCOL_VERSION,
    MANAGED_HOST_MESSAGE_LIMIT,
    MANAGED_HOST_INIT,
    MANAGED_HOST_NAVIGATION_RESULT,
    MANAGED_HOST_INFLIGHT_LIMIT,
    MANAGED_HOST_COMPLETED_LIMIT,
    buildHello,
    buildReady,
    buildNavigate,
    validateInitMessage,
    validateAPIRequestMessage,
    validateNavigationResult,
    isSameManagedInit,
    parseManagedMessage,
    createAPIRequestDeduper
} from './bibi.heart.managed-host.protocol.mjs';

const HANDSHAKE_TIMEOUT = 30000;
const HELLO_RETRY_DELAYS = [1000, 2000, 3000, 5000, 5000, 5000]; // 0, 1, 3, 6, 11, 16, 21 秒。30 秒の期限を超えて再送しない。
const NAVIGATION_RESULT_TIMEOUT = 10000;
const NotificationTypes = ['bibi:state-changed', 'bibi:host-navigation-changed', 'bibi:position-changed'];

let Candidate = false, Connected = false, Host = null, Closing = false, HandshakeFinished = false, HandshakeError = null, AcceptedInit = null;
let HelloTimer = null, HandshakeTimer = null, Listener = null;
let ResolveReady = null;
const ReadyPromise = new Promise(resolve => { ResolveReady = resolve; });
const PendingNavigation = new Map();
let NavigationLocked = false;
const Buffered = { 'bibi:state-changed': null, 'bibi:position-changed': null, 'bibi:host-navigation-changed': null };
const LastForwarded = { 'bibi:state-changed': '', 'bibi:position-changed': '', 'bibi:host-navigation-changed': '' };
const APIDeduper = createAPIRequestDeduper({ inflightLimit: MANAGED_HOST_INFLIGHT_LIMIT, completedLimit: MANAGED_HOST_COMPLETED_LIMIT });

const failure = (code, message) => Object.assign(new Error(message), { code });
const validIdentityPart = value => typeof value === 'string' && value.length > 0 && value.length <= 1024;
const featureEnabled = () => P['use-managed-host'] === true && Bibi.PresetTrusted === true;
const secureHTTP = () => /^https?:$/.test(location.protocol);
const explicitBookIdentity = () => validIdentityPart(S['book-key']) && validIdentityPart(S['content-hash']);

// 読書セッション identity は常に api.mjs と同じ規則で組み立てる。
const readerIdentity = () => {
    const State = Bibi.API.getState();
    return { schemaVersion: 1, sessionId: State.sessionId, bookKey: State.bookKey, contentHash: State.contentHash };
};
const sessionIdentity = () => ({ ...readerIdentity(), hostSessionId: Host?.hostSessionId || '' });

const post = Message => {
    if(!Candidate) return false;
    const Serialized = typeof Message === 'string' ? Message : JSON.stringify(Message);
    if(Serialized.length > MANAGED_HOST_MESSAGE_LIMIT) return false;
    try {
        // 同一 Origin 必須のモードなので targetOrigin は自 Origin に固定する。'*' は使わない。
        window.parent.postMessage(Serialized, location.origin);
        return true;
    } catch(Err) { return false; }
};

const establishedEnvelope = Message => ({ ...Message, protocolVersion: MANAGED_HOST_PROTOCOL_VERSION, hostSessionId: Host.hostSessionId });

const notificationMatchesReader = Detail => {
    if(!Detail || typeof Detail !== 'object' || Array.isArray(Detail) || !NotificationTypes.includes(Detail.type)) return false;
    const Identity = readerIdentity();
    return Detail.schemaVersion === 1 && Detail.sessionId === Identity.sessionId && Detail.bookKey === Identity.bookKey && Detail.contentHash === Identity.contentHash;
};

const sendNotification = Detail => {
    if(!Connected || !Host || !notificationMatchesReader(Detail)) return false;
    const Envelope = establishedEnvelope(Detail), Type = Envelope.type, Signature = JSON.stringify(Envelope);
    if(LastForwarded[Type] === Signature) return false;
    if(!post(Envelope)) return false;
    LastForwarded[Type] = Signature;
    return true;
};

const forwardNotification = Detail => {
    if(!Candidate || !notificationMatchesReader(Detail)) return;
    if(Connected) sendNotification(Detail);
    else if(!HandshakeFinished) Buffered[Detail.type] = Detail;
};

const currentStateNotification = () => ({ ...readerIdentity(), type: 'bibi:state-changed', state: Bibi.API.getState() });

const flushBuffered = () => {
    // state は接続時点の API スナップショットが常に最新。接続前に貯まった古い state は送らない。
    sendNotification(currentStateNotification());
    Buffered['bibi:state-changed'] = null;
    for(const Type of ['bibi:host-navigation-changed', 'bibi:position-changed']) {
        const Envelope = Buffered[Type];
        if(Envelope) sendNotification(Envelope);
        Buffered[Type] = null;
    }
};

const resolveReady = ok => {
    if(ResolveReady) { ResolveReady(ok); ResolveReady = null; }
};

const clearHandshakeTimers = () => {
    clearTimeout(HandshakeTimer); HandshakeTimer = null;
    clearTimeout(HelloTimer); HelloTimer = null;
};

const stopListening = () => {
    if(Listener) window.removeEventListener('message', Listener, false);
    Listener = null;
};

const failHandshake = ErrorState => {
    if(HandshakeFinished) return;
    HandshakeFinished = true;
    HandshakeError = ErrorState || null;
    clearHandshakeTimers();
    stopListening();
    resolveReady(false);
};

const sendReady = Init => {
    try { return post(buildReady({ init: Init, state: Bibi.API.getState() })); }
    catch(Err) { return false; }
};

const completeHandshake = Init => {
    Host = { hostSessionId: Init.hostSessionId, capabilities: Init.capabilities, environment: Init.environment };
    AcceptedInit = Init;
    Connected = true;
    if(!sendReady(Init)) {
        Connected = false;
        Host = AcceptedInit = null;
        failHandshake({ code: 'TRANSPORT_FAILED', message: 'The managed-host ready message could not be sent.' });
        return;
    }
    HandshakeFinished = true;
    HandshakeError = null;
    clearHandshakeTimers();
    resolveReady(true);
    flushBuffered();
    E.dispatch('bibi:connected-managed-host', getState());
};

const sendHello = (RetryIndex = 0) => {
    if(Connected || HandshakeFinished || Closing || !Candidate) return;
    try { post(buildHello(readerIdentity())); } catch(Err) { failHandshake({ code: 'INVALID_IDENTITY', message: 'The reader identity is not valid for a managed session.' }); return; }
    if(RetryIndex < HELLO_RETRY_DELAYS.length) {
        clearTimeout(HelloTimer);
        HelloTimer = setTimeout(() => sendHello(RetryIndex + 1), HELLO_RETRY_DELAYS[RetryIndex]);
    }
};

const failPendingNavigation = (code, message) => {
    for(const [, Pending] of PendingNavigation) {
        clearTimeout(Pending.Timer);
        Pending.reject(failure(code, message));
    }
    PendingNavigation.clear();
};

const receiveInit = Data => {
    if(!Candidate || Closing) return;
    if(Connected) {
        let Duplicate = null;
        try { Duplicate = validateInitMessage(Data, readerIdentity()); } catch(Err) { return; }
        // 同一 init の再送には ready を再応答するだけで、接続状態・保留要求・通知 dedup はリセットしない。
        if(AcceptedInit && isSameManagedInit(AcceptedInit, Duplicate)) sendReady(AcceptedInit);
        return;
    }
    if(HandshakeFinished) return; // 期限切れ後の late init は接続させない
    let Init;
    try { Init = validateInitMessage(Data, readerIdentity()); } catch(Err) { return; }
    completeHandshake(Init);
};

const apiErrorResponse = (RequestId, Code, Message) => establishedEnvelope({
    type: 'bibi:api:response',
    ...readerIdentity(),
    requestId: RequestId,
    ok: false,
    error: { code: Code || 'REQUEST_FAILED', message: Message || 'The reader request failed.' }
});

const receiveAPIRequest = Data => {
    let Request;
    try { Request = validateAPIRequestMessage(Data, sessionIdentity()); }
    catch(Error) {
        if(typeof Data.requestId === 'string' && Data.requestId.length > 0 && Data.requestId.length <= 128) post(apiErrorResponse(Data.requestId, Error?.code, Error?.message));
        return;
    }
    if(!M.handleAPIRequest) {
        post(apiErrorResponse(Request.requestId, 'REQUEST_FAILED', 'The reader API is unavailable.'));
        return;
    }
    const Execute = async Request => establishedEnvelope(await M.handleAPIRequest(Request));
    const ErrorResponse = (Code, Message) => apiErrorResponse(Request.requestId, Code, Message);
    APIDeduper.execute(Request, Execute, ErrorResponse)
        .then(Response => { post(Response); })
        .catch(() => { post(apiErrorResponse(Request.requestId, 'REQUEST_FAILED', 'The reader request failed.')); });
};

const receiveNavigationResult = Data => {
    let Result;
    try { Result = validateNavigationResult(Data, sessionIdentity()); } catch(Err) { return; }
    const Pending = PendingNavigation.get(Result.requestId);
    if(!Pending) return; // 未知・期限切れ・重複の応答は現在の遷移を決済しない
    PendingNavigation.delete(Result.requestId);
    clearTimeout(Pending.Timer);
    if(Result.accepted) {
        // accepted の single-flight は iframe 破棄まで解放しない。3 秒などの任意時間で再開させない。
        Pending.resolve(Result);
    } else {
        NavigationLocked = false;
        Pending.reject(failure(Result.error.code || 'NAVIGATION_REJECTED', Result.error.message || 'The host rejected the navigation request.'));
    }
};

const receive = Eve => {
    if(!Eve || Eve.source !== window.parent || Eve.origin !== location.origin || !secureHTTP()) return;
    const Data = parseManagedMessage(Eve.data);
    if(!Data) return;
    if(Data.type === MANAGED_HOST_INIT) { receiveInit(Data); return; }
    if(!Connected || !Host) return; // ハンドシェイク完了前の要求・通知は全て捨てる
    if(Data.type === 'bibi:api:request') { receiveAPIRequest(Data); return; }
    if(Data.type === MANAGED_HOST_NAVIGATION_RESULT) { receiveNavigationResult(Data); return; }
    // bibi:commands:* を含むその他のメッセージは Managed Embedded では処理しない
};

// host-navigation は kind・検証済み destination・遷移先 identity だけを渡し、
// requestId・プロトコル・現在の読書セッション identity はここで付与する。
const navigate = Payload => {
    if(!Connected || !Host) return Promise.reject(failure('HOST_NOT_CONNECTED', 'The managed host is not connected.'));
    if(Closing) return Promise.reject(failure('READER_DISPOSED', 'The reader is closing.'));
    if(Host.capabilities.navigation !== true) return Promise.reject(failure('HOST_NAVIGATION_DISABLED', 'The host did not enable navigation.'));
    if(NavigationLocked) return Promise.reject(failure('BUSY', 'A managed host navigation is already in progress.'));
    if(!Payload || typeof Payload !== 'object' || Array.isArray(Payload)) return Promise.reject(failure('INVALID_MESSAGE', 'The navigation payload is invalid.'));
    const RequestId = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), Byte => Byte.toString(16).padStart(2, '0')).join('');
    let Message;
    try {
        Message = buildNavigate({
            requestId: RequestId,
            identity: sessionIdentity(),
            kind: Payload.kind,
            destination: Payload.destination,
            targetIdentity: Payload.targetIdentity,
            returnTo: Payload.returnTo
        });
    } catch(Error) { return Promise.reject(Error); }
    NavigationLocked = true;
    return new Promise((resolve, reject) => {
        const Timer = setTimeout(() => {
            if(!PendingNavigation.delete(RequestId)) return;
            NavigationLocked = false;
            reject(failure('NAVIGATION_TIMEOUT', 'The host did not answer the navigation request in time.'));
        }, NAVIGATION_RESULT_TIMEOUT);
        PendingNavigation.set(RequestId, { resolve, reject, Timer });
        if(!post(Message)) {
            clearTimeout(Timer);
            PendingNavigation.delete(RequestId);
            NavigationLocked = false;
            reject(failure('TRANSPORT_FAILED', 'The navigation request could not be sent.'));
        }
    });
};

const getState = () => ({
    enabled: featureEnabled(),
    candidate: Candidate,
    connected: Connected,
    closing: Closing,
    error: HandshakeError ? { ...HandshakeError } : null,
    protocolVersion: MANAGED_HOST_PROTOCOL_VERSION,
    hostSessionId: Host?.hostSessionId || null,
    environment: Host?.environment ? { ...Host.environment } : null,
    capabilities: Host?.capabilities ? { ...Host.capabilities } : null
});

const close = () => {
    // prepareClose: 新規の遷移要求を止め、未回答の遷移とハンドシェイクをキャンセルする。
    // 接続済みでも receiver は残し、終了中の read-only API と prepareClose 再送には応答できるようにする。
    if(Closing) return;
    Closing = true;
    clearHandshakeTimers();
    if(!Connected) {
        HandshakeFinished = true;
        stopListening();
        resolveReady(false);
    }
    failPendingNavigation('READER_DISPOSED', 'The reader is closing.');
    if(typeof E.dispatch === 'function') E.dispatch('bibi:closing-managed-host', getState());
};

const start = () => {
    if(Closing || HandshakeFinished || Listener) return;
    Candidate = !!(featureEnabled() && O.Embedded === 1 && !O.JoBucket && explicitBookIdentity() && secureHTTP());
    if(!Candidate) {
        HandshakeFinished = true;
        resolveReady(false);
        return;
    }
    Listener = receive;
    window.addEventListener('message', Listener, false);
    sendHello();
    HandshakeTimer = setTimeout(() => {
        if(!Connected) failHandshake({ code: 'HOST_HANDSHAKE_TIMEOUT', message: 'The managed host did not answer in time.' });
    }, HANDSHAKE_TIMEOUT);
};

// 書籍ロードと並行してハンドシェイクを始めるため、initialized (settings 確定直後) で起動する。
document.addEventListener('bibi:initialized', start);

// api.mjs が publish する document CustomEvent を初期から監視し、接続前は最新だけを保持、
// 接続後は即時転送する。state は接続時に API から取り直すため、古い state 通知は流さない。
for(const Type of NotificationTypes) {
    document.addEventListener(Type, Eve => forwardNotification(Eve.detail));
}

Bibi.ManagedHost = Object.freeze({
    Ready: ReadyPromise,
    getState,
    navigate,
    close
});
