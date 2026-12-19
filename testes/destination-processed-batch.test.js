const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const destination = {
  mode: 'folder', token: 'selected-folder-token',
  folder: '/Users/test/Media/Escolhidos'
};
const panelSender = {url: 'chrome-extension://teste/panel.html'};

function event(handlers, name) {
  return {addListener: fn => { handlers[name] = fn; }};
}

function harness({nativeUnavailable = false} = {}) {
  const db = {downloadDestination: structuredClone(destination)};
  const session = {};
  const handlers = {};
  const downloads = [];
  const nativeMessages = [];
  const processorMessages = [];
  const nativeTargets = new Map();
  let nextDownloadId = 0;

  const chrome = {
    webRequest: {onBeforeRequest: event(handlers, 'before'), onHeadersReceived: event(handlers, 'headers')},
    tabs: {
      onRemoved: event(handlers, 'removed'), onUpdated: event(handlers, 'updated'),
      async get() { return {url: 'https://www.reddit.com/r/example/comments/post/'}; }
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
        return id;
      },
      async search() { return []; },
      async pause() {}, async resume() {}, async cancel() {}, async removeFile() {}
    },
    offscreen: {
      async hasDocument() { return false; },
      async createDocument() { return true; }
    },
    action: {onClicked: event(handlers, 'click')},
    runtime: {
      onMessage: event(handlers, 'message'), onStartup: event(handlers, 'startup'),
      onInstalled: event(handlers, 'installed'), onConnect: event(handlers, 'connect'),
      id: 'teste', getURL: file => `chrome-extension://teste/${file}`,
      async sendMessage(message) {
        if (message.target === 'processor') {
          processorMessages.push(structuredClone(message));
          if (message.action === 'inspect-stream') return {
            qualities: [{id: '0', width: 720, height: 1280, expectedAudio: true}], expectedAudio: true
          };
          return {ok: true};
        }
        return {ok: true};
      },
      async sendNativeMessage(_host, message) {
        nativeMessages.push({api: 'sendNativeMessage', ...structuredClone(message)});
        if (message.action === 'destination-get') {
          return {event: 'done', destination: destination.token, folder: destination.folder};
        }
        if (message.action === 'stream-status') {
          return {id: message.id, event: 'stream-status', status: 'unknown'};
        }
        throw Error('Native host unavailable in test fixture.');
      },
      connectNative() {
        if (nativeUnavailable) throw Error('Specified native messaging host not found.');
        const listeners = new Set();
        const nativePort = {
          onMessage: {
            addListener(fn) { listeners.add(fn); },
            removeListener(fn) { listeners.delete(fn); }
          },
          onDisconnect: {addListener() {}, removeListener() {}},
          postMessage(message) {
            nativeMessages.push(structuredClone(message));
            let reply;
            if (message.action === 'stream-start') {
              nativeTargets.set(message.id, {...message, offset: 0});
              reply = {event: 'stream-ready', offset: 0};
            } else if (message.action === 'stream-append') {
              const target = nativeTargets.get(message.id);
              const offset = target.offset + Buffer.from(message.data, 'base64').length;
              nativeTargets.set(message.id, {...target, offset});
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
        return nativePort;
      }
    },
    scripting: {}, windows: {},
    contextMenus: {onClicked: event(handlers, 'contextImage'), create() {}},
    notifications: {async create() {}}
  };

  const context = vm.createContext({
    chrome, URL, console, structuredClone, crypto, setTimeout, clearTimeout,
    AbortController, Uint8Array, btoa, Response, TextEncoder, TextDecoder, Buffer
  });
  context.importScripts = (...files) => files.map(file =>
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, {filename: file}));
  vm.runInContext(fs.readFileSync(path.join(root, 'background.js'), 'utf8'), context, {filename: 'background.js'});

  const request = (action, extra = {}, sender = {}) => new Promise(resolve =>
    handlers.message({target: 'worker', action, ...extra}, sender, resolve));
  return {context, request, db, downloads, nativeMessages, processorMessages};
}

function processedStream(format, id) {
  const extension = format === 'hls' ? 'm3u8' : 'mpd';
  return {
    id: `video-${format}`,
    url: `https://v.redd.it/${id}/playlist.${extension}`,
    available: true,
    kind: 'video',
    format,
    output: 'mp4',
    site: 'reddit.com',
    page: 'post',
    post: 'post-123',
    width: 720,
    height: 1280,
    duration: 48,
    expectedAudio: true,
    label: `${format.toUpperCase()} com faixa de áudio separada`
  };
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

test('HLS e DASH processados com áudio separado são publicados na pasta escolhida sem prompt por mídia', async () => {
  const h = harness();
  const outputs = new Map([
    ['video-hls', {blobUrl: 'blob:chrome-extension://teste/hls'}],
    ['video-dash', {blobUrl: 'blob:chrome-extension://teste/dash'}]
  ]);
  h.context.fetch = async url => {
    assert.match(url, /^blob:chrome-extension:\/\/teste\/(hls|dash)$/);
    return new Response(Buffer.from('playable-mp4'), {
      headers: {'content-type': 'video/mp4', 'content-length': '12'}
    });
  };

  const queued = await h.request('download', {
    items: [processedStream('hls', 'asset-hls'), processedStream('dash', 'asset-dash')],
    outputFormat: 'mp4',
    destination: {mode: 'folder', token: destination.token, folder: destination.folder}
  }, panelSender);
  assert.equal(queued.ok, true);

  for (const [index, [id, format]] of [['video-hls', 'hls'], ['video-dash', 'dash']].entries()) {
    await until(() => h.processorMessages.some(message =>
      message.action === 'start' && message.item?.id === id));
    const task = h.processorMessages.find(message => message.action === 'start' && message.item?.id === id);
    assert.equal(task.item.format, format);
    assert.equal(task.item.expectedAudio, true,
      'o processador recebe que o post deve conter áudio, inclusive com áudio em faixa separada');

    const processed = outputs.get(id);
    await h.request('stream-ready', {
      token: task.token,
      blobUrl: processed.blobUrl,
      extension: 'mp4',
      inspection: {duration: 48, video: true, audio: true, audioExpected: 'present'}
    });
    await until(async () => (await h.request('status')).job?.done >= index + 1);
  }

  const state = await h.request('status');
  const starts = h.nativeMessages.filter(message => message.action === 'stream-start');
  const finishes = h.nativeMessages.filter(message => message.action === 'stream-finish');
  assert.equal(state.job.done, 2);
  assert.equal(state.job.failed, 0);
  assert.equal(starts.length, 2);
  assert.equal(finishes.length, 2);
  assert.deepEqual(starts.map(message => message.destination), [destination.token, destination.token]);
  assert.deepEqual(starts.map(message => message.expectedAudio), [true, true]);
  assert(starts.every(message => message.filename.endsWith('.mp4')));
  assert(finishes.every(message => message.id));
  assert(state.job.lastSavedPath.startsWith(destination.folder + path.sep));
  assert.equal(h.downloads.length, 0,
    'mídia processada vai ao host nativo sem pedir destino individual no navegador');
  assert.equal(h.db.downloadDestination.token, destination.token);
});

test('falha do auxiliar após processar HLS pausa o lote sem trocar o destino nem abrir prompt por mídia', async () => {
  const h = harness({nativeUnavailable: true});
  h.context.fetch = async () => new Response(Buffer.from('processed-mp4'), {
    headers: {'content-type': 'video/mp4', 'content-length': '13'}
  });

  const queued = await h.request('download', {
    items: [processedStream('hls', 'asset-hls')],
    outputFormat: 'mp4',
    destination: {mode: 'folder', token: destination.token, folder: destination.folder}
  }, panelSender);
  assert.equal(queued.ok, true);
  await until(() => h.processorMessages.some(message => message.action === 'start'));
  const task = h.processorMessages.find(message => message.action === 'start');
  await h.request('stream-ready', {
    token: task.token,
    blobUrl: 'blob:chrome-extension://teste/processed',
    extension: 'mp4',
    inspection: {duration: 48, video: true, audio: true, audioExpected: 'present'}
  });

  await until(async () => (await h.request('status')).job?.current?.awaitingBrowserFallback === true);
  const state = await h.request('status');
  assert.equal(state.job.status, 'paused');
  assert.equal(state.job.done, 0);
  assert.equal(state.job.current.item.destination.token, destination.token);
  assert.equal(h.db.downloadDestination.token, destination.token);
  assert.equal(h.downloads.length, 0,
    'a falha do auxiliar não inicia download do navegador nem diálogo por arquivo');
  assert.equal(h.nativeMessages.filter(message => message.action === 'stream-start').length, 0);
});

const reelSender = {url: 'https://www.instagram.com/reel/SYNTHETIC/', tab: {id: 123}, frameId: 0};
const reelItem = {
  id: 'synthetic-hd', url: 'https://synthetic.cdninstagram.com/hd.mp4',
  fallbackId: 'synthetic-sd', fallbackUrl: 'https://synthetic.cdninstagram.com/sd.mp4',
  kind: 'video', available: true, format: 'instagram-dash', site: 'instagram.com',
  post: 'SYNTHETIC', postUrl: reelSender.url,
  width: 1080, height: 1920, fallbackWidth: 720, fallbackHeight: 1280,
  expectedCaptureWidth: 1080, expectedCaptureHeight: 1920, duration: 48, expectedAudio: true,
  instagramDashTracks: [
    {kind: 'video', url: 'https://synthetic.cdninstagram.com/hd.mp4'},
    {kind: 'audio', url: 'https://synthetic.cdninstagram.com/audio.mp4'}
  ]
};

test('DASH de Reel: os dois caminhos de entrada rejeitam outro post e painel sem Reel confirmado', async () => {
  const h = harness();
  for (const action of ['download', 'enqueue']) {
    const wrongPost = await h.request(action, {items: [reelItem]},
      {...reelSender, url: 'https://www.instagram.com/reel/OTHER/'});
    assert.match(wrongPost.error, /desvinculada/i);
    const wrongOrigin = await h.request(action, {items: [reelItem]},
      {...reelSender, url: 'https://invalid.test/reel/SYNTHETIC/'});
    assert.match(wrongOrigin.error, /sem publicação autorizada/i);
    const wrongTab = await h.request(action, {items: [reelItem], tabId: 123}, panelSender);
    assert.match(wrongTab.error, /sem publicação autorizada/i);
  }
  assert.equal(h.processorMessages.length, 0);
  assert.equal(h.downloads.length, 0);
});

test('DASH de Reel: falha antes da publicação usa MP4 do mesmo post e mantém destino, duração e contagem', async () => {
  const h = harness();
  h.context.chrome.tabs.get = async () => ({url: reelSender.url});
  const queued = await h.request('enqueue', {items: [reelItem], tabId: 123, outputFormat: 'quicktime',
    destination: {mode: 'folder', token: destination.token, folder: destination.folder}}, panelSender);
  assert.equal(queued.ok, true, queued.error);
  const first = h.processorMessages.find(message => message.action === 'start');
  assert.equal(first.item.format, 'instagram-dash');
  await h.request('stream-error', {token: first.token, error: 'A origem entregou somente parte da mídia.'});
  const starts = h.processorMessages.filter(message => message.action === 'start');
  assert.equal(starts.length, 2);
  const fallback = starts[1].item;
  assert.equal(fallback.url, reelItem.fallbackUrl);
  assert.equal(fallback.id, reelItem.fallbackId);
  assert.equal(fallback.width, 720);
  assert.equal(fallback.height, 1280);
  assert.equal(fallback.duration, 48);
  assert.equal(fallback.expectedAudio, true);
  assert.equal(fallback.destination.token, destination.token);
  assert.equal(fallback.expectedCaptureWidth, undefined);
  const state = await h.request('status');
  assert.equal(state.job.total, 1);
  assert.equal(state.job.done, 0);
  assert.equal(state.job.failed, 0);
  assert.match(state.job.lastFallback, /MP4 direto/);
  assert.equal(h.downloads.length, 0);
});

test('DASH de Reel: proteção, falta de autorização ou cancelamento não iniciam a alternativa MP4', async () => {
  for (const error of ['Este vídeo usa proteção de mídia.', 'O site recusou o acesso à mídia (HTTP 401).', 'Processamento cancelado.']) {
    const h = harness();
    h.context.chrome.tabs.get = async () => ({url: reelSender.url});
    const queued = await h.request('enqueue', {items: [reelItem], tabId: 123, outputFormat: 'quicktime',
      destination: {mode: 'folder', token: destination.token, folder: destination.folder}}, panelSender);
    assert.equal(queued.ok, true, queued.error);
    const first = h.processorMessages.find(message => message.action === 'start');
    await h.request('stream-error', {token: first.token, error});
    const state = await h.request('status');
    assert.equal(h.processorMessages.filter(message => message.action === 'start').length, 1);
    assert.equal(state.job.failed, 1);
    assert.equal(state.job.done, 0);
    assert.equal(h.downloads.length, 0);
  }
});
