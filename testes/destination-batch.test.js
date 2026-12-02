const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const hostName = 'com.media_collector.processor';
const panelSender = {url: 'chrome-extension://teste/panel.html'};
const socialSender = {url: 'https://www.instagram.com/p/POST123/', tab: {id: 7}};

function event(handlers, name) {
  return {addListener: fn => { handlers[name] = fn; }};
}

function harness({destination, nativeUnavailable = false, nativeError = 'Native host unavailable in test fixture.'}) {
  const db = {downloadDestination: structuredClone(destination)};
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
        if (message.action === 'destination-get') throw Error(nativeError);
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

test('destination-get preserva diagnóstico de host ausente ou ID recusado sem expor caminhos e tokens', async () => {
  const destination = {mode: 'folder', token: 'destination-secret-token', folder: '/Users/test/Downloads', isDownloads: true};
  const cases = [
    ['Specified native messaging host not found. /Users/test/Library/secret.json?token=secret-value', /host not found/i],
    ['Access to the specified native messaging host is forbidden. /Users/test/Library/secret.json?token=secret-value', /forbidden/i]
  ];
  for (const [nativeError, expected] of cases) {
    const h = harness({destination, nativeError});
    const result = await h.request('destination-get', {}, panelSender);
    assert.equal(result.available, false);
    assert.match(result.nativeError, expected);
    assert.equal(result.extensionId, 'teste');
    assert.equal(result.nativeHost, hostName);
    assert.equal(result.destination.mode, destination.mode);
    assert.equal(result.destination.token, destination.token);
    assert.equal(result.destination.folder, destination.folder);
    assert.equal(result.destination.isDownloads, destination.isDownloads);
    assert.doesNotMatch(result.nativeError, /secret-value|destination-secret-token|\/Users\/test/);
  }
});

function photo(id) {
  return {id: `photo-${id}`, url: `https://cdn.instagram.com/${id}.jpg`, available: true,
    kind: 'image', site: 'instagram.com', page: 'creator', post: 'POST123'};
}

function directVideo(id) {
  return {id: `video-${id}`, url: `https://cdn.instagram.com/${id}.mp4`, available: true,
    kind: 'video', format: 'direct', output:'original', mp4Direct: true, expectedBytes: 5, expectedAudio: true, width: 720, height: 720,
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
