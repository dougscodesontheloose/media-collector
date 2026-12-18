const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('processador escolhe qualidade recebida sem acesso ao armazenamento', async () => {
 const code = fs.readFileSync(path.join(__dirname, '..', 'processor.js'), 'utf8');
 const fn = code.slice(code.indexOf('async function resolveTracks('), code.indexOf('\nasync function checkpoint('));
 let selected;
 const ctx = vm.createContext({
  chrome: {runtime: {}},
  StreamTools: {
   inspect: async () => [{id: '720', height: 720}, {id: '1080', height: 1080}],
   resolve: async (_url, _format, quality) => {selected = quality; return [[{url: 'https://example.test/video'}]];}
  },
  MediaCore: {preferredQuality: (options, limit) => options.find(o => o.height === Number(limit))}
 });
 vm.runInContext(fn, ctx);
 const result = await ctx.resolveTracks({url: 'https://example.test/video.m3u8', format: 'hls', preferredVideoQuality: '720'});
 assert.equal(selected, '720');
 assert.equal(result[0][0].url, 'https://example.test/video');
});
