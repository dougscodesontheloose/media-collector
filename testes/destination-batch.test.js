const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const hostName = 'com.media_collector.processor56';
const panelSender = {url: 'chrome-extension://teste/panel.html'};
const socialSender = {url: 'https://www.instagram.com/p/POST123/', tab: {id: 7}};

function event(handlers, name) {
  return {addListener: fn => { handlers[name] = fn; }};
}

function harness({destination, nativeUnavailable = false}) {
  const db = {downloadDestination: structuredClone(destination), destinationHost56Confirmed: true};
  const session = {};
  const handlers = {};
  const downloads = [];
  const nativeMessages = [];
  const entries = new Map();
  const nativeTargets = new Map();
  let nextDownloadId = 0;

  const chrome = {
    webRequest: {onBeforeRequest: event(handlers, 'before'), onHeadersReceived: event(handlers, 'headers')},
    tabs: {
      onRemoved: event(handlers, 'removed'), onUpdated: event(handlers, 'updated'),
      async get() { return {url: socialSender.url}; }
    },
    storage: {
      session: {
        async get(key) { return {[key]: structuredClone(session[key])}; },
        async set(value) { Object.assign(session, structuredClone(value)); },
        async remove(keys) { for (const key of typeof keys === 'string' ? [keys] : keys) delete session[key]; }
      },
      local: {
        async get(keys) {
          return Object.fromEntries((typeof keys === 'string' ? [keys] : keys)
            .filter(key => key in db).map(key => [key, structuredClone(db[key])]));
        },
        async set(value) { Object.assign(db, structuredClone(value)); },
        async remove(keys) { for (const key of typeof keys === 'string' ? [keys] : keys) delete db[key]; }
      }
    },
    downloads: {
      onChanged: event(handlers, 'changed'),
      async download(options) {
        downloads.push(options);
        const id = ++nextDownloadId;
        entries.set(id, {id, state: 'in_progress', opt: options});
        return id;
      },
      async search({id}) { return entries.has(id) ? [entries.get(id)] : []; },
      async pause(id) { entries.get(id).paused = true; },
      async resume(id) { entries.get(id).paused = false; },
      async cancel(id) { entries.get(id).state = 'interrupted'; },
      async removeFile(id) { entries.delete(id); }
    },
    action: {onClicked: event(handlers, 'click')},
    runtime: {
      onMessage: event(handlers, 'message'), onStartup: event(handlers, 'startup'),
      onInstalled: event(handlers, 'installed'), onConnect: event(handlers, 'connect'),
      id: 'teste', getURL: file => `chrome-extension://teste/${file}`,
      async sendNativeMessage(host, message) {
        assert.equal(host, hostName);
        nativeMessages.push({api: 'sendNativeMessage', ...structuredClone(message)});
        if (message.action === 'stream-status')
          return {id: message.id, event: 'stream-status', status: 'unknown'};
        throw Error('Native host unavailable in test fixture.');
      },
      connectNative(host) {
        assert.equal(host, hostName);
        if (nativeUnavailable) throw Error('Specified native messaging host not found.');

        const listeners = new Set();
        const disconnectListeners = new Set();
        const port = {
          onMessage: {
            addListener(fn) { listeners.add(fn); },
            removeListener(fn) { listeners.delete(fn); }
          },
          onDisconnect: {
            addListener(fn) { disconnectListeners.add(fn); },
            removeListener(fn) { disconnectListeners.delete(fn); }
          },
          postMessage(message) {
            nativeMessages.push(structuredClone(message));
            let reply;
            if (message.action === 'stream-start') {
              nativeTargets.set(message.id, message);
              reply = {event: 'stream-ready', offset: 0};
            } else if (message.action === 'stream-append') {
              const bytes = Buffer.from(message.data, 'base64').length;
              const previous = nativeTargets.get(message.id)?.offset || 0;
              const offset = previous + bytes;
              nativeTargets.set(message.id, {...nativeTargets.get(message.id), offset});
              reply = {event: 'stream-ack', offset};
            } else if (message.action === 'stream-finish') {
              const target = nativeTargets.get(message.id);
              reply = {
                event: 'done',
                filename: path.join(destination.folder, target.category, target.filename)
              };
            }
            if (reply) queueMicrotask(() => listeners.forEach(fn => fn({id: message.id, ...reply})));
          },
          disconnect() {}
        };
        return port;
      }
    },
    scripting: {}, windows: {},
    contextMenus: {onClicked: event(handlers, 'contextImage'), create() {}},
    notifications: {async create() {}}
  };

  const context = vm.createContext({
    chrome, URL, console, structuredClone, crypto, setTimeout, clearTimeout,
    AbortController, Uint8Array, btoa, Response, TextEncoder, TextDecoder
  });
  context.importScripts = (...files) => files.map(file =>
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, {filename: file}));
  vm.runInContext(fs.readFileSync(path.join(root, 'background.js'), 'utf8'), context, {filename: 'background.js'});

  const request = (action, extra = {}, sender = {}) => new Promise(resolve =>
    handlers.message({target: 'worker', action, ...extra}, sender, resolve));
  const changed = async (id, state) => {
    entries.get(id).state = state;
    handlers.changed({id, state: {current: state}});
    await request('status');
  };
  return {context, request, changed, db, downloads, nativeMessages, entries};
}

function photo(id) {
  return {id: `photo-${id}`, url: `https://cdn.instagram.com/${id}.jpg`, available: true,
    kind: 'image', site: 'instagram.com', page: 'creator', post: 'POST123'};
}

function directVideo(id) {
  return {id: `video-${id}`, url: `https://cdn.instagram.com/${id}.mp4`, available: true,
    kind: 'video', format: 'direct', mp4Direct: true, expectedBytes: 5,
    site: 'instagram.com', page: 'creator', post: 'POST123'};
}

async function until(check, attempts = 500) {
  let latest;
  for (let i = 0; i < attempts; i++) {
    latest = await check();
    if (latest === true) return;
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  throw Error(`Operação não terminou: ${JSON.stringify(latest)}`);
}

function mediaResponse(url) {
  const video = url.endsWith('.mp4');
  return new Response(Buffer.from(video ? 'video' : 'image'), {
    headers: {'content-type': video ? 'video/mp4' : 'image/jpeg', 'content-length': '5'}
  });
}

test('um enqueue social em lote grava imagens e vídeo no mesmo destino persistente', async t => {
  const destinations = [
    {name: 'Downloads', mode: 'folder', token: 'downloads-token', folder: '/Users/test/Downloads', isDownloads: true},
    {name: 'pasta personalizada', mode: 'folder', token: 'custom-token', folder: '/Users/test/Media/Escolhidos'}
  ];

  for (const destination of destinations) {
    await t.test(destination.name, async () => {
      const h = harness({destination});
      h.context.fetch = async url => mediaResponse(url);
      const items = [photo('one'), photo('two'), directVideo('three')];

      const queued = await h.request('enqueue', {items, skip: false}, socialSender);
      assert.equal(queued.ok, true);
      await until(async () => {
        const state = await h.request('status');
        return state.job?.status === 'finished' ? true : state;
      });

      const state = await h.request('status');
      const starts = h.nativeMessages.filter(message => message.action === 'stream-start');
      const finishes = h.nativeMessages.filter(message => message.action === 'stream-finish');
      assert.equal(state.job.done, 3);
      assert.equal(state.job.failed, 0);
      assert.equal(starts.length, 3);
      assert.equal(finishes.length, 3);
      assert.deepEqual(starts.map(message => message.destination), Array(3).fill(destination.token));
      assert.deepEqual(finishes.map(message => message.id).sort(), starts.map(message => message.id).sort());
      assert.equal(h.downloads.length, 0,
        'com destino persistente disponível, o lote usa o auxiliar sem abrir diálogo por arquivo');
      assert.equal(h.db.downloadDestination.token, destination.token);
    });
  }
});

test('enqueue social aplica formato salvo aos vídeos sem alterar imagens', async () => {
  const h = harness({destination:{mode:'folder',token:'custom-token',folder:'/tmp/selected'},nativeUnavailable:true});
  h.db.preferredVideoFormat='webm';
  await h.request('enqueue',{items:[photo('first'),directVideo('second')],skip:false},socialSender);
  const state=await h.request('status');
  assert.equal(state.job.items[0].kind,'image');
  assert.equal(state.job.items[1].output,'webm');
});

test('auxiliar indisponível pausa o lote até uma decisão explícita e preserva o destino', async () => {
  const destination = {mode: 'folder', token: 'custom-token', folder: '/Users/test/Media/Escolhidos'};
  const h = harness({destination, nativeUnavailable: true});
  h.context.fetch = async url => mediaResponse(url);

  await h.request('enqueue', {items: [photo('one')], skip: false}, socialSender);
  await until(async () => (await h.request('status')).job?.current?.awaitingBrowserFallback === true);

  let state = await h.request('status');
  assert.equal(state.job.status, 'paused');
  assert.equal(state.job.done, 0);
  assert.equal(state.job.current.item.destination.token, destination.token);
  assert.equal(h.db.downloadDestination.token, destination.token);
  assert.equal(h.downloads.length, 0,
    'nenhum download do navegador começa antes da confirmação do usuário');

  const decision = await h.request('ignore-fallback-item', {}, panelSender);
  assert.equal(decision.ok, true);
  state = await h.request('status');
  assert.equal(state.job.status, 'finished');
  assert.equal(state.job.done, 0);
  assert.equal(state.job.failed, 1);
  assert.equal(h.db.downloadDestination.token, destination.token,
    'ignorar o item não troca silenciosamente o destino persistente');
  assert.equal(h.downloads.length, 0);
});

test('ausência da API nativa pausa antes de iniciar download no navegador', async t => {
  const destination = {mode:'folder',token:'custom-token',folder:'/Users/test/Media/Escolhidos'};
  for (const item of [photo('api-missing'), directVideo('api-missing')]) {
    await t.test(item.kind, async () => {
      const h = harness({destination});
      delete h.context.chrome.runtime.connectNative;
      h.context.fetch = async url => mediaResponse(url);
      await h.request('enqueue', {items:[item],skip:false}, socialSender);
      const state = await h.request('status');
      assert.equal(state.job.status,'paused');
      assert.equal(state.job.current.awaitingBrowserFallback,true);
      assert.equal(state.job.current.item.destination.token,destination.token);
      assert.equal(h.downloads.length,0);
    });
  }
});

test('fallback pelo navegador só começa após confirmação e mantém publicação no destino escolhido', async () => {
  const destination = {mode: 'folder', token: 'custom-token', folder: '/Users/test/Media/Escolhidos'};
  const h = harness({destination, nativeUnavailable: true});
  h.context.fetch = async url => mediaResponse(url);

  await h.request('enqueue', {items: [photo('one')], skip: false}, socialSender);
  await until(async () => (await h.request('status')).job?.current?.awaitingBrowserFallback === true);
  assert.equal(h.downloads.length, 0);

  const confirmation = await h.request('browser-fallback-confirm', {}, panelSender);
  assert.equal(confirmation.ok, true);
  assert.equal(h.downloads.length, 1);
  assert.equal(h.downloads[0].saveAs, false,
    'o item conserva a pasta persistente e não é convertido para modo ask');
  assert.match(h.downloads[0].filename, /^Media Collector Temporarios\//,
    'o fallback usa staging, aguardando publicação explícita no destino escolhido');

  const state = await h.request('status');
  assert.equal(state.job.done, 0,
    'iniciar o fallback pelo navegador não equivale a confirmar gravação na pasta final');
  assert.equal(state.job.current.item.destination.token, destination.token);
  assert.equal(h.db.downloadDestination.token, destination.token);
});


test('pasta personalizada antiga exige nova escolha antes de enfileirar', async () => {
  const destination = {mode: 'folder', token: 'old-token', folder: '/Users/test/Old'};
  const h = harness({destination});
  delete h.db.destinationHost56Confirmed;
  const result = await h.request('enqueue', {items: [photo('one')], skip: false}, socialSender);
  assert.match(result.error, /Escolha novamente/);
  assert.equal(h.downloads.length, 0);
  assert.equal(h.db.downloadDestination.token, 'old-token');
});

test('painel habilita seletor quando destino legado exige nova escolha', async () => {
  const h = harness({destination:{mode:'folder',token:'old-token',folder:'/Users/test/Old'}});
  delete h.db.destinationHost56Confirmed;
  h.context.chrome.runtime.sendNativeMessage = async (_host, message) => ({id:message.id,event:'done',destination:'documents'});
  const source = fs.readFileSync(path.join(root,'panel.js'),'utf8');
  const ask = source.slice(source.indexOf('async function askWorker('),source.indexOf('\nfunction report('));
  const refresh = source.slice(source.indexOf('async function refreshDestination()'),source.indexOf('\nasync function chooseSaveDestination('));
  const elements = Object.fromEntries(['destination-help','destination-command','destination-diagnostic','destination-choose','destination-downloads','destination-status'].map(id=>[id,{disabled:id==='destination-choose',checked:true}]));
  const panel = vm.createContext({
    chrome:{runtime:{id:'teste',sendMessage:message=>h.request(message.action,message,panelSender)}},
    $:id=>elements[id]
  });
  vm.runInContext(`let nativeDestination=false; ${ask}\n${refresh}`,panel);
  await vm.runInContext('refreshDestination()',panel);
  assert.equal(elements['destination-choose'].disabled,false);
  assert.equal(elements['destination-downloads'].checked,false);
  assert.match(elements['destination-status'].textContent,/Escolha novamente/);
  assert.match(elements['destination-command'].textContent,/install_56\.py/);
});

test('fila antiga com pasta personalizada não retoma após atualização', async () => {
  const destination = {mode: 'folder', token: 'old-token', folder: '/Users/test/Old'};
  const h = harness({destination});
  h.db.job = {status: 'paused', items: [{...photo('old'), destination}], next: 0, done: 0, failed: 0, errors: [], current: null, total: 1};
  const result = await h.request('pause', {}, panelSender);
  assert.match(result.error, /Cancele a fila antiga/);
  assert.equal(h.db.job.status, 'paused');
  assert.equal(h.db.job.destinationReselectionRequired, true);
  assert.equal(h.downloads.length, 0);
  assert.equal(h.nativeMessages.filter(m => m.action === 'stream-start').length, 0);
});


test('destino interno legado exige confirmação antes de enfileirar', async () => {
  const h = harness({destination: {mode: 'folder', token: 'documents', folder: '/Users/test/Documents/Media Collector/Mídias'}});
  delete h.db.destinationHost56Confirmed;
  const result = await h.request('enqueue', {items: [photo('default')], skip: false}, socialSender);
  assert.match(result.error, /Escolha novamente/);
  assert.equal(h.downloads.length, 0);
});

test('Downloads legado exige nova seleção e destino do navegador continua válido', async () => {
  const old = harness({destination:{mode:'folder',token:'downloads-token',folder:'/Users/test/Downloads',isDownloads:true}});
  delete old.db.destinationHost56Confirmed;
  assert.match((await old.request('enqueue',{items:[photo('old-downloads')]},socialSender)).error,/Escolha novamente/);
  assert.equal(old.downloads.length,0);
  const browser = harness({destination:{mode:'browser'}});
  delete browser.db.destinationHost56Confirmed;
  assert.equal((await browser.request('enqueue',{items:[photo('browser')]},socialSender)).ok,true);
  assert.equal(browser.downloads.length,1);
});

test('diagnóstico não grava e teste usa apenas a pasta persistida pelo painel',async()=>{
 const destination={mode:'folder',token:'pasta-autorizada',folder:'/tmp/MC'};
 const h=harness({destination}),calls=[];
 h.context.chrome.runtime.sendNativeMessage=async(host,m)=>{
  assert.equal(host,hostName);calls.push(m.action);
  if(m.action==='ping')return {id:m.id,event:'pong',protocol:57,ffmpeg:false};
  assert.equal(m.destination,destination.token);
  return {id:m.id,event:'done',folder:destination.folder,freeBytes:4096};
 };
 assert.ok((await h.request('destination-test',{},socialSender)).error);
 assert.equal((await h.request('destination-diagnose',{},panelSender)).compatible,true);
 assert.deepEqual(calls,['ping']);
 assert.equal((await h.request('destination-test',{destination:'outra'},panelSender)).freeBytes,4096);
 assert.deepEqual(calls,['ping','ping','destination-test']);
 assert.equal(h.downloads.length,0);
});
test('auxiliar antigo não recebe teste de gravação',async()=>{
 const h=harness({});
 h.context.chrome.runtime.sendNativeMessage=async(host,m)=>({id:m.id,event:'pong',version:2});
 assert.equal((await h.request('destination-diagnose',{},panelSender)).compatible,false);
 assert.match((await h.request('destination-test',{},panelSender)).error,/Atualize/);
});

test('403 autorizado vale apenas para o lote existente, preserva staging, publicação e destino',async()=>{
 const destination={mode:'folder',token:'custom-token',folder:'/Users/test/Media'};
 const h=harness({destination});
 h.context.fetch=async()=>new Response('denied',{status:403});
 const published=[];
 h.context.chrome.runtime.sendNativeMessage=async(host,msg)=>{
  assert.equal(msg.action,'publish-download');published.push(msg);
  return {event:'done',filename:destination.folder+'/'+msg.filename};
 };
 await h.request('enqueue',{items:[directVideo('a'),directVideo('b')]},socialSender);
 await until(()=>h.db.job?.status==='paused');
 const first=h.db.job.current.stageId;
 assert.equal(h.db.job.current.fallbackStatus,403);
 assert.equal(h.downloads.length,0);
 await h.request('browser-fallback-confirm',{batch:true},panelSender);
 await h.request('enqueue',{items:[directVideo('new')]},socialSender);
 for(const id of [1,2]){
  await until(()=>h.entries.has(id));
  const entry=h.entries.get(id);
  assert.equal(entry.opt.saveAs,false);
  assert.ok(entry.opt.filename.includes(h.db.job.current.stageId));
  Object.assign(entry,{filename:'/Users/test/Downloads/'+entry.opt.filename,mime:'video/mp4',fileSize:5});
  await h.changed(id,'complete');
  assert.equal(published[id-1].destination,destination.token);
 }
 await until(()=>h.db.job?.status==='paused');
 assert.equal(published[0].id,first);
 assert.equal(h.db.job.done,2);assert.equal(h.downloads.length,2);
});

test('retry-failed retoma só falhas uma vez e mantém o destino anterior',async()=>{
 const h=harness({destination:{mode:'browser'}});
 await h.request('download',{items:[photo('a'),photo('b')]},panelSender);
 await h.changed(1,'complete');
 await h.changed(2,'interrupted');
 assert.equal(h.db.job.retryCount,1);
 h.db.downloadDestination={mode:'folder',token:'other'};
 const r=await h.request('retry-failed',{},panelSender);
 assert.equal(r.count,1);assert.equal(h.downloads.length,3);
 assert.equal(h.downloads[2].url,photo('b').url);
 assert.equal(h.db.job.current.item.destination.mode,'browser');
 assert.ok((await h.request('retry-failed',{},panelSender)).error);
 await h.changed(3,'complete');
 assert.equal(h.db.job.retryCount,0);
});

test('fonte expirada só muda após confirmação no documento do mesmo player',async()=>{
 const h=harness({destination:{mode:'folder',token:'custom',folder:'/tmp/MC'}});
 const item={...directVideo('fresh'),tabId:4,documentId:'doc',player:'p1'};
 const fresh=item.url+'?token=renewed', calls=[];
 h.context.chrome.scripting={executeScript:async({target,args})=>{
  assert.equal(target.tabId,4);assert.equal(target.documentIds[0],'doc');
  assert.equal(args[0],'p1');assert.equal(args[1],item.url);
  return [{result:{url:fresh,format:'direct'}}];
 }};
 h.context.fetch=async url=>{
  calls.push(url);
  return url===fresh?new Response('video',{headers:{'content-type':'video/mp4'}}):new Response('',{status:410});
 };
 await h.request('enqueue',{items:[item]},socialSender);
 await until(()=>h.db.job?.status==='finished');
 assert.equal(h.db.job.done,1);
 assert.deepEqual(calls,[item.url,fresh]);
});

test('401 não concede autorização de lote e nova tentativa usa a mesma pasta',async()=>{
 const h=harness({destination:{mode:'folder',token:'custom',folder:'/tmp/MC'}});
 h.context.fetch=async()=>new Response('',{status:401});
 await h.request('enqueue',{items:[photo('one')]},socialSender);
 await until(()=>h.db.job?.status==='paused');
 assert.match(h.db.job.current.fallbackError,/sessão autorizada/);
 assert.ok((await h.request('retry-current',{},socialSender)).error);
 h.context.fetch=async()=>new Response('image',{headers:{'content-type':'image/png'}});
 await h.request('retry-current',{},panelSender);
 await until(()=>h.db.job?.status==='finished');
 assert.equal(h.nativeMessages.find(m=>m.action==='stream-start').destination,'custom');
 assert.equal(h.downloads.length,0);
});

test('Instagram MSE usa o destino pontual da aba e rejeita autorizações vencidas ou trocadas',async()=>{
 const h=harness({destination:{mode:'browser'}});
 h.context.ensureProcessor=async()=>{};
 h.context.processor=async()=>({ok:true});
 const sender={...socialSender,frameId:0,documentId:'doc'};
 const data={item:{postUrl:sender.url,grant:'test'},duration:5,tracks:['video/mp4']};
 const destination={mode:'folder',token:'custom'};
 for(const [tabId,expires] of [[7,0],[8,Date.now()+60000],[7,Date.now()+60000]]){
  await h.context.chrome.storage.session.set({'ig-destination:test':{tabId,expires,destination}});
  const response=await h.request('mse-prepare',data,sender);
  if(tabId!==7||!expires){assert.match(response.error,/expirado/);continue;}
  assert.ok(response.token,response.error);
  assert.equal(h.db.job.current.item.destination.token,'custom');
  assert.equal(h.db.job.current.item.grant,undefined);
 }
});

test('DASH do Reel preserva a pasta e identidade da alternativa MP4 após falha anterior à gravação',async()=>{
 const s=harness({destination:{mode:'browser'}});
 const processorCalls=[];
 vm.runInContext('ensureProcessor=async()=>{};processor=async msg=>{processorCalls.push(msg);return {ok:true};}',Object.assign(s.context,{processorCalls}));
 const sender={url:'https://www.instagram.com/reel/POST123/',tab:{id:7},frameId:0};
 const direct=directVideo('fallback');
 const item={...direct,id:'hd-post',postUrl:sender.url,url:'https://synthetic.cdninstagram.com/hd.mp4',format:'instagram-dash',fallbackUrl:direct.url,fallbackId:direct.id,fallbackWidth:720,fallbackHeight:1280,
  width:1080,height:1920,expectedCaptureWidth:1080,expectedCaptureHeight:1920,instagramDashTracks:[{kind:'video',url:'https://synthetic.cdninstagram.com/hd.mp4'}]};
 const wrong=await s.request('download',{items:[item]},{...sender,url:'https://www.instagram.com/reel/OTHER/'});
 assert.match(wrong.error,/desvinculada/);
 const start=await s.request('enqueue',{items:[item]},sender);
 assert.equal(start.ok,true);assert.equal(processorCalls[0].item.format,'instagram-dash');
 const {job}=await s.request('status');
 assert.equal(job.current.item.id,'hd-post');
 await s.request('stream-error',{token:job.current.token,error:'A origem entregou somente parte da mídia.'});
 const updated=(await s.request('status')).job;
 assert.equal(updated.current.item.id,direct.id);
 assert.equal(updated.current.item.url,direct.url);
 assert.equal(updated.current.item.width,720);
 assert.deepEqual(updated.current.item.destination,job.current.item.destination);
 assert.match(updated.lastFallback,/MP4/);
 assert.equal(updated.failed,0);
 assert.equal(s.downloads.length,1);
});
