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

test('captura HD rejeita fonte ou saída menor que o player',()=>{
 const code=fs.readFileSync(path.join(__dirname,'..','processor.js'),'utf8');
 const fn=code.slice(code.indexOf('function verifyCaptureResolution('),code.indexOf('function outputSpec('));
 const ctx=vm.createContext({});
 vm.runInContext(fn,ctx);
 const item={format:'mse',expectedCaptureWidth:1080,expectedCaptureHeight:1920};
 assert.doesNotThrow(()=>ctx.verifyCaptureResolution(item,[{codec_type:'video',width:1080,height:1920}]));
 assert.throws(()=>ctx.verifyCaptureResolution(item,[{codec_type:'video',width:720,height:1280}]),/resolução/);
 assert.throws(()=>ctx.verifyCaptureResolution(item,[{codec_type:'video'}]),/resolução/);
 assert.doesNotThrow(()=>ctx.verifyCaptureResolution({format:'mse'},[{codec_type:'video',width:720,height:1280}]));
});

test('DASH do Reel reúne dois objetos completos autorizados, rejeitando URL externa/intervalo',async()=>{
 const code=fs.readFileSync(path.join(__dirname,'..','processor.js'),'utf8');
 const fn=code.slice(code.indexOf('async function resolveTracks('),code.indexOf('\nasync function checkpoint('));
 const ctx=vm.createContext({URL});
 vm.runInContext(fn,ctx);
 const video='https://synthetic.cdninstagram.com/video.mp4?signature=x';
 const audio='https://synthetic.fbcdn.net/audio.mp4?signature=y';
 const item={format:'instagram-dash',instagramDashTracks:[{kind:'video',url:video},{kind:'audio',url:audio}]};
 const tracks=await ctx.resolveTracks(item);
 assert.deepEqual(JSON.parse(JSON.stringify(tracks)),[[{url:video}],[{url:audio}]]);
 await assert.rejects(ctx.resolveTracks({...item,instagramDashTracks:[{kind:'video',url:video+'&bytestart=0'}]}),/inválido/);
 await assert.rejects(ctx.resolveTracks({...item,instagramDashTracks:[{kind:'video',url:'https://unrelated.test/video.mp4'}]}),/inválido/);
});
