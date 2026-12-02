const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const event = handlers => ({addListener(fn) { handlers.push(fn); }});

function harness(destination, history = {}) {
  const handlers = {message: [], webRequest: [], headers: [], removed: [], updated: [], changed: [], click: [], startup: [], installed: []};
  const db = {downloadDestination: structuredClone(destination), history: structuredClone(history)};
  const session = {};
  const processorCalls = [];
  const chrome = {
    webRequest: {onBeforeRequest: event(handlers.webRequest), onHeadersReceived: event(handlers.headers)},
    tabs: {onRemoved: event(handlers.removed), onUpdated: event(handlers.updated)},
    storage: {
      local: {
        async get(keys) {
          const names = typeof keys === 'string' ? [keys] : keys;
          return Object.fromEntries(names.filter(key => key in db).map(key => [key, structuredClone(db[key])]));
        },
        async set(value) { Object.assign(db, structuredClone(value)); },
        async remove(keys) { for (const key of typeof keys === 'string' ? [keys] : keys) delete db[key]; }
      },
      session: {
        async get(key) { return {[key]: structuredClone(session[key])}; },
        async set(value) { Object.assign(session, structuredClone(value)); },
        async remove(keys) { for (const key of typeof keys === 'string' ? [keys] : keys) delete session[key]; }
      }
    },
    runtime: {
      id: 'test-extension',
      getURL: file => `chrome-extension://test-extension/${file}`,
      onMessage: event(handlers.message), onStartup: event(handlers.startup), onInstalled: event(handlers.installed),
      async sendMessage(message) { processorCalls.push(structuredClone(message)); return {ok: true}; }
    },
    offscreen: {async hasDocument() { return true; }, async createDocument() {}},
    downloads: {onChanged: event(handlers.changed)},
    action: {onClicked: event(handlers.click)},
    contextMenus: {onClicked: event([]), create() {}},
    scripting: {}, windows: {}
  };
  const context = vm.createContext({chrome, URL, console, structuredClone, crypto, setTimeout, clearTimeout, AbortController, Uint8Array, btoa});
  context.importScripts = (...files) => files.map(file =>
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, {filename: file}));
  vm.runInContext(fs.readFileSync(path.join(root, 'background.js'), 'utf8'), context, {filename: 'background.js'});
  const request = (action, extra = {}, sender = {}) => new Promise(resolve =>
    handlers.message.at(-1)({target: 'worker', action, ...extra}, sender, resolve));
  return {context, request, db, processorCalls};
}

const cases = [
  {site: 'facebook.com', url: 'https://www.facebook.com/stories/alice/12345/'},
  {site: 'linkedin.com', url: 'https://www.linkedin.com/feed/update/urn:li:activity:12345/'}
];
const destinations = [
  {mode: 'folder', token: 'downloads-token', folder: '/Users/test/Downloads', isDownloads: true},
  {mode: 'folder', token: 'custom-token', folder: '/Users/test/Media/Escolhidos'}
];

for (const siteCase of cases) {
  test(`${siteCase.site}: captura MSE mantém destino selecionado e identidade por mídia`, async t => {
    for (const destination of destinations) {
      await t.test(destination.token, async () => {
        const h = harness(destination);
        const sender = {url: `https://www.${siteCase.site}/feed/`, tab: {id: 7}, frameId: 0, documentId: 'doc-1'};
        const reply = await h.request('mse-prepare', {
          item: {kind: 'video', format: 'mse', site: siteCase.site, postUrl: siteCase.url, post: '12345', mediaPosition: 2, width: 1280, height: 720, expectedAudio: true},
          duration: 12, tracks: ['video/mp4'], outputFormat: 'mp4'
        }, sender);

        assert.ok(reply.token);
        const status = await h.request('status', {}, {url: 'chrome-extension://test-extension/panel.html'});
        assert.equal(status.job.current.item.destination.token, destination.token);
        assert.equal(status.job.current.item.id, `mse:${siteCase.url}:2`);
        assert.equal(status.job.current.item.mediaPosition, 2);
        assert.equal(status.job.current.item.site, siteCase.site);
        assert.equal(status.job.current.item.format, 'mse');
        assert.deepEqual(h.processorCalls.map(message => message.action), ['mse-begin']);
      });
    }
  });
}

test('Facebook e LinkedIn: Baixar tudo ignora MSE já salvo com identidade legada', async t => {
  for (const siteCase of cases) {
    await t.test(siteCase.site, async () => {
      const h = harness({mode: 'folder', token: 'custom-token', folder: '/Users/test/Media/Escolhidos'});
      const captureId = `mse:${siteCase.url}`;
      const historyKey = h.context.MediaNativeStream.transferKey(captureId, 'history');
      h.db.history = {[historyKey]: 123};
      const reply = await h.request('mse-prepare', {
        item: {kind: 'video', format: 'mse', site: siteCase.site, postUrl: siteCase.url, mediaPosition: 2, width: 1280, height: 720, expectedAudio: true, skip: true},
        duration: 12, tracks: ['video/mp4'], outputFormat: 'mp4'
      }, {url: `https://www.${siteCase.site}/feed/`, tab: {id: 8}, frameId: 0, documentId: 'doc-2'});

      assert.equal(reply.skipped, true);
      assert.equal(h.processorCalls.length, 0);
      const status = await h.request('status', {}, {url: 'chrome-extension://test-extension/panel.html'});
      assert.equal(status.job, null);
    });
  }
});

test('MSE continua bloqueado quando a expectativa de áudio não está confirmada',async()=>{
 const h=harness({mode:'folder',token:'custom-token',folder:'/Users/test/Media/Escolhidos'});
 const sender={url:'https://www.facebook.com/feed/',tab:{id:19},frameId:0,documentId:'mse-doc'};
 const reply=await h.request('mse-prepare',{
  item:{kind:'video',format:'mse',site:'facebook.com',postUrl:'https://www.facebook.com/stories/alice/12345/',post:'12345',width:1280,height:720},
  duration:12,tracks:['video/mp4'],outputFormat:'mp4'
 },sender);
 assert.match(reply.error,/confirmar a presença ou ausência de áudio/);
 assert.equal(h.processorCalls.length,0);
 assert.equal((await h.request('status')).job,null);
});
