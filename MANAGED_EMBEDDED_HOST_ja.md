# Managed Embedded：ホスト接続仕様（Bibi 2.4.2）

## 1. 目的・責任の境界

Bibi を同一 Origin の信頼された SPA 内の独立した iframe として起動する。読書開始・巻間移動・終了は親 document を置き換えず、親の HTMLAudioElement / AudioContext / MediaSession / 再生キューを操作しない。

Bibi 側は既存の描画・位置 API・ストレージ・遅延ロードを再利用する。Dantalian 側の Managed Embedded Adapter、書籍情報の解決、Router、ReaderController、永続 AudioRuntime はホスト側の責任であり、この変更には含まない。

`preservesAudio: true` は「ホスト document と音声ランタイムを破棄しない」という設計上の能力。OS による中断、ユーザーが明示再生した書籍内メディアとの競合、画面ロック中の JavaScript 実行を保証するものではない。

## 2. モードと有効化条件

| モード | 条件・挙動 |
| --- | --- |
| Standalone | トップレベル。既存の API・保存・`location.replace()` によるホストナビゲーションを維持。 |
| Embedded / Jo | 一般 iframe または Jo。既存の制限と Jo 通信を維持。ホスト専用ナビゲーションは無効。 |
| Managed Embedded | 以下の全条件を満たし、ホストとのハンドシェイクが完了した同一 Origin iframe。 |

Managed 候補の条件：

- ホスト HTML が固定した trusted preset で **`use-managed-host: true`** を設定する。既定は無効。
- Bibi と直接の親 Window が同一 Origin の HTTP(S)。cross-origin / opaque Origin は対象外。
- `book-key` と `content-hash` を明示し、Jo の `parent-bibi-index` / Bucket を使用しない。
- 正しいプロトコル・読書 identity・ホストセッションで init が検証される。

query/hash、書籍メタデータ、localStorage、任意の postMessage、iframe であることだけでは有効化できない。`O.Embedded` は従来のまま。Jo と Managed の通信経路を同じ要求の実行に併用しない。

### trusted preset

ホストが管理する HTML の `bibi-script` に `data-bibi-preset="dantalian"` を固定するか、ホスト管理の `bibi-preset` script を配置する。`?preset=dantalian` による選択だけでは trusted にならない。

```javascript
Bibi.preset({
    'use-managed-host': true,
    'use-host-navigation': true,
    'host-navigation-api': '/api/reader-navigation',
    'host-navigation-paths': ['/', '/books/', '/edit/', '/reader/'],
    'extract-if-necessary': ['*'],
    'accept-pdf': 'yes',
    'autostart': 'yes',
    'autostart-embedded': 'yes',
    'start-embedded-in-new-window': 'no',
    'resume-from-last-position': 'yes',
    'keep-settings': 'yes',
    'use-menubar': 'yes',
    'use-keys': 'yes',
    'use-arrows': 'yes',
    'use-slider': 'yes',
    'flipper-width': 1 / 3,
    'recognize-repeated-taps-separately': true,
    'allow-scripts-in-content': false
});
```

`use-managed-host` と `use-host-navigation` は独立した preset-only の boolean。位置 API のみを使うホストは後者を無効にできる。同じ preset を Standalone でも使える。Dantalian の既存 `reader-preferences-bibi.js`、`epub-cache-bibi.js`、認証付き取得等の extensions は引き続きホストの preset に含める。

## 3. iframe の起動・配信・CSP

ホストが書籍情報を解決し、従来と同じパラメータで Bibi URL を構築する。

```text
book=<取得先URL>
book-key=<安定した書籍identity>
content-hash=<ファイル版identity>
storage-namespace=<既存namespace>
storage-user=<既存user>
host-return-to=<検証済みの戻り先>
edge=head|foot（明示的に境界から開く場合のみ）
```

`/reader/?book=...&file=...&from=...`、`/reader/?narou=...`、`entry=start|end` の解決はホスト側。`entry=start` は `edge=head`、`entry=end` は `edge=foot` へ変換し、通常起動では `edge` を付けず Automark を利用する。Bibi は Dantalian の ID/DB/ルーティングを解釈しない。

ホストは iframe に `title` と実寸の width/height を与える。Bibi を起動する前に message receiver を設置する。通常は sandbox を追加する必要はない。sandbox を使う場合は Bibi の script と同一 Origin を維持する必要がある。`allow-scripts allow-same-origin` は同一 Origin の悪意あるスクリプトに対する完全な隔離ではない。

- 親 CSP の `frame-src` に `'self'`、本文 iframe 等に必要な `blob:` を許可する。
- Bibi 配信側の `frame-ancestors 'self'` / `X-Frame-Options: SAMEORIGIN` はこの用途と両立する。
- ZIP/PDF の `worker-src 'self' blob:`、PDF/WASM、画像・フォント・取得先の既存許可を維持する。
- 認証 Cookie、CORS、Range、外部ストレージへのリダイレクトは既存の取得契約を維持する。通信メッセージへ Cookie/トークンを載せない。
- Dantalian の `src/http_security.rs` では確認時点で `frame-src 'self' blob:` / `frame-ancestors 'self'` / SAMEORIGIN を設定済み。Worker 配信側の実際のヘッダーもホスト担当が確認すること。

## 4. ハンドシェイクとセッション

通信は **JSON.stringify した文字列**。Managed プロトコル `protocolVersion: 1` と既存 API の `schemaVersion: 1` は別のバージョン。

```text
ホスト：receiver 設置 → iframe 生成・src 設定
Bibi：trusted preset と埋め込み条件を検証
Bibi → host：bibi:managed-host:hello
host → Bibi：bibi:managed-host:init（hello の identity を echo）
Bibi → host：bibi:managed-host:ready（通信確立の確認）
Bibi → host：既存 state/position 通知
ホスト：state.operable を待って操作開始
```

init は書籍の読込完了を待たず、hello を受信したら直ちに返す。ready は通信確立の確認であり、読書可能の意味ではない。`state.status === 'ready'` と `state.operable === true` を区別する。読込エラーは既存の `state.status === 'error'` / `state.error` で扱う。

### hello（Bibi → host）

```javascript
{
    type: 'bibi:managed-host:hello',
    protocolVersion: 1,
    sessionId: '<Bibi読書セッション>',
    bookKey: 'book:2',
    contentHash: '<現在のファイル版>',
    capabilities: {
        mode: 'managed-embedded', embedded: true, preservesAudio: true,
        canClose: true, canGetPosition: true, canRestorePosition: true
    }
}
```

### init（host → Bibi）

```javascript
{
    type: 'bibi:managed-host:init',
    protocolVersion: 1,
    requestId: '<init要求ID>',
    sessionId: '<helloのsessionId>',
    bookKey: 'book:2',
    contentHash: '<helloのcontentHash>',
    hostSessionId: '<ホストのReaderControllerセッションを識別する値>',
    capabilities: { navigation: true, close: true },
    environment: { standalonePWA: true }
}
```

`hostSessionId`、Bibi `sessionId`、Jo Bucket、ホストの ReaderController descriptor は別概念。ホストは descriptor と hostSessionId の対応を保持する。環境ヒントは入力/UI のためだけに使い、権限を付与しない。

ready は init の `requestId` と両セッション・identity・capabilities・既存 `state` を含む。ホストは ready も独立検証する。hello は固定期限内の有限回数だけ再告知され、30 秒以内に有効な init が届かない場合は `HOST_HANDSHAKE_TIMEOUT`。ホスト側クライアントの起動可能待ち期限は既定 120 秒（`options.openTimeout` で変更可能）。遅延 init で期限切れセッションを復活させない。失敗時は現在の iframe 内の読書を維持し、ホスト機能を無効にする。勝手なリロード・親画面への遷移は行わない。

同じ init の重複はセッションをリセットしない。違う hostSessionId / 読書セッション / identity の init を既存接続へ割り込ませない。

## 5. 全メッセージ共通の検証

- `event.origin === location.origin`、`event.source ===` 管理中の直接の親／該当 iframe Window を双方で検証する。
- オブジェクト形状・型・プロトコル・ID・許可された操作を検証する。配列や不正 JSON は拒否する。
- 上限はシリアライズされた文字列 **65,536 UTF-16 code units**。request/session ID は 128 文字以内、book identity は各 1,024 文字以内。
- 接続後のメッセージには `protocolVersion`、`hostSessionId`、Bibi `sessionId`、`bookKey`、`contentHash` を付与する。
- `postMessage(message, location.origin)` のように具体的な Origin を指定する。`'*'` を使わない。
- Managed 経路では `bibi:commands:*` を実行しない。EPUB 本文の script/sanitizer/CSP 制約を緩和しない。
- 古い iframe からの通知は、payload のセッションだけでなく **Window source も** 検証して捨てる。iframe 再生成前の API promise とイベント購読を破棄する。
- 診断ログには署名付き取得 URL、認証情報、本文を出さない。同一 Origin は同一 Origin の XSS に対する安全境界ではない。

## 6. 既存 Bibi.API の再利用

次の既存メソッドと schemaVersion 1 の結果を利用する。

| method | 内容 |
| --- | --- |
| getState | status / operable / initialRestore / error / identity。`closing` を追加。 |
| getPosition | location / CFI / progress / progressBasis / atEnd / layout。独自の位置計算はしない。 |
| restorePosition | `params: { location, identity: { bookKey, contentHash } }`。異なる書籍／版の復元は拒否。 |
| getHostNavigationState | enabled / loading / navigating / visibleBoundary / error。 |
| refreshHostNavigation | 現在の書籍 identity で既存ナビ API を再取得。 |
| prepareClose | 新規追加。終了準備と最終位置の best-effort 取得。 |

```javascript
{
    type: 'bibi:api:request', schemaVersion: 1,
    protocolVersion: 1, hostSessionId: '<確立したhostSessionId>',
    requestId: '<要求ごとに一意>', sessionId: '<確立したBibi sessionId>',
    bookKey: 'book:2', contentHash: '<現在のファイル版>',
    method: 'restorePosition',
    params: { location: saved.location, identity: { bookKey: 'book:2', contentHash: '<現在のファイル版>' } }
}
```

応答は既存の `bibi:api:response` の `ok: true, result` または `ok: false, error: {code,message}`。Managed transport のフィールドを追加する以外、既存の結果の意味は変えない。Jo の `getState` 初回取得に使う `sessionId: null` は維持するが、Managed は hello/ready のセッションを必須にする。

同じ requestId・同じ内容の再送は同じ結果を返し、位置復元を二重実行しない。同じ ID を別要求に再利用すると `INVALID_REQUEST`。再送キャッシュと実行中要求数には上限があるため、ホストは完了済み要求を無期限に再送せず、新しい操作には新しい ID を使う。

### 通知

`bibi:state-changed`、`bibi:position-changed`、`bibi:host-navigation-changed` をそのまま利用する。既存の変更検出・重複抑制を維持し、通信確立時に現在の状態を取得可能にする。位置通知の直後に状態を毎回ポーリングする必要はない。

`NOT_READY`、`BUSY`、`LOAD_FAILED`、`INVALID_IDENTITY`、`IDENTITY_MISMATCH` 等は既存契約を優先する。ホストは BUSY の間に復元要求を連打せず、次の operable 通知を待つ。

## 7. ホストナビゲーション

既存の [シリーズ間ナビゲーション仕様](HOST_SERIES_NAVIGATION_ja.md) の境界判定・案内ページ・追加操作・単一実行制御を維持する。案内ページは本文ページ/CFI/進捗/Automark に含めない。

Standalone は検証済み URL に `location.replace()`。Managed は trusted preset に加えて接続完了とホストの `capabilities.navigation === true` が必要で、以下をホストへ送る。一般 Embedded には有効化しない。

```javascript
{
    type: 'bibi:managed-host:navigate', protocolVersion: 1,
    hostSessionId: '<ホストセッション>', requestId: '<遷移要求ID>',
    sessionId: '<現在のBibi読書セッション>',
    bookKey: 'book:2', contentHash: '<現在のファイル版>',
    kind: 'next', // previous | next | return
    destination: { href: '/reader/?book=3&entry=start&from=%2Fbooks%2F' },
    targetIdentity: { bookKey: 'book:3', contentHash: '<遷移先の版>', title: '第3巻' },
    returnTo: '/books/'
}
```

現在と遷移先の identity は別フィールド。隣接巻がなく戻り先へ進む場合や明示的な `return` では `targetIdentity: null`。Bibi は操作直前に `/api/reader-navigation` を再取得し、現在 identity・隣接巻状態・同一 Origin・許可パスを再検証する。

ホストも独立して送信元、現セッション、現在 identity、destination の許可パス、遷移先書籍の利用可否とファイル版を再検証する。ホストが SPA の履歴更新・次の書籍解決・旧 iframe 破棄・新 iframe 生成を担当する。

```javascript
{
    type: 'bibi:managed-host:navigation-result', protocolVersion: 1,
    hostSessionId: '<ホストセッション>', sessionId: '<要求元Bibiセッション>',
    bookKey: 'book:2', contentHash: '<現在のファイル版>',
    requestId: '<受信した遷移要求ID>', accepted: false,
    error: { code: 'NAVIGATION_REJECTED', message: '移動を受け付けられませんでした。' }
}
```

- 拒否・10 秒の応答タイムアウトでは現在の本を保ち、エラーを表示して再操作を可能にする。
- 受理後は旧 iframe を破棄するまで新しい遷移要求を受け付けない。数秒後の自動アンロックで二重遷移を起こさない。
- ホストが即座に旧 iframe を破棄する場合、旧 iframe への応答配送を完了条件にしない。
- **要求受付**と**新しい書籍の操作可能化**は別。新しいセッションの ready/state で後者を確認する。
- Bibi は parent/top location、`target="_top"`、親 DOM、Dantalian Router を操作しない。一般の外部本文リンクも親 document を置き換えない。

## 8. 終了・永続化・非同期競合

`prepareClose` は冪等で `{ closed: true, position: <既存位置|null> }` を返す。安定した位置を可能な範囲で保存・通知し、新規復元・ナビ取得/遷移・入力・再組版等を停止する。組版中／読込途中では破損した一時座標を保存せず、取得可能な最後の安定位置を利用する。`getState().closing === true`、`operable === false` になり、読取と再度の prepareClose は可能。

ホストは例として **2 秒の close deadline** を設け、応答・失敗・タイムアウトのいずれでも最後に client.dispose() と iframe.remove() を行う。close が無期限にアプリを拘束してはならない。強制破棄時の最終位置保存は保証できない。

Automark は読書中にも保存され、unload だけに依存しない。Biscuit、namespace/user/bookKey/contentHash による分離、narou.rs と通常書籍の identity 分離、書籍別設定を維持する。同じ Origin/namespace/user/identity で同じブラウザストレージが使える場合は Standalone と Managed で位置・設定を共有する。プライベートモード、iframe に対するストレージ制約、ブラウザのデータ消去・分離では共有できない場合がある。

iframe の破棄が DOM・Canvas・本文 iframe・Worker 等の最終解放境界。Bibi の任意回数の同一 document 再初期化は提供しない。既存の画像/PDF の遅延ロードと eviction を維持し、複数冊を無条件に同時展開しない。

### ホストのライフサイクル契約

- open ごとに新しい client/iframe を作る。購読と Window 参照はそのセッションだけに結び付ける。
- open(A) → open(B)、open → close の競合はホストの generation で制御する。古い open の完了が新しい画面を上書きしないようにする。
- close/dispose は冪等。旧 close の finally が新しい iframe を削除しないよう対象インスタンスを固定する。
- iframe reload は新しい Bibi sessionId。古い client を再利用せず破棄して接続を作り直す。古い response を新規 request の応答として扱わない。
- ReaderController の registerAdapter() は利用できるが、現在の Controller の非同期 open/close 競合・同一 adapter 連続起動はホスト担当が追加検証する。

## 9. 表示領域・iPad PWA・音声

レイアウト基準は **Bibi 自身の iframe viewport**。親 window や EPUB 本文 iframe の矩形と混同しない。ホストはヘッダー・ミニプレイヤー・集中モード・回転・Split View・Stage Manager の変化を iframe の実寸へ反映する。Bibi は既存の window resize / visualViewport / orientation と再組版を利用し、位置を可能な範囲で保持する。0 サイズでの再組版を避け、再表示後に処理する。表示変更のたびに書籍を再ロードする必要はない。

埋め込み時の Bibi safe-area は 0。親ホストが safe-area とプレイヤー分の余白を取り、二重に足さない。

iPadOS + WebKit + paged の既存 click / pointerup 座標対策を維持する。親が standalone PWA の場合は検証済み init の `environment.standalonePWA: true` も判定に使える。通常 Safari、desktop、scroll view へ無条件に拡張しない。本文リンク・文字選択・縦横書き・RTL/LTR・見開きの既存機構を使い、透明な操作レイヤーや二重の座標補正を追加しない。

Managed 候補では Lamp の NoSleep を起動せず、隠し動画による親音声セッションの奪取を避ける。画面スリープ防止が必要ならホストがネイティブ Screen Wake Lock 等の方針を決める。画面のスリープ防止とバックグラウンド音声の保証は別問題。書籍内の音声・動画の明示再生機能は削除しないが、その再生による OS 音声競合はあり得る。

## 10. 配布ホストクライアントと ReaderAdapter 接続

配布物の **`bibi/and/managed-host.mjs`** は同一 Origin ホスト用の ES module。テスト用ホストもこのクライアントを直接使用する。

```javascript
import { ManagedBibiHost } from '/vendor/bibi/and/managed-host.mjs';

const frame = document.createElement('iframe');
frame.title = '電子書籍リーダー';
container.append(frame);
const client = new ManagedBibiHost(frame, {
    navigationPaths: ['/', '/books/', '/edit/', '/reader/'],
    environment: { standalonePWA: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches },
    onNavigate: acceptReaderNavigation
});
client.subscribe('bibi:position-changed', message => saveLocalPosition(message.bookKey, message.contentHash, message.position));
await client.open(resolvedBibiUrl, { bookKey, contentHash });
const position = await client.getPosition();
await client.restorePosition(position.location);
```

`resolvedBibiUrl` はホスト既存の書籍解決処理が返す URL。`acceptReaderNavigation` は上記の再検証を行い、受理した場合だけ true を返すホスト関数。クライアントは同一 Origin/path を検証するが、カタログ上の書籍・権限までは知り得ない。callback が旧 iframe を同期的に破棄することも許容する。

クライアントはホストの受理処理にも **8 秒** の期限を設ける（Bibi 側は 10 秒）。`onNavigate(message, { signal, isCurrent })` の第2引数でキャンセルと現セッションを確認できる。非同期の書籍照会には signal を渡し、**Router/履歴/iframe を変更する直前に isCurrent() を再確認**する。close・reload・期限切れ後に古い callback が画面を変更してはならない。受理済みのロックと、受理処理が未完了／失敗のロックを区別する。

Dantalian の ReaderAdapter との接続例（依存を注入し、Dantalian 本体を書き換えない）：

```javascript
import { ReaderAdapter } from './adapter.js';
import { ManagedBibiHost } from '/vendor/bibi/and/managed-host.mjs';

export class ManagedEmbeddedBibiAdapter extends ReaderAdapter {
    constructor({ mount, resolveBook, acceptNavigation, ...options }) {
        super(options);
        this.mount = mount;
        this.resolveBook = resolveBook;
        this.acceptNavigation = acceptNavigation;
        this.generation = 0;
        this.client = null;
    }
    get capabilities() {
        return { mode: 'managed-embedded', embedded: true, preservesAudio: true,
            canClose: true, canGetPosition: true, canRestorePosition: true };
    }
    async open(request) {
        const generation = ++this.generation;
        const old = this.client;
        if(old) { old.dispose(); old.frame.remove(); }
        this.client = null;
        const launch = await this.resolveBook(request);
        if(generation !== this.generation) throw new Error('Reader open was superseded.');
        const frame = document.createElement('iframe');
        frame.title = 'Bibi';
        this.mount.append(frame);
        const client = this.client = new ManagedBibiHost(frame, {
            navigationPaths: ['/', '/books/', '/edit/', '/reader/'],
            onNavigate: (message, transaction) => {
                if(generation !== this.generation || !transaction.isCurrent()) return false;
                return this.acceptNavigation(message, transaction);
            }
        });
        try { await client.open(launch.url, launch.identity); }
        catch(error) { client.dispose(); frame.remove(); if(this.client === client) this.client = null; throw error; }
        if(generation !== this.generation) { client.dispose(); frame.remove(); throw new Error('Reader open was superseded.'); }
        return this.getState();
    }
    getState() {
        const reader = this.client?.getState() || null;
        const status = !this.client ? 'closed' : reader?.status === 'ready' ? 'open' : reader?.status === 'error' ? 'error' : 'opening';
        return { mode: 'managed-embedded', status, capabilities: this.capabilities, reader };
    }
    getPosition() { return this.client.getPosition(); }
    restorePosition(location) { return this.client.restorePosition(location); }
    async close() {
        ++this.generation;
        const client = this.client;
        if(!client) return false;
        this.client = null;
        let timer;
        try {
            await Promise.race([client.prepareClose(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Reader close timed out.')), 2000); })]);
            return true;
        } finally { clearTimeout(timer); client.dispose(); client.frame.remove(); }
    }
    dispose() {
        ++this.generation;
        this.client?.dispose(); this.client?.frame.remove(); this.client = null;
        super.dispose();
    }
}
```

`resolveBook(request)` は現在のランチャーが担当する認証・取得 URL・identity・edge の構築を再利用して `{ url, identity: {bookKey,contentHash} }` を返す。`acceptNavigation` はホスト Router/ReaderController のトランザクションとして実装し、Bibi の内部 R/I 等を操作しない。登録は既存の `controller.registerAdapter('managed-embedded', adapter)` を利用できる。Controller と adapter の両方でセッションを追跡し、旧 open/close の完了で現セッションを上書きしないこと。

確認した ReaderController.open() は `await adapter.open()` の後に `this.session.descriptor` を直接更新する。旧 open の完了時に新しい session が入っている競合を Controller 側でも防ぐ必要がある。Adapter 単独の generation 制御では Controller のこの更新を保護できない。

## 11. 検証・引き継ぎ・制約

実行対象：

```sh
bun install --frozen-lockfile
bun test
bun run build
bun run verify:dist
bun run test:browser
bun run archive
```

Managed 統合テストは `tests/browser/managed-embedded.mjs`（`test:browser` に組込み）。Chromium と Playwright WebKit で同じ配布物と最小ホストを使用し、音声の実時間進行・play() 結果・playing/ended・自動曲送り、document/HTMLAudioElement の同一性、書籍形式、巻間移動、位置復元、リサイズ、終了、通信検証を確認する。既存 Standalone/Jo、iPad input/layout/memory 等のテストは維持する。`BIBI_TEST_BROWSER=chromium` または `webkit` で限定実行できる。スクリーンショットの出力先はテスト結果に表示する。

Playwright WebKit は実際の Safari/iPadOS PWA ではない。実機がない環境から、画面ロック中の曲送りや iPadOS の OS 音声セッションを成功と報告してはいけない。実機では音楽再生中の縦書き・漫画・PDF、タップ/選択/リンク、集中モード/回転、連続開閉、複数回のロック中曲送りと解除後の位置を別途確認する。Android Chrome / 実 Safari も自動化対象との違いを区別する。

Dantalian 担当の作業：ManagedEmbeddedBibiAdapter、ReaderController 登録と競合制御、SPA の `/reader/` 導線、書籍解決、サイズ/履歴/戻る、永続 AudioRuntime との統合、preset/importer/`bibi.lock.json` 更新、Native/Worker/PWA 実機統合テスト。この Bibi 対応完了と Dantalian 本体の統合完了は別。

新バージョンは **2.4.2**。固定情報は配布の build-manifest と実際のコミットから取得し、`bun.lock` / LICENSE のハッシュは Git の正規 blob から SHA-256 を計算する。ツールチェーンは Dantalian の `bibi.lock.json` に合わせる。ローカル build/ZIP だけではリリース済みにならない。リリース依頼時は develop → master の `--no-ff` 統合、注釈付き v2.4.2 タグ、CI 成功と ZIP 付き GitHub Release を別途完了させる。既存タグを上書きしない。
