const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const MediaCore=require('../core.js');
const code=fs.readFileSync(require.resolve('../instagram-inline.js'),'utf8');
const url=file=>'https://synthetic.cdninstagram.com/'+file;
async function read(children,links=['A'],tagName='ARTICLE'){
 const location=new URL('https://www.instagram.com/p/A/');
 const post={code:'A',carousel_media:children};
 const document={querySelectorAll:selector=>selector==='script[type="application/json"]'?[{textContent:JSON.stringify(post)}]:[]};
 const scope={tagName,querySelectorAll:selector=>selector==='a[href]'?links.map(id=>new URL('/p/'+id+'/',location)):[]};
 const context={URL,location,MediaCore,document};
 vm.runInNewContext(code.slice(0,code.indexOf(' async function inventoryLoaded('))+'globalThis.result=scope=>linkedChildren(embeddedCarousels(),scope,postInfo(scope));})();',context);
 return context.result(scope);
}
const photo={media_type:1,display_url:url('photo.jpg')};
const video={media_type:2,video_url:url('film.mp4')};
test('uma foto com lista vazia de vídeos não elimina o vídeo vizinho',async()=>{
 const items=await read([{...photo,video_versions:[]},video]);
 assert.deepEqual(Array.from(items||[],i=>[i.kind,i.mediaPosition]),[['image',1],['video',2]]);
});
test('o tamanho original do slide não promove uma variante sem resolução declarada',async()=>{
 const items=await read([photo,{media_type:2,original_width:1920,original_height:1080,video_versions:[
  {url:url('unrated.mp4')},{url:url('low.mp4'),width:320,height:180},{url:url('best.mp4'),width:1280,height:720}]}]);
 assert.equal(items[1].url,url('best.mp4'));
 assert.equal(items[1].height,720);
});
test('preserva vínculo, ignora capas de vídeo e não aceita links conflitantes',async()=>{
 assert.equal(await read([photo,video],['A','B']),null);
 assert.equal(await read([photo,{media_type:2,video_versions:[],display_url:url('poster.jpg')}]),null);
});
test('a mídia direta sem variantes mantém os metadados de tamanho',async()=>{
 const items=await read([photo,{...video,dimensions:{width:720,height:1280}}]);
 assert.equal(items[1].height,1280);
});
test('Reel usa snapshot completo de maior resolução e conserva MP4 se incompleto',async()=>{
 const el={currentSrc:'blob:reel',videoWidth:1080,videoHeight:1920,isConnected:true};
 const direct={width:720,height:1280};
 const snapshot={blob:el.currentSrc};
 let selected;
 const context={document:{querySelectorAll:()=>[]},chrome:{storage:{local:{get:async()=>({})}}},MediaInline:{},MediaCapture:{waitForSnapshot:async()=>snapshot,download:async(...args)=>{selected=args.at(-1);assert.equal(args[1].expectedCaptureWidth,1080);assert.equal(args[1].expectedCaptureHeight,1920);}}};
 vm.runInNewContext(code.slice(0,code.indexOf(' async function currentMedia('))+'toast=()=>{};globalThis.pick=preferReelCapture;})();',context);
 assert.equal(await context.pick(el,direct,{},()=>true),true);
 assert.equal(selected,snapshot);
 context.MediaCapture.waitForSnapshot=async()=>{throw Error('incompleto');};
 let reason;
 assert.equal(await context.pick(el,direct,{},()=>true,value=>{reason=value;}),false);
 assert.equal(reason,'incompleto');
 context.MediaCapture.waitForSnapshot=async()=>{throw Error('Este vídeo usa proteção e não pode ser processado.');};
 await assert.rejects(context.pick(el,direct,{},()=>true),/proteção/);
 context.MediaCapture.waitForSnapshot=async(_video,_stopped,onWait,validate)=>{onWait();validate();return snapshot;};
 assert.equal(await context.pick(el,direct,{},()=>true),true);
 context.MediaCapture.download=async()=>{throw Error('A resolução do Reel capturado não corresponde à resolução identificada no player.');};
 assert.equal(await context.pick(el,direct,{},()=>true,value=>{reason=value;}),false);
 assert.match(reason,/resolução/);
 context.MediaCapture.download=async()=>{throw Error('Destino indisponível');};
 await assert.rejects(context.pick(el,direct,{},()=>true),/Destino indisponível/);
 selected=null;
 context.chrome.storage.local.get=async()=>({preferredVideoQuality:'720'});
 context.MediaCapture.waitForSnapshot=async()=>snapshot;
 assert.equal(await context.pick(el,direct,{},()=>true),false);
 assert.equal(selected,null);
 context.chrome.storage.local.get=async()=>({});
 await assert.rejects(context.pick(el,direct,{},()=>false));
});

test('permalink em MAIN associa vinte mídias ao post apesar de recomendações laterais',async()=>{
 const children=Array.from({length:20},(_,i)=>i%2?{media_type:2,video_url:url(i+'.mp4')}:{media_type:1,display_url:url(i+'.jpg')});
 const items=await read(children,['B','A','C'],'MAIN');
 assert.equal(items.length,20);
 assert.equal(items.every((item,i)=>item.post==='A'&&item.mediaPosition===i+1),true);
 assert.equal(await read(children,['B','C'],'MAIN'),null);
 assert.equal(await read(children,['A','B'],'ARTICLE'),null);
});

test('consulta o permalink autorizado quando a página não contém a lista completa',async()=>{
 const location=new URL('https://www.instagram.com/p/A/?img_index=5');
 const children=[photo,video];
 const html='<script type="application/json">'+JSON.stringify({code:'A',carousel_media_count:2,carousel_media:children})+'</script>';
 const document={querySelectorAll:()=>[]};
 let calls=0;
 const context={URL,location,document,MediaCore,AbortSignal,fetch:async(target,options)=>{
  calls++;
  assert.equal(target.href,'https://www.instagram.com/p/A/');
  assert.equal(options.credentials,'same-origin');
  assert.equal(options.redirect,'error');
  return {ok:true,headers:{get:()=> 'text/html'},text:async()=>html};
 }};
 vm.runInNewContext(code.slice(0,code.indexOf(' async function carousel(scope)'))+
  'incomplete=()=>true;globalThis.complete=completePostIndex;})();',context);
 assert.equal((await context.complete({post:'A'},{},()=>true)).get('A').length,2);
 assert.equal((await context.complete({post:'A'},{},()=>false)).has('A'),false);
 assert.equal(calls,2);
});

test('Reel escolhe uma única fonte DASH de qualidade superior com alternativa MP4 identificável',()=>{
 const direct={id:'reel-direct',kind:'video',url:url('direct.mp4'),width:720,height:1280};
 const hd={width:1080,height:1920,tracks:[{url:url('hd.mp4'),kind:'video'},{url:url('audio.mp4'),kind:'audio'}],expectedAudio:true,duration:10};
 const context={document:{querySelectorAll:()=>[]},MediaCore:{instagramDashManifest:(_xml,quality)=>quality==='720'?{...hd,width:720,height:1280}:hd}};
 vm.runInNewContext(code.slice(0,code.indexOf(' async function currentMedia('))+'globalThis.pick=reelDashCandidate;})();',context);
 const item=context.pick(direct,'<MPD/>','max');
 assert.equal(item.format,'instagram-dash');assert.equal(item.url,url('hd.mp4'));
 assert.equal(item.fallbackUrl,direct.url);assert.equal(item.fallbackId,direct.id);
 assert.equal(item.fallbackWidth,720);assert.equal(item.width,1080);
 assert.equal(item.id,'reel-direct:dash:1080x1920');
 assert.equal(context.pick(direct,'<MPD/>','720'),null);
 assert.throws(()=>context.pick(direct,'<ContentProtection/>','max'),/proteção/);
});
