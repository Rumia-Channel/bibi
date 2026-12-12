// This host deliberately has no Dantalian dependency. It uses the distributed host client.
export const renderHostPage = () => `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Managed reader host</title><style>
html,body{margin:0;height:100%;font-family:sans-serif}#reader{position:fixed;inset:40px 0 48px;display:none}
#reader iframe{width:100%;height:100%;display:block;border:0}#player{position:fixed;bottom:0;inset-inline:0;height:48px;background:#eee}
#toolbar{height:40px}#library{padding:16px}button{font-size:16px}
</style></head><body>
<div id="toolbar">Persistent host shell</div>
<main id="library"><h1>Library</h1><button id="open">Open book 2</button></main>
<section id="reader"></section>
<div id="player"><button id="play">Play</button><span id="track">Stopped</span></div><audio id="audio"></audio>
<script type="module">
import { ManagedBibiHost } from '/bibi/and/managed-host.mjs';
const audio = document.getElementById('audio');
const host = window.hostRuntime = {
    client:null, frame:null, generation:0, messages:[], navigations:[], positions:{}, mode:'normal',
    openError:null, restored:null, beforeRestore:null, restoreError:null, environment:{}, format:'reflow',
    document, audio, track:0, trackChanges:0, playing:[], ended:[], playResults:[], timeSamples:[], audioEvents:[]
};
const play = () => audio.play().then(() => host.playResults.push({track:host.track,ok:true}), () => host.playResults.push({track:host.track,ok:false}));
for(const type of ['playing','ended','pause','emptied','loadstart','seeking'])audio.addEventListener(type,()=>host.audioEvents.push({type,generation:host.trackChanges,time:audio.currentTime,ended:audio.ended}));
audio.addEventListener('playing', () => host.playing.push({generation:host.trackChanges,track:host.track}));
audio.addEventListener('ended', () => {
    host.ended.push({track:host.track,ended:audio.ended});
    host.track = (host.track + 1) % 3; host.trackChanges++;
    audio.src = '/audio/' + host.track + '.wav'; play();
});
audio.addEventListener('timeupdate', () => {
    host.timeSamples.push({track:host.track,time:audio.currentTime});
    if(host.timeSamples.length > 64) host.timeSamples.shift();
});
document.getElementById('play').onclick = () => { audio.src = '/audio/0.wav'; play(); };
const library = () => { document.getElementById('reader').style.display='none'; document.getElementById('library').style.display='block'; };
const remove = client => { client?.dispose(); client?.frame.remove(); if(host.client===client){host.client=null;host.frame=null;} };
host.close = async () => {
    const client = host.client;
    if(!client) return null;
    let timer;
    try { return await Promise.race([client.prepareClose(), new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('close timeout')),2000);})]); }
    finally { clearTimeout(timer);remove(client);if(!host.client)library(); }
};
host.openBook = (key='book:2', options={}) => {
    const generation=++host.generation;
    remove(host.client); host.restored=null;host.beforeRestore=null;host.restoreError=null;host.openError=null;
    const mount=document.getElementById('reader');mount.style.display='block';document.getElementById('library').style.display='none';
    const frame=mount.appendChild(document.createElement('iframe'));frame.title='Bibi reader';
    const identity={bookKey:key,contentHash:'hash-'+key};
    const client=host.client=new ManagedBibiHost(frame, {
        navigationPaths:['/books/','/reader/'], environment:host.environment,
        onNavigate: async (message, { isCurrent }) => {
            host.navigations.push(message);
            if(host.mode==='reject')return false;
            if(host.mode==='throw-null')throw null;
            if(host.mode==='ignore')return new Promise(()=>{});
            if(host.mode==='retain')return true;
            if(host.mode==='delay')await new Promise(resolve=>{host.finishNavigation=resolve;});
            if(host.client!==client||generation!==host.generation||!isCurrent())return false;
            const url=new URL(message.destination.href,location.origin);
            if(url.pathname==='/books/'){remove(client);library();history.pushState(null,'','/host#library');return true;}
            // Real hosts resolve and revalidate the destination book via their own catalog/API.
            const target='book:'+url.searchParams.get('book');
            if(target!==message.targetIdentity?.bookKey||message.targetIdentity.contentHash!=='hash-'+target)return false;
            const edge=url.searchParams.get('entry')==='end'?'foot':'head';
            history.pushState(null,'','/host#'+target);
            host.openBook(target,{edge});return true;
        }
    });
    host.frame=frame;
    client.subscribe('bibi:position-changed', data=>{host.positions[key]=data.position;});
    const query=new URLSearchParams({book:new URL('/epubs/'+(options.format||host.format)+'.'+((options.format||host.format)==='pdf'?'pdf':(options.format||host.format)==='zip'?'zip':'epub'),location.href).href,
        autostart:'yes','autostart-embedded':'yes','book-key':identity.bookKey,'content-hash':identity.contentHash,
        'storage-namespace':'managed-integration','storage-user':'test-user','host-return-to':'/books/',
        'reader-view-mode':'paged','allow-placeholders':'false'});
    if(options.edge)query.set('edge',options.edge);
    const opening=client.open('/bibi/managed.html?'+query,identity).then(async state=>{
        if(generation!==host.generation)throw new Error('superseded open');
        if(options.restore){host.beforeRestore=await client.getPosition();host.restored=await client.restorePosition(options.restore);}
        return state;
    });
    opening.catch(error=>{if(generation===host.generation)host.openError={code:error.code,message:error.message};});
    host.opening=opening;return opening;
};
host.request=(method,params)=>host.client.request(method,params);
host.raw=(message)=>host.client.post(host.client.envelope({type:'bibi:api:request',schemaVersion:1,requestId:crypto.randomUUID(),...message}));
window.addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==host.frame?.contentWindow||typeof event.data!=='string')return;
    try{host.messages.push(JSON.parse(event.data));if(host.messages.length>256)host.messages.shift();}catch{}
});
document.getElementById('open').onclick=()=>host.openBook();
</script></body></html>`;
