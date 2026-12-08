// Heart of Bibi — Managed Host protocol (pure functions/constants; no DOM, unit-testable)
//
// Managed Embedded モードにおける信頼された同一 Origin 親ホストとの通信契約。
// 既存の bibi:api:* 契約を再利用しつつ、ハンドシェイクとホストナビゲーション委譲だけを
// 独立したメッセージ型として定義する。Jo の bibi:commands:* はここでは扱わない。

export const MANAGED_HOST_PROTOCOL_VERSION = 1;

// メッセージのシリアライズ上限。通知・要求はいずれも小さく、異常な大きさは攻撃かバグ。
export const MANAGED_HOST_MESSAGE_LIMIT = 64 * 1024;
export const MANAGED_HOST_ID_LIMIT = 128;
export const MANAGED_HOST_IDENTITY_LIMIT = 1024;
export const MANAGED_HOST_INFLIGHT_LIMIT = 16;
export const MANAGED_HOST_COMPLETED_LIMIT = 64;

export const MANAGED_HOST_HELLO = 'bibi:managed-host:hello';
export const MANAGED_HOST_INIT = 'bibi:managed-host:init';
export const MANAGED_HOST_READY = 'bibi:managed-host:ready';
export const MANAGED_HOST_NAVIGATE = 'bibi:managed-host:navigate';
export const MANAGED_HOST_NAVIGATION_RESULT = 'bibi:managed-host:navigation-result';

export const MANAGED_HOST_TYPES = Object.freeze([
    MANAGED_HOST_HELLO,
    MANAGED_HOST_INIT,
    MANAGED_HOST_READY,
    MANAGED_HOST_NAVIGATE,
    MANAGED_HOST_NAVIGATION_RESULT
]);

// ホストが必要とする読者側機能。位置の保存・復元と終了準備は schemaVersion 1 API と同じ契約。
export const MANAGED_HOST_READER_CAPABILITIES = Object.freeze({
    mode: 'managed-embedded',
    embedded: true,
    preservesAudio: true,
    canGetPosition: true,
    canRestorePosition: true,
    canClose: true
});

const failure = (code, message) => Object.assign(new Error(message), { code });
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const isBoundedId = value => typeof value === 'string' && value.length > 0 && value.length <= MANAGED_HOST_ID_LIMIT;
const isIdentityPart = value => typeof value === 'string' && value.length > 0 && value.length <= MANAGED_HOST_IDENTITY_LIMIT;

const canonicalize = (value, depth = 0) => {
    if(depth > 64) throw failure('INVALID_REQUEST', 'The API request is nested too deeply.');
    if(value === null) return 'null';
    if(Array.isArray(value)) return '[' + value.map(entry => canonicalize(entry, depth + 1)).join(',') + ']';
    if(isObject(value)) return '{' + Object.keys(value).sort().map(Key => JSON.stringify(Key) + ':' + canonicalize(value[Key], depth + 1)).join(',') + '}';
    const Primitive = JSON.stringify(value);
    return Primitive === undefined ? 'null' : Primitive;
};

const validateReaderIdentity = identity => {
    if(!isObject(identity) || !isBoundedId(identity.sessionId) || !isIdentityPart(identity.bookKey) || !isIdentityPart(identity.contentHash)) {
        throw failure('INVALID_IDENTITY', 'A bounded reading session and explicit book identity are required.');
    }
    return true;
};

const validateHostIdentity = identity => {
    validateReaderIdentity(identity);
    if(!isBoundedId(identity.hostSessionId)) throw failure('INVALID_IDENTITY', 'A bounded host session is required.');
    return true;
};

const validateEcho = (data, identity) => {
    validateReaderIdentity(identity);
    if(data.sessionId !== identity.sessionId) throw failure('SESSION_MISMATCH', 'The message belongs to a different reader session.');
    if(data.bookKey !== identity.bookKey || data.contentHash !== identity.contentHash) throw failure('IDENTITY_MISMATCH', 'The message belongs to a different book or file revision.');
};

// 確立済みセッションの全メッセージに共通する protocol/host/reader/book 照合。
export const validateEstablishedMessage = (data, identity) => {
    if(!isObject(data)) throw failure('INVALID_MESSAGE', 'The managed host message has an unsupported format.');
    validateHostIdentity(identity);
    if(data.protocolVersion !== MANAGED_HOST_PROTOCOL_VERSION) throw failure('UNSUPPORTED_PROTOCOL_VERSION', 'The host speaks an unsupported managed-host protocol version.');
    if(data.hostSessionId !== identity.hostSessionId || data.sessionId !== identity.sessionId) throw failure('SESSION_MISMATCH', 'The message belongs to a different managed-host session.');
    if(data.bookKey !== identity.bookKey || data.contentHash !== identity.contentHash) throw failure('IDENTITY_MISMATCH', 'The message belongs to a different book or file revision.');
    return true;
};

// host environment は UI ヒントにのみ使い、権限付与には使わない。未知のキーは捨てる。
const sanitizeEnvironment = value => {
    if(value === undefined || value === null) return null;
    if(!isObject(value) || typeof value.standalonePWA !== 'boolean') throw failure('INVALID_MESSAGE', 'The host environment has an unsupported format.');
    return { standalonePWA: value.standalonePWA };
};

const sanitizeCapabilities = value => {
    if(!isObject(value) || typeof value.navigation !== 'boolean') throw failure('INVALID_MESSAGE', 'The host capabilities need a boolean navigation flag.');
    return { navigation: value.navigation };
};

// bibi → host: ハンドシェイク開始。sessionId/bookKey/contentHash は既存 API identity と同一。
export const buildHello = identity => {
    validateReaderIdentity(identity);
    return {
        type: MANAGED_HOST_HELLO,
        protocolVersion: MANAGED_HOST_PROTOCOL_VERSION,
        sessionId: identity.sessionId,
        bookKey: identity.bookKey,
        contentHash: identity.contentHash,
        capabilities: { ...MANAGED_HOST_READER_CAPABILITIES }
    };
};

// host → bibi の init を検証する。受理時は正規化したコピーを返し、不正なら throw。
export const validateInitMessage = (data, identity) => {
    if(!isObject(data) || data.type !== MANAGED_HOST_INIT) throw failure('INVALID_MESSAGE', 'The host init message has an unsupported format.');
    if(data.protocolVersion !== MANAGED_HOST_PROTOCOL_VERSION) throw failure('UNSUPPORTED_PROTOCOL_VERSION', 'The host speaks an unsupported managed-host protocol version.');
    if(!isBoundedId(data.requestId)) throw failure('INVALID_MESSAGE', 'The host init message needs a valid requestId.');
    if(!isBoundedId(data.hostSessionId)) throw failure('INVALID_MESSAGE', 'The host init message needs a valid hostSessionId.');
    validateEcho(data, identity);
    return {
        type: MANAGED_HOST_INIT,
        protocolVersion: MANAGED_HOST_PROTOCOL_VERSION,
        requestId: data.requestId,
        hostSessionId: data.hostSessionId,
        sessionId: data.sessionId,
        bookKey: data.bookKey,
        contentHash: data.contentHash,
        capabilities: sanitizeCapabilities(data.capabilities),
        environment: sanitizeEnvironment(data.environment)
    };
};

// 正規化済み init 同士の同一性。requestId まで同じものだけが duplicate で、
// 同一 hostSession でも新しい requestId を持つ init は状態をリセットしない conflict として扱う。
export const isSameManagedInit = (First, Second) => canonicalize(First) === canonicalize(Second);

// bibi → host: init に対する ready 応答。state は Bibi.API.getState() のスナップショット。
export const buildReady = ({ init, state }) => {
    if(!isObject(init) || init.type !== MANAGED_HOST_INIT) throw failure('INVALID_MESSAGE', 'A validated host init is required.');
    validateHostIdentity(init);
    if(!isBoundedId(init.requestId) || !isObject(state)) throw failure('INVALID_MESSAGE', 'The managed-host ready message needs a requestId and state.');
    return {
        type: MANAGED_HOST_READY,
        protocolVersion: MANAGED_HOST_PROTOCOL_VERSION,
        requestId: init.requestId,
        hostSessionId: init.hostSessionId,
        sessionId: init.sessionId,
        bookKey: init.bookKey,
        contentHash: init.contentHash,
        capabilities: { ...MANAGED_HOST_READER_CAPABILITIES },
        state: JSON.parse(JSON.stringify(state))
    };
};

// bibi → host: 遷移要求。destination は validateHostNavigation 済みの app-local URL、
// targetIdentity は遷移先の書籍 identity (存在する場合)。現在の書籍 identity とは別フィールド。
export const buildNavigate = ({ requestId, identity, kind, destination, targetIdentity, returnTo }) => {
    validateHostIdentity(identity);
    if(!isBoundedId(requestId)) throw failure('INVALID_MESSAGE', 'A bounded nonempty navigation requestId is required.');
    if(!['previous', 'next', 'return'].includes(kind)) throw failure('INVALID_MESSAGE', 'The navigation kind is unsupported.');
    if(typeof destination !== 'string' || !destination) throw failure('INVALID_DESTINATION', 'The navigation destination is invalid.');
    if(typeof returnTo !== 'string' || !returnTo) throw failure('INVALID_DESTINATION', 'The return destination is invalid.');
    let Target = null;
    if(targetIdentity !== null && targetIdentity !== undefined) {
        if(!isObject(targetIdentity) || !isIdentityPart(targetIdentity.bookKey) || !isIdentityPart(targetIdentity.contentHash) || typeof targetIdentity.title !== 'string') {
            throw failure('INVALID_IDENTITY', 'The target book identity is invalid.');
        }
        if(targetIdentity.bookKey === identity.bookKey) throw failure('INVALID_IDENTITY', 'The target book must differ from the current book.');
        Target = { bookKey: targetIdentity.bookKey, contentHash: targetIdentity.contentHash, title: targetIdentity.title };
    }
    const Message = {
        type: MANAGED_HOST_NAVIGATE,
        protocolVersion: MANAGED_HOST_PROTOCOL_VERSION,
        hostSessionId: identity.hostSessionId,
        requestId,
        sessionId: identity.sessionId,
        bookKey: identity.bookKey,
        contentHash: identity.contentHash,
        kind,
        destination: { href: destination },
        targetIdentity: Target,
        returnTo
    };
    if(JSON.stringify(Message).length > MANAGED_HOST_MESSAGE_LIMIT) throw failure('INVALID_MESSAGE', 'The navigation request is too large.');
    return Message;
};

// Managed transport 上の API request。schema/method 本体は M.handleAPIRequest に委ね、
// ここでは transport の version/session/book identity と bounded id だけを確実に検証する。
export const validateAPIRequestMessage = (data, identity) => {
    if(!isObject(data) || data.type !== 'bibi:api:request') throw failure('INVALID_MESSAGE', 'The API request has an unsupported format.');
    validateEstablishedMessage(data, identity);
    if(data.schemaVersion !== 1) throw failure('UNSUPPORTED_SCHEMA', 'Only schemaVersion 1 is supported.');
    if(!isBoundedId(data.requestId)) throw failure('INVALID_REQUEST', 'A bounded nonempty requestId is required.');
    if(typeof data.method !== 'string' || !data.method || data.method.length > MANAGED_HOST_ID_LIMIT) throw failure('INVALID_REQUEST', 'A bounded nonempty method is required.');
    return data;
};

export const sanitizeDiagnosticMessage = (value, fallback) => {
    let Message = typeof value === 'string' && value.trim() ? value.trim() : fallback;
    Message = Message
        .replace(/[a-z][a-z\d+.-]*:\/\/\S+/gi, '[redacted-url]')
        .replace(/\b(cookie|authorization|token)\b\s*[:=]\s*[^\s;]+/gi, '$1: [redacted]');
    Message = Array.from(Message, Char => Char.charCodeAt(0) < 32 || Char.charCodeAt(0) === 127 ? ' ' : Char).join('');
    return Message.length > MANAGED_HOST_IDENTITY_LIMIT ? Message.slice(0, MANAGED_HOST_IDENTITY_LIMIT) : Message;
};

// host → bibi の遷移結果を検証する。requestId の対応付けは呼び出し側で行う。
export const validateNavigationResult = (data, identity) => {
    if(!isObject(data) || data.type !== MANAGED_HOST_NAVIGATION_RESULT) throw failure('INVALID_MESSAGE', 'The navigation result has an unsupported format.');
    validateEstablishedMessage(data, identity);
    if(!isBoundedId(data.requestId)) throw failure('INVALID_MESSAGE', 'The navigation result needs a valid requestId.');
    if(typeof data.accepted !== 'boolean') throw failure('INVALID_MESSAGE', 'The navigation result needs a boolean accepted flag.');
    const result = {
        type: MANAGED_HOST_NAVIGATION_RESULT,
        protocolVersion: MANAGED_HOST_PROTOCOL_VERSION,
        hostSessionId: data.hostSessionId,
        sessionId: data.sessionId,
        bookKey: data.bookKey,
        contentHash: data.contentHash,
        requestId: data.requestId,
        accepted: data.accepted
    };
    if(!result.accepted) {
        result.error = isObject(data.error)
            ? {
                code: isBoundedId(data.error.code) ? data.error.code : 'NAVIGATION_REJECTED',
                message: sanitizeDiagnosticMessage(data.error.message, 'The host rejected the navigation request.')
            }
            : { code: 'NAVIGATION_REJECTED', message: 'The host rejected the navigation request.' };
    }
    return result;
};

// host→bibi 生メッセージの共通検証: 文字列・サイズ・JSON・オブジェクト形状。
// ここで型別検証は行わない (api:request は validateAPIRequestMessage と M.handleAPIRequest が検証する)。
export const parseManagedMessage = raw => {
    if(typeof raw !== 'string') return null;
    if(raw.length > MANAGED_HOST_MESSAGE_LIMIT) return null;
    let data;
    try { data = JSON.parse(raw); } catch { return null; }
    if(!isObject(data) || typeof data.type !== 'string') return null;
    return data;
};

// Established API requestId dedup。同一 requestId で意味的に同一の request は
// pending/completed の同じ応答を返し、別内容は INVALID_REQUEST、過剰な新規要求は BUSY。
export const createAPIRequestDeduper = ({ inflightLimit = MANAGED_HOST_INFLIGHT_LIMIT, completedLimit = MANAGED_HOST_COMPLETED_LIMIT } = {}) => {
    const Inflight = new Map(), Completed = new Map();
    const defaultErrorResponse = (code, message) => ({ ok: false, error: { code, message } });
    const execute = (Request, Executor, ErrorResponse = defaultErrorResponse) => {
        if(!isObject(Request) || !isBoundedId(Request.requestId)) return Promise.resolve(ErrorResponse('INVALID_REQUEST', 'A bounded nonempty requestId is required.'));
        let Key;
        try { Key = canonicalize(Request); } catch { return Promise.resolve(ErrorResponse('INVALID_REQUEST', 'The API request is nested too deeply.')); }
        const RequestId = Request.requestId;
        const Pending = Inflight.get(RequestId);
        if(Pending) {
            if(Pending.key === Key) return Pending.promise;
            return Promise.resolve(ErrorResponse('INVALID_REQUEST', 'The requestId was already used for a different request.'));
        }
        const CompletedEntry = Completed.get(RequestId);
        if(CompletedEntry) {
            if(CompletedEntry.key === Key) {
                Completed.delete(RequestId);
                Completed.set(RequestId, CompletedEntry);
                return Promise.resolve(CompletedEntry.response);
            }
            return Promise.resolve(ErrorResponse('INVALID_REQUEST', 'The requestId was already used for a different request.'));
        }
        if(Inflight.size >= inflightLimit) return Promise.resolve(ErrorResponse('BUSY', 'Too many reader API requests are in flight.'));
        const Tracked = Promise.resolve().then(() => Executor(Request)).then(Response => {
            Inflight.delete(RequestId);
            Completed.set(RequestId, { key: Key, response: Response });
            while(Completed.size > completedLimit) Completed.delete(Completed.keys().next().value);
            return Response;
        }, Error => {
            Inflight.delete(RequestId);
            throw Error;
        });
        Inflight.set(RequestId, { key: Key, promise: Tracked });
        return Tracked;
    };
    return { execute };
};

// prepareClose の順序不変条件だけを DOM から切り離した小さな核:
// capture → (stable なら flush/save) → mutations stop → final state publish。
// 各注入処理は best-effort で、失敗しても終了準備自体は完了させる。
export const createClosePreparation = ({ capturePosition, flushPosition, savePosition, stopOperations, publishState }) => {
    for(const [Name, Operation] of Object.entries({ capturePosition, flushPosition, savePosition, stopOperations, publishState })) {
        if(typeof Operation !== 'function') throw new TypeError(Name + ' must be a function.');
    }
    const attempt = Operation => { try { return Operation(); } catch(Err) { return undefined; } };
    let Finished = false, Result = null;
    return () => {
        if(Finished) return Result;
        Finished = true;
        const Capture = attempt(capturePosition) || {};
        const Position = Capture.position || null;
        Result = { closed: true, position: Position };
        if(Capture.stable === true) {
            attempt(flushPosition);
            attempt(savePosition);
        }
        attempt(stopOperations);
        attempt(publishState);
        return Result;
    };
};
