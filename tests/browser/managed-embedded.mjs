import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { createManagedServer } from './managed-server.mjs';

const server = await createManagedServer();
const screenshots = process.env.BIBI_SCREENSHOT_DIR || await fs.mkdtemp(path.join(os.tmpdir(), 'bibi-managed-'));
await fs.mkdir(screenshots, { recursive: true });
const engines = { chromium, webkit };
const requested = (process.env.BIBI_TEST_BROWSER || 'chromium,webkit').split(',');
const results = [];
let browser, page, current;
try {
    for(const engine of requested) {
        assert.ok(engines[engine], 'Unknown browser: ' + engine);
        browser = await engines[engine].launch();
        const context = await browser.newContext(engine === 'webkit' ? { ...devices['iPad Pro 11'] } : { viewport: { width: 1280, height: 900 } });
        const errors = [];
        const scenario = async (name, run) => {
            current = engine + ': ' + name;
            if(page && !page.isClosed()) await page.close();
            page = await context.newPage();
            page.setDefaultTimeout(12000);
            errors.length = 0;
            page.on('pageerror', error => errors.push(error.message));
            await run();
            assert.deepEqual(errors, [], 'Page errors in ' + current);
            results.push(current); console.log('PASS ' + current);
        };
        const frame = () => {
            const value = page.frames().find(frame => frame.parentFrame() === page.mainFrame() && frame.url().includes('/bibi/'));
            assert.ok(value, 'Reader iframe must exist'); return value;
        };
        const open = async (key = 'book:2', options = {}) => {
            await page.evaluate(({ key, options }) => { hostRuntime.openBook(key, options); }, { key, options });
            await page.waitForFunction(() => hostRuntime.openError || hostRuntime.client?.getState()?.operable);
            assert.equal(await page.evaluate(() => hostRuntime.openError), null);
            return frame();
        };
        const hostPage = async () => {
            await page.goto(server.origin + '/host');
            await page.waitForFunction(() => !!window.hostRuntime);
        };
        const audioRunning = async () => {
            await page.waitForFunction(() => !hostRuntime.audio.paused && !hostRuntime.audio.ended && hostRuntime.audio.currentTime > 0.05);
            assert.ok(await page.evaluate(() => hostRuntime.playResults.length > 0 && hostRuntime.playResults.every(result => result.ok)), 'audio.play() must actually resolve');
        };
        const progressAudio = async () => {
            const before = await page.evaluate(() => ({ time: hostRuntime.audio.currentTime, changes: hostRuntime.trackChanges }));
            await page.waitForFunction(before => hostRuntime.trackChanges > before.changes || hostRuntime.audio.currentTime > before.time + 0.08, before);
            await audioRunning();
        };
        const navReady = () => frame().waitForFunction(() => Bibi.API.getHostNavigationState().enabled && !Bibi.API.getHostNavigationState().loading && !Bibi.API.getHostNavigationState().error);
        const outward = async (reader, edge) => {
            const key = edge === 'foot' ? 'PageDown' : 'PageUp';
            await reader.press('body', key);
            await reader.waitForFunction(edge => Bibi.API.getHostNavigationState().visibleBoundary === edge, edge);
            await reader.press('body', key);
        };
        const response = async requestId => {
            await page.waitForFunction(id => hostRuntime.messages.some(data => data.type === 'bibi:api:response' && data.requestId === id), requestId);
            return page.evaluate(id => hostRuntime.messages.find(data => data.type === 'bibi:api:response' && data.requestId === id), requestId);
        };

        await scenario('persistent document/audio, formats, page turns, next track, resize, close and position restore', async () => {
            await hostPage();
            const documentHandle = await page.evaluateHandle(() => document);
            const audioHandle = await page.locator('#audio').elementHandle();
            await page.locator('#play').click(); await audioRunning();
            const assertPersistent = async () => {
                assert.equal(await page.evaluate(([originalDocument, originalAudio]) => document === originalDocument && document.getElementById('audio') === originalAudio, [documentHandle, audioHandle]), true);
                await progressAudio();
            };
            let reader = await open();
            await navReady();
            const original = await page.evaluate(() => hostRuntime.client.getPosition());
            await reader.press('body', ' ');
            await page.waitForFunction(cfi => hostRuntime.positions['book:2']?.location?.cfi !== cfi && !!hostRuntime.positions['book:2'], original.location.cfi);
            await assertPersistent();
            const track = await page.evaluate(() => hostRuntime.trackChanges);
            await page.waitForFunction(previous => hostRuntime.trackChanges > previous && hostRuntime.playing.some(event => event.generation === hostRuntime.trackChanges && event.generation > previous), track);
            assert.ok(await page.evaluate(() => hostRuntime.ended.some(event => event.ended)), 'The preceding track must reach ended');
            const beforeResize = await page.evaluate(() => hostRuntime.client.getPosition());
            await page.evaluate(() => { document.getElementById('reader').style.right = '22%'; });
            await reader.waitForFunction(() => Bibi.API.getState().operable && R.Stage.Width === innerWidth && innerWidth < 1100);
            const afterResize = await page.evaluate(() => hostRuntime.client.getPosition());
            assert.ok(Math.abs(afterResize.progress - beforeResize.progress) < 0.15, 'Resize must preserve the reading region');
            const beforeHide = await page.evaluate(() => hostRuntime.client.getPosition());
            await page.evaluate(() => { document.getElementById('reader').style.display = 'none'; });
            await reader.waitForFunction(() => frameElement.getBoundingClientRect().width === 0);
            // The hidden viewport must not replace a real layout/Automark with a zero-sized one.
            assert.ok(await reader.evaluate(() => R.Stage.Width > 0 && R.Stage.Height > 0));
            await page.evaluate(() => { document.getElementById('reader').style.display = 'block'; });
            await reader.waitForFunction(() => Bibi.API.getState().operable && innerWidth > 0);
            const afterHide = await page.evaluate(() => hostRuntime.client.getPosition());
            assert.ok(Math.abs(afterHide.progress - beforeHide.progress) < 0.1);
            await page.screenshot({ path: path.join(screenshots, engine + '-managed-reader.png') });
            const finalPosition = await page.evaluate(() => hostRuntime.client.getPosition());
            const close = await page.evaluate(() => hostRuntime.close());
            assert.equal(close.closed, true); assert.ok(close.position?.location);
            await assertPersistent();
            // edge=head wins over the automark, so the book starts at the head; restoring the close position must move it forward again.
            await open('book:2', { edge: 'head', restore: finalPosition.location });
            await page.waitForFunction(() => hostRuntime.restored || hostRuntime.openError);
            assert.equal(await page.evaluate(() => hostRuntime.openError), null);
            const restored = await page.evaluate(() => hostRuntime.restored);
            assert.deepEqual(restored.requestedLocation, finalPosition.location);
            const beforeRestore = await page.evaluate(() => hostRuntime.beforeRestore);
            assert.ok(Math.abs(beforeRestore.progress - original.progress) < 0.05, 'Explicit edge=head must open near the head');
            assert.ok(Math.abs(restored.position.progress - finalPosition.progress) < 0.1, 'Explicit restore must reach the requested close position');
            // Real generated books, not mocked reader state: horizontal/vertical/mixed/fixed/manga/PDF/image ZIP.
            for(const format of ['vertical', 'mixed', 'fixed', 'manga', 'pdf', 'zip', 'large']) {
                reader = await open('book:' + format, { format });
                const position = await page.evaluate(() => hostRuntime.client.getPosition());
                assert.ok(position.layout.pageCount > 1, format + ' must have usable pages');
                assert.ok(position.location && Number.isFinite(position.progress), format + ' must expose the existing position API');
                await assertPersistent();
                if(format === 'zip' || format === 'pdf') {
                    await reader.press('body', ' ');
                    await reader.waitForFunction(index => Bibi.API.getState().operable && Bibi.API.getPosition().layout.pageIndex !== index, position.layout.pageIndex);
                }
            }
            await page.evaluate(() => hostRuntime.close()); await assertPersistent();
            await documentHandle.dispose(); await audioHandle.dispose();
        });

        await scenario('next/previous/back delegate to host, fresh iframe sessions, delayed/repeated input is single-flight', async () => {
            await hostPage(); await page.locator('#play').click();
            let reader = await open('book:2', { edge: 'foot' }); await navReady();
            const firstSession = await reader.evaluate(() => Bibi.API.getState().sessionId);
            await page.evaluate(() => { hostRuntime.mode = 'delay'; });
            await outward(reader, 'foot');
            await page.waitForFunction(() => hostRuntime.navigations.length === 1);
            for(let i = 0; i < 3; i++) await reader.press('body', 'PageDown');
            assert.equal(await page.evaluate(() => hostRuntime.navigations.length), 1);
            assert.equal(await reader.evaluate(() => Bibi.API.getHostNavigationState().navigating), true);
            await page.evaluate(() => { hostRuntime.mode = 'normal';hostRuntime.finishNavigation(); });
            await page.waitForFunction(() => hostRuntime.client?.getState()?.bookKey === 'book:3' && hostRuntime.client.getState().operable);
            reader = frame(); await navReady();
            const request = await page.evaluate(() => hostRuntime.navigations[0]);
            assert.equal(request.bookKey, 'book:2');assert.equal(request.contentHash, 'hash-book:2');
            assert.equal(request.targetIdentity.bookKey, 'book:3');assert.equal(request.targetIdentity.contentHash, 'hash-book:3');
            assert.equal(request.sessionId, firstSession);assert.notEqual(await reader.evaluate(() => Bibi.API.getState().sessionId), firstSession);
            assert.ok(request.destination.href.startsWith('/reader/?book=3'));
            await outward(reader, 'head');
            await page.waitForFunction(() => hostRuntime.client?.getState()?.bookKey === 'book:2' && hostRuntime.client.getState().operable);
            reader = frame(); await navReady();
            assert.equal(await reader.evaluate(() => Bibi.API.getPosition().atEnd), true, 'Previous volume must open at its foot');
            await reader.locator('#bibi-host-return').click();
            await page.waitForFunction(() => hostRuntime.client === null);
            assert.equal(await page.locator('#library').isVisible(), true);await progressAudio();
        });

        await scenario('rejection, unavailable neighbors, invalid paths and changed identity preserve the current book', async () => {
            await hostPage();
            let reader = await open('book:2', { edge: 'foot' });await navReady();
            await page.evaluate(() => {hostRuntime.mode='reject';});
            await outward(reader, 'foot');
            await reader.waitForFunction(() => Bibi.API.getHostNavigationState().error?.code === 'NAVIGATION_REJECTED' && !Bibi.API.getHostNavigationState().navigating);
            assert.equal(await reader.evaluate(() => Bibi.API.getState().bookKey), 'book:2');
            for(const [field, code] of [['unavailable','BOOK_UNAVAILABLE'],['invalidDestination','INVALID_DESTINATION'],['identityMismatch','IDENTITY_MISMATCH']]) {
                Object.assign(server.control,{ unavailable:false,invalidDestination:false,identityMismatch:false });
                reader = await open('book:2',{edge:'foot'});await navReady();
                const before = await page.evaluate(() => hostRuntime.client.getPosition());
                server.control[field]=true;
                await outward(reader,'foot');
                await reader.waitForFunction(code => Bibi.API.getHostNavigationState().error?.code === code && !Bibi.API.getHostNavigationState().navigating,code);
                assert.deepEqual(await page.evaluate(() => hostRuntime.client.getPosition()),before);
            }
            Object.assign(server.control,{ unavailable:false,invalidDestination:false,identityMismatch:false });
        });

        await scenario('API compatibility, malformed/source/origin/session/identity rejection, request deduplication', async () => {
            await hostPage(); await page.evaluate(() => localStorage.clear()); const reader=await open();await navReady();
            const initial=await page.evaluate(() => hostRuntime.client.getPosition());
            await reader.press('body',' ');
            await reader.waitForFunction(index => Bibi.API.getState().operable && Bibi.API.getPosition().layout.pageIndex !== index, initial.layout.pageIndex);
            const requestId='duplicate-restore';
            await page.evaluate(({ requestId, location })=>{
                const message={method:'restorePosition',params:{location,identity:hostRuntime.client.identity},requestId};
                hostRuntime.raw(message);hostRuntime.raw(message);
            },{requestId,location:initial.location});
            await page.waitForFunction(id => hostRuntime.messages.filter(data=>data.type==='bibi:api:response'&&data.requestId===id).length===2,requestId);
            const duplicate=await page.evaluate(id=>hostRuntime.messages.filter(data=>data.type==='bibi:api:response'&&data.requestId===id),requestId);
            assert.ok(duplicate.every(data=>data.ok),JSON.stringify(duplicate));assert.deepEqual(duplicate[0],duplicate[1]);
            await reader.waitForFunction(cfi => Bibi.API.getState().operable && Bibi.API.getPosition().location.cfi === cfi, initial.location.cfi);
            await reader.press('body',' ');
            await reader.waitForFunction(index => Bibi.API.getState().operable && Bibi.API.getPosition().layout.pageIndex !== index, initial.layout.pageIndex);
            const moved = await page.evaluate(() => hostRuntime.client.getPosition());
            await page.evaluate(({ requestId, location }) => hostRuntime.raw({ requestId, method:'restorePosition', params:{ location, identity:hostRuntime.client.identity } }), { requestId, location:initial.location });
            await page.waitForFunction(id => hostRuntime.messages.filter(data => data.type === 'bibi:api:response' && data.requestId === id).length === 3, requestId);
            assert.deepEqual(await page.evaluate(() => hostRuntime.client.getPosition()), moved, 'A completed replay must not restore a second time');
            await page.evaluate(()=>hostRuntime.raw({requestId:'duplicate-restore',method:'getPosition'}));
            await page.waitForFunction(()=>hostRuntime.messages.some(data=>data.requestId==='duplicate-restore'&&data.error?.code==='INVALID_REQUEST'));
            for(const [requestId, overrides, code] of [
                ['schema',{schemaVersion:99},'UNSUPPORTED_SCHEMA'],['session',{sessionId:'stale-reader'},'SESSION_MISMATCH'],
                ['book',{bookKey:'another-book'},'IDENTITY_MISMATCH'],['hash',{contentHash:'changed-revision'},'IDENTITY_MISMATCH']
            ]) {
                await page.evaluate(({requestId,overrides})=>hostRuntime.raw({requestId,method:'getPosition',...overrides}),{requestId,overrides});
                assert.equal((await response(requestId)).error?.code,code);
            }
            await assert.rejects(page.evaluate(()=>hostRuntime.client.request('restorePosition',{location:{p:'1'},identity:{bookKey:'other',contentHash:'other'}})),/different book|file revision|identity/i);
            const before = await page.evaluate(() => hostRuntime.client.getPosition());
            const valid = await page.evaluate(() => hostRuntime.client.envelope({ type:'bibi:api:request', schemaVersion:1, requestId:'wrong-source', method:'getState' }));
            await page.evaluate(valid => {
                hostRuntime.client.post({'bibi:commands:open-panel':{}});
                hostRuntime.client.post(['bibi:commands:open-panel']);
                hostRuntime.client.frame.contentWindow.postMessage(JSON.stringify({ ...valid, requestId:'oversized', params:{ value:'x'.repeat(65536) } }), location.origin);
            }, valid);
            await reader.evaluate(valid => {
                window.postMessage(JSON.stringify(valid), location.origin);
                window.dispatchEvent(new MessageEvent('message', { origin:'https://other.invalid', source:parent, data:JSON.stringify({ ...valid, requestId:'wrong-origin' }) }));
            }, valid);
            await page.evaluate(() => hostRuntime.raw({ requestId:'barrier', method:'getPosition' }));
            assert.equal((await response('barrier')).ok, true);
            assert.equal(await page.evaluate(() => hostRuntime.messages.some(data => data.type === 'bibi:api:response' && ['wrong-source','wrong-origin','oversized'].includes(data.requestId))), false);
            await assert.rejects(page.evaluate(() => hostRuntime.client.request('getState', { large:'x'.repeat(65536) })), /limit/);
            assert.equal(await page.evaluate(() => hostRuntime.client.pending.size), 0);
            assert.equal(await reader.evaluate(()=>I.Panel.UIState==='active'),false,'Managed transport must not dispatch Jo commands');
            assert.deepEqual(await page.evaluate(()=>hostRuntime.client.getPosition()),before);
        });

        await scenario('old host/navigation results cannot settle a live request; timeout stays in the book', async () => {
            await hostPage();const reader=await open('book:2',{edge:'foot'});await navReady();
            await page.evaluate(()=>{hostRuntime.mode='ignore';});await outward(reader,'foot');
            await page.waitForFunction(()=>hostRuntime.navigations.length===1);
            await page.evaluate(()=>{
                const navigation=hostRuntime.navigations[0];
                for(const change of [{protocolVersion:2},{hostSessionId:'old-host'},{sessionId:'old-reader'},{bookKey:'old-book'},{contentHash:'old-hash'}]) {
                    hostRuntime.client.post(hostRuntime.client.envelope({type:'bibi:managed-host:navigation-result',requestId:navigation.requestId,accepted:true,...change}));
                }
            });
            assert.equal(await reader.evaluate(()=>Bibi.API.getHostNavigationState().navigating),true);
            await reader.waitForFunction(()=>Bibi.API.getHostNavigationState().error?.code==='NAVIGATION_TIMEOUT'&&!Bibi.API.getHostNavigationState().navigating,null,{timeout:15000});
            assert.equal(await reader.evaluate(()=>Bibi.API.getState().bookKey),'book:2');
            await page.evaluate(() => { hostRuntime.mode='normal'; });
            await reader.press('body','PageDown');
            await page.waitForFunction(() => hostRuntime.client?.getState()?.bookKey === 'book:3' && hostRuntime.client.getState().operable);
        });

        await scenario('book links cannot replace the host document or its audio runtime', async () => {
            await hostPage();await page.locator('#play').click();await audioRunning();
            const original=await page.evaluateHandle(()=>document);
            const reader=await open('book:links',{format:'links'});
            assert.equal(await reader.evaluate(()=>window.__epubScriptExecuted===true),false);
            const contentFrames=reader.childFrames();
            let link;
            for(const child of contentFrames)if(await child.locator('#host-link').count()){link=child.locator('#host-link');break;}
            assert.ok(link,'A real book link must be rendered');
            await link.click();
            assert.equal(await page.evaluate(original=>document===original,original),true);
            await progressAudio();await original.dispose();
        });

        await scenario('accepted requests remain single-flight until iframe removal; reload creates a new session', async () => {
            await hostPage();let reader=await open('book:2',{edge:'foot'});await navReady();
            await page.evaluate(()=>{hostRuntime.mode='retain';});await outward(reader,'foot');
            await page.waitForFunction(()=>hostRuntime.navigations.length===1);
            await page.waitForTimeout(3000);
            await reader.press('body','PageDown');
            assert.equal(await page.evaluate(()=>hostRuntime.navigations.length),1);
            assert.equal(await reader.evaluate(()=>Bibi.API.getHostNavigationState().navigating),true);
            const old=await reader.evaluate(()=>Bibi.API.getState().sessionId);
            await reader.goto(reader.url());
            await page.waitForFunction(()=>hostRuntime.client.disposed);
            assert.equal(await page.evaluate(()=>hostRuntime.client.getState().error.code),'SESSION_MISMATCH');
            reader=await open('book:2');
            assert.notEqual(await reader.evaluate(()=>Bibi.API.getState().sessionId),old);
        });

        await scenario('managed NoSleep never starts media; host PWA hints retain native click navigation', async () => {
            await hostPage();await page.locator('#play').click();
            await page.evaluate(()=>{hostRuntime.environment={standalonePWA:true};});
            const reader=await open('book:vertical',{format:'vertical',edge:'foot'});await navReady();
            const lamp=await reader.evaluate(()=>{
                I.Desk.Lamp.keep(1000);
                return { video:document.querySelectorAll('video').length, enabled:!!I.Desk.Lamp.NoSleep?.enabled };
            });
            assert.equal(lamp.video,0);assert.equal(lamp.enabled,false);await progressAudio();
            if(engine==='webkit'){
                assert.equal(await reader.evaluate(()=>I.usesNativeReaderClicks()),true);
                const before=await reader.evaluate(()=>R.getIIPP());
                await reader.evaluate(()=>{
                    const item=R.Current.Pages[0].Item,doc=item.contentDocument,win=item.contentWindow;
                    const target=doc.querySelector('p')||doc.body,rect=item.getBoundingClientRect();
                    const point=x=>({clientX:(x-rect.left)*item.offsetWidth/rect.width,clientY:(innerHeight/2-rect.top)*item.offsetHeight/rect.height});
                    const start=point(innerWidth*0.68),end=point(innerWidth*0.96);
                    for(const [type,p] of [['pointerdown',start],['pointermove',end],['pointerup',end]]){
                        target.dispatchEvent(new win.PointerEvent(type,{...p,bubbles:true,cancelable:true,pointerType:'touch',pointerId:7,isPrimary:true,buttons:type==='pointerup'?0:1}));
                    }
                    target.dispatchEvent(new win.MouseEvent('click',{...start,bubbles:true,cancelable:true,detail:1,button:0}));
                });
                await reader.waitForFunction(before=>Bibi.API.getState().operable&&R.getIIPP()<before,before);
                assert.equal(await reader.evaluate(()=>Bibi.API.getHostNavigationState().visibleBoundary),null);
                assert.equal(await page.evaluate(()=>hostRuntime.navigations.length),0);
            }
        });

        await scenario('inward cancellation/close abort delayed navigation lookup; loading errors stay inside reader', async () => {
            await hostPage();let reader=await open('book:2',{edge:'foot'});await navReady();
            await reader.press('body','PageDown');await reader.waitForFunction(()=>Bibi.API.getHostNavigationState().visibleBoundary==='foot');
            server.control.delayNavigation=true;
            await reader.press('body','PageDown');
            await reader.waitForFunction(()=>Bibi.API.getHostNavigationState().navigating);
            await reader.press('body','PageUp');
            await reader.waitForFunction(()=>!Bibi.API.getHostNavigationState().navigating);
            server.control.releaseNavigation?.();server.control.delayNavigation=false;
            assert.equal(await page.evaluate(()=>hostRuntime.navigations.length),0);
            await page.evaluate(()=>{hostRuntime.openBook('book:missing',{format:'missing'});});
            await page.waitForFunction(()=>hostRuntime.openError);
            assert.equal(await page.evaluate(()=>hostRuntime.client.getState().status),'error');
            assert.ok(page.url().includes('/host'));
            await page.evaluate(()=>hostRuntime.close());
        });

        await scenario('prepareClose is idempotent while busy, saves a stable position and blocks direct/UI mutations', async () => {
            await hostPage();const reader=await open();await navReady();
            await reader.press('body',' ');
            await reader.waitForFunction(()=>Bibi.API.getState().operable&&Bibi.API.getPosition().layout.pageIndex>0);
            const before=await page.evaluate(()=>hostRuntime.client.getPosition());
            await page.evaluate(()=>{document.getElementById('reader').style.right='18%';});
            await reader.waitForFunction(() => I.ResizeObserver.Resizing && !Bibi.API.getState().operable);
            const closed=await page.evaluate(()=>hostRuntime.client.request('prepareClose'));
            assert.equal(closed.closed,true);assert.ok(closed.position?.location);
            assert.ok(Math.abs(closed.position.progress-before.progress)<0.15);
            const repeated=await page.evaluate(()=>hostRuntime.client.request('prepareClose'));
            assert.deepEqual(repeated,closed);
            const state=await page.evaluate(()=>hostRuntime.client.request('getState'));
            assert.equal(state.closing,true);assert.equal(state.operable,false);
            for(const method of ['restorePosition','refreshHostNavigation']) {
                const code=await reader.evaluate(async method=>{try{await Bibi.API[method]({p:'1'});return null;}catch(error){return error.code;}},method);
                assert.equal(code,'READER_DISPOSED');
            }
            const location=await reader.evaluate(()=>R.getIIPP());
            await reader.press('body',' ');
            assert.equal(await reader.evaluate(()=>R.getIIPP()),location,'Closed reader must not accept another page turn');
            await page.evaluate(()=>hostRuntime.close());
            // Leaving during initialization is a normal close, not a permanently pending open.
            const interrupted = await page.evaluate(async () => { const opening = hostRuntime.openBook(); await hostRuntime.close(); return opening.then(() => false, error => error.code === 'READER_DISPOSED'); });
            assert.equal(interrupted, true, 'Closing during initialization must reject the old open');
            assert.equal(await page.locator('#reader iframe').count(),0);
        });

        await scenario('only trusted presets + matching handshake enable managed mode; late init stays rejected', async () => {
            await page.goto(server.origin+'/bare?ordinary=1');
            let reader=frame();await reader.waitForFunction(()=>window.Bibi?.API?.getState().operable);
            assert.equal(await reader.evaluate(()=>Bibi.ManagedHost.getState().candidate),false);
            assert.equal(await reader.evaluate(()=>Bibi.API.getHostNavigationState().enabled),false);
            await page.goto(server.origin+'/bare');
            await page.waitForFunction(()=>received.some(data=>data.type==='bibi:managed-host:hello'));
            reader=frame();await reader.waitForFunction(()=>window.Bibi?.API?.getState().operable);
            for(const change of [{protocolVersion:2},{sessionId:'stale-reader'},{bookKey:'wrong-book'},{contentHash:'wrong-hash'}]) {
                await page.evaluate(change=>initialize(change),change);
            }
            assert.equal(await reader.evaluate(()=>Bibi.ManagedHost.getState().connected),false);
            await page.evaluate(()=>initialize({capabilities:{navigation:false},environment:{standalonePWA:true}}));
            await reader.waitForFunction(()=>Bibi.ManagedHost.getState().connected);
            assert.equal(await reader.evaluate(()=>Bibi.API.getHostNavigationState().enabled),false,'Host navigation capability must be negotiated');
            assert.equal(await reader.evaluate(()=>I.usesNativeReaderClicks()),engine==='webkit');
            await page.goto(server.origin+'/bare');
            await page.waitForFunction(()=>received.some(data=>data.type==='bibi:managed-host:hello'));
            reader=frame();await reader.waitForFunction(()=>window.Bibi?.API?.getState().operable);
            await reader.waitForFunction(()=>Bibi.ManagedHost.getState().error?.code==='HOST_HANDSHAKE_TIMEOUT',null,{timeout:15000});
            assert.equal(await reader.evaluate(()=>Bibi.ManagedHost.getState().connected),false);
            assert.equal(await reader.evaluate(()=>Bibi.ManagedHost.getState().error?.code),'HOST_HANDSHAKE_TIMEOUT');
            await page.evaluate(()=>initialize());
            assert.equal(await reader.evaluate(()=>Bibi.ManagedHost.getState().connected),false);
            assert.equal(await reader.evaluate(()=>Bibi.API.getHostNavigationState().enabled),false);
        });
        await context.close();await browser.close();browser=null;
    }
    console.log(JSON.stringify({ passed:results.length,scenarios:results,screenshots },null,2));
} catch(error) {
    console.error('FAILED '+current);
    if(page&&!page.isClosed()) {
        await page.screenshot({path:path.join(screenshots,'failure.png')}).catch(()=>{});
        console.error(await page.evaluate(()=>({url:location.href,error:window.hostRuntime?.openError,state:window.hostRuntime?.client?.getState(),messages:window.hostRuntime?.messages?.slice(-4)})).catch(()=>null));
    }
    throw error;
} finally { await browser?.close();await server.close(); }
