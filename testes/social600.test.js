const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const MediaCore=require('../core.js');
function instagram(path,records){
 const location=new URL(path,'https://www.instagram.com');
 const document={querySelectorAll:s=>s==='script[type="application/json"]'?[{textContent:JSON.stringify(records)}]:[]};
 const ctx={URL,location,document,MediaCore};
 const code=fs.readFileSync(require.resolve('../instagram-inline.js'),'utf8');
 vm.runInNewContext(code.slice(0,code.indexOf(' function scan(){'))+'globalThis.result={grid:collectionPath(),entries:embeddedCarousels()};})();',ctx);
 return ctx.result;
}
const record={code:'a',media_type:2,display_url:'https://cdninstagram.com/poster.jpg',video_versions:[
 {url:'https://cdninstagram.com/a.mp4?bytestart=0',width:1920,height:1080},
 {url:'https://cdninstagram.com/b.mp4',width:1280,height:720}]};
test('Salvos e marcados usam o vídeo inteiro vinculado, sem capa ou intervalo parcial',()=>{
 for(const path of ['/user/saved/all/','/user/tagged/','/saved/album/']){
  const result=instagram(path,[record,{...record,code:'z',drm_info:{}}]);
  assert.ok(result.grid);
  assert.equal(result.entries.size,1);
  assert.equal(result.entries.get('a')[0].url,record.video_versions[1].url);
 }
});
test('Stories seleciona somente o identificador exibido',()=>{
 const result=instagram('/stories/user/123/',[{...record,pk:'123'},{...record,pk:'124'}]);
 assert.deepEqual([...result.entries.keys()],['123']);
});
test('Reddit separa fontes completas dos segmentos e reconhece embed direto',()=>{
 const ctx={URL,MediaCore,document:{querySelectorAll:()=>[]},location:new URL('https://www.reddit.com/')};
 const code=fs.readFileSync(require.resolve('../reddit-inline.js'),'utf8');
 vm.runInNewContext(code.slice(0,code.indexOf(' async function download('))+'globalThis.collect=collect;})();',ctx);
 const post={getAttribute:()=>null,querySelectorAll:s=>s==='iframe[src]'?[{src:'https://example.org/clip.mp4'},{src:'https://example.org/fragment.m4s'}]:[]};
 const result=ctx.collect(post);
 assert.equal(result.sources.size,1);
 assert.ok(result.sources.has('https://example.org/clip.mp4'));
});
test('Reddit exige que o mesmo player permaneça no documento do embed',async()=>{
 const frame={src:'https://example.org/player'};
 const post={querySelectorAll:s=>s==='iframe[src]'?[frame]:[]};
 const item={kind:'video',url:'https://example.org/file.mp4',available:true,frameUrl:frame.src,frameId:1,player:'one',documentId:'initial',format:'direct'};
 let scanCount=0;
 const ctx={URL,MediaCore,document:{querySelectorAll:()=>[]},location:new URL('https://www.reddit.com/'),
  MediaInline:{confirm:async item=>item,retry:'changed'},
  chrome:{runtime:{sendMessage:async()=>({items:[{...item,documentId:++scanCount===4?'new':'initial'}]})}}};
 const code=fs.readFileSync(require.resolve('../reddit-inline.js'),'utf8');
 vm.runInNewContext(code.slice(0,code.indexOf(' async function download('))+'globalThis.read=embeddedVideo;})();',ctx);
 const read=()=>ctx.read(frame,post,()=>true,{post:'a'});
 assert.equal((await read()).url,item.url);
 await assert.rejects(read(),/changed/);
});
