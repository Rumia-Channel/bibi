'use strict';

import BibiZipLoader from './on-the-fly.bibi-zip-loader.js';
import { classifyEntries, Errors } from '../../resources/scripts/bibi.heart.zip.mjs';
const WorkerURL = new URL('./on-the-fly.worker.js', document.currentScript.src);

Bibi.x({

    id: 'Extractor_on-the-fly',
    description: 'Utilities for Zipped Books. (Method: on-the-fly)',
    author: 'Satoru Matsushima (@satorumurmur)',
    version: '1.4.0'

})(() => {
    WorkerURL.searchParams.set('credentials', S['request-with-credentials'] ? 'include' : 'same-origin');
    // BibiZipLoader spawns inner client workers inside setupWorkers (first worker synchronously in the constructor).
    // Capture worker errors so a failed worker script/CSP/message rejects openZippedBook instead of hanging forever.
    let rejectWorkerFailure;
    const WorkerFailure = new Promise((_, reject) => { rejectWorkerFailure = reject; });
    WorkerFailure.catch(() => {});
    const ObservedWorkers = new WeakSet();
    const failWorker = (Reason, Client) => {
        const Message = Reason instanceof Error ? Reason : new Error(typeof Reason == 'string' && Reason ? Reason : 'The ZIP loader worker failed');
        O.RangeLoaderWorkerError = O.RangeLoaderWorkerError || Message;
        const Resolvers = Client && Client.resolvers;
        if(Resolvers) {
            [Resolvers.init, ...Object.values(Resolvers.getData || {})].forEach(Resolver => {
                if(!Resolver || typeof Resolver.attachMessage != 'function') return;
                try { Resolver.attachMessage({ error: true, payload: Message }); } catch(Err) {}
            });
        }
        rejectWorkerFailure(O.RangeLoaderWorkerError);
    };
    const watchWorker = (WorkerInstance, Client) => {
        if(!WorkerInstance || typeof WorkerInstance.addEventListener != 'function' || ObservedWorkers.has(WorkerInstance)) return;
        ObservedWorkers.add(WorkerInstance);
        WorkerInstance.addEventListener('error', (Eve) => failWorker(Eve && (Eve.error || Eve.message), Client));
        WorkerInstance.addEventListener('messageerror', () => failWorker('The ZIP loader worker sent a message that could not be read', Client));
    };
    const NativeWorker = globalThis.Worker;
    if(typeof NativeWorker == 'function') {
        globalThis.Worker = function(ScriptURL, Options) {
            const Instance = new NativeWorker(ScriptURL, Options);
            if(String(ScriptURL) == WorkerURL.href) watchWorker(Instance, null);
            return Instance;
        };
        globalThis.Worker.prototype = NativeWorker.prototype;
    }
    try {
        O.RangeLoader = new BibiZipLoader({ url: S['book'], worker: WorkerURL.href });
    } finally {
        if(typeof NativeWorker == 'function') globalThis.Worker = NativeWorker;
    }
    if(O.RangeLoader && O.RangeLoader.setupWorkers && typeof O.RangeLoader.setupWorkers.then == 'function') {
        O.RangeLoader.setupWorkers.then(Clients => {
            (Array.isArray(Clients) ? Clients : []).forEach(Client => watchWorker(Client && Client.worker, Client));
        }, Err => failWorker(Err, null));
    }

    // Read only metadata here; image bodies stay deferred to ordinary spine loading.
    O.openZippedBook = () => {
        if(O.RangeLoaderWorkerError) return Promise.reject(O.RangeLoaderWorkerError);
        return Promise.race([O.RangeLoader.getEntryNames(), WorkerFailure]).then(EntryNames => {
            const Classified = classifyEntries(EntryNames);
            if(!Classified.Type) return Promise.reject(Errors.Unsupported);
            const PreviousRoot = B.ArchiveRoot;
            B.ArchiveRoot = Classified.ArchiveRoot;
            const Metadata = (
                Classified.Type == 'EPUB' ? O.extract(B.Container.Source) :
                Classified.Type == 'Zine'  ? O.extract(B.ZineData.Source)  :
                Promise.resolve()
            );
            return Metadata.then(() => {
                B.Type = Classified.Type;
                B.ImagePaths = Classified.ImagePaths;
            }).catch(Err => {
                B.ArchiveRoot = PreviousRoot;
                return Promise.reject(Err);
            });
        }).catch(Err => Promise.reject(O.RangeLoaderWorkerError || Err));
    };
});
