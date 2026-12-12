import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { createReflowFixture, createOpeningFixture, createPDFFixture, createImageZipFixture, createLargeImageZipFixture } from './fixtures.mjs';
import { sendBook } from './book-server.mjs';
import { verifyDistribution } from '../../zzz/distribution.mjs';
import { renderHostPage } from './managed-host-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const distribution = path.join(root, '__dist/bibi');
const wave = frequency => {
    const rate = 8000, samples = rate * 2, bytes = Buffer.alloc(44 + samples * 2);
    bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
    bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
    bytes.write('data', 36); bytes.writeUInt32LE(samples * 2, 40);
    for(let i = 0; i < samples; i++) bytes.writeInt16LE(Math.round(Math.sin(2 * Math.PI * frequency * i / rate) * 4000), 44 + i * 2);
    return bytes;
};
const preset = extra => 'Bibi.preset(' + JSON.stringify({
    'use-managed-host': true, 'use-host-navigation': true,
    'host-navigation-api': '/api/reader-navigation', 'host-navigation-paths': ['/', '/books/', '/reader/'],
    'extract-if-necessary': ['*'], 'accept-pdf': 'yes', 'allow-scripts-in-content': false,
    'resume-from-last-position': 'yes', 'keep-settings': 'yes',
    'use-menubar': 'yes', 'use-keys': 'yes', 'use-arrows': 'yes', 'use-slider': 'yes',
    'extensions': [{ src: '../extensions/lamp.js' }],
    'flipper-width': 1 / 3, 'recognize-repeated-taps-separately': true, ...extra
}) + ');';
const bare = (index = 'managed.html') => `<!doctype html><style>html,body{margin:0;height:100%}iframe{width:100%;height:100%;border:0}</style><script>
window.received=[];window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===document.querySelector('iframe')?.contentWindow&&typeof event.data==='string'){try{received.push(JSON.parse(event.data));}catch{}}});
window.send=data=>document.querySelector('iframe').contentWindow.postMessage(JSON.stringify(data),location.origin);
window.initialize=(overrides={})=>{const hello=received.find(data=>data.type==='bibi:managed-host:hello');send({...hello,type:'bibi:managed-host:init',requestId:'bare-init',hostSessionId:'bare-host',capabilities:{navigation:true},...overrides});};
</script><iframe title="Unmanaged host" src="/bibi/${index}?book=%2Fepubs%2Freflow.epub&autostart=yes&autostart-embedded=yes&book-key=book%3Abare&content-hash=hash-bare&use-managed-host=true&preset=managed#bibi(use-managed-host:true)"></iframe>`;

export async function createManagedServer() {
    await verifyDistribution(distribution);
    const index = await fs.readFile(path.join(distribution, 'index.html'), 'utf8');
    const content = new Map([
        ['reflow.epub', await createReflowFixture()], ['vertical.epub', await createReflowFixture(true)],
        ['mixed.epub', await createReflowFixture(true, true)], ['manga.epub', await createOpeningFixture()],
        ['fixed.epub', await fs.readFile(path.join(root, '__src/bibi-bookshelf/__samples/Sample_Pre-Paginated_LtR.epub'))],
        ['pdf.pdf', createPDFFixture(6)], ['zip.zip', await createImageZipFixture()],
        ['large.epub', await createLargeImageZipFixture(16, 640, 960)]
    ]);
    const links = await JSZip.loadAsync(content.get('reflow.epub'));
    links.file('content/long.xhtml', (await links.file('content/long.xhtml').async('string')).replace('<main>', '<main><a id="host-link" href="/books/" target="_top">書籍内の外部リンク</a>'));
    content.set('links.epub', await links.generateAsync({ type: 'nodebuffer' }));
    const tracks = [wave(440), wave(550), wave(660)];
    const requests = [];
    const control = { delayNavigation: false, invalidDestination: false, unavailable: false, identityMismatch: false };
    const server = http.createServer(async (request, response) => {
        try {
            const url = new URL(request.url, 'http://localhost'), name = decodeURIComponent(url.pathname);
            requests.push(name);
            const send = (type, value) => { response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }); response.end(value); };
            if(name === '/host') return send('text/html;charset=utf-8', renderHostPage());
            if(name === '/bare') return send('text/html;charset=utf-8', bare(url.searchParams.get('ordinary') === '1' ? 'index.html' : 'managed.html'));
            if(name === '/bibi/managed.html') return send('text/html;charset=utf-8', index.replace('data-bibi-preset=""', 'data-bibi-preset="managed"'));
            if(name === '/books/') return send('text/html;charset=utf-8', '<!doctype html><title>Book link destination</title><p>Book list</p>');
            if(name === '/bibi/presets/managed.js') return send('text/javascript', preset());
            if(name === '/api/reader-navigation') {
                if(control.delayNavigation) await new Promise(resolve => { control.releaseNavigation = resolve; });
                const key = url.searchParams.get('book_key'), id = Number(key.replace('book:', ''));
                const neighbor = (target, entry) => ({ bookKey: 'book:' + target, contentHash: 'hash-book:' + target, title: '第' + target + '巻', status: 'ready', href: '/reader/?book=' + target + '&entry=' + entry });
                const data = { schemaVersion: 1, bookKey: key, contentHash: url.searchParams.get('content_hash'), previous: id === 2 || id === 3 ? neighbor(id - 1, 'end') : null, next: id === 1 || id === 2 ? neighbor(id + 1, 'start') : null, returnTo: { href: '/books/', label: '本一覧へ戻る' } };
                if(control.identityMismatch) data.contentHash = 'other-revision';
                if(control.invalidDestination && data.next) data.next.href = '//other.invalid/reader/';
                if(control.unavailable && data.next) Object.assign(data.next, { status: 'missing-file', href: null, contentHash: null });
                return send('application/json', JSON.stringify(data));
            }
            if(name.startsWith('/audio/')) {
                const track = tracks[Number(path.basename(name, '.wav'))];
                if(track) return sendBook(request, response, track, false, null, 'audio/wav');
            }
            if(name.startsWith('/epubs/')) {
                const book = content.get(name.slice(7));
                if(book) return sendBook(request, response, book, false, null, name.endsWith('.pdf') ? 'application/pdf' : name.endsWith('.zip') ? 'application/zip' : 'application/epub+zip');
            }
            if(name.startsWith('/bibi/')) {
                const file = path.resolve(distribution, name.slice(6) || 'index.html');
                if(!file.startsWith(distribution + path.sep)) { response.writeHead(403); response.end(); return; }
                return send({ '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' }[path.extname(file)] || 'application/octet-stream', await fs.readFile(file));
            }
            response.writeHead(404); response.end();
        } catch { if(!response.headersSent) response.writeHead(404); response.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    return { server, requests, control, origin: 'http://127.0.0.1:' + server.address().port,
        close: () => { control.releaseNavigation?.(); server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); } };
}

if(process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const host = await createManagedServer();
    console.log('MANAGED_HOST_URL=' + host.origin + '/host');
}
