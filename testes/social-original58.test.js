const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const MediaCore=require('../core.js');
const script=name=>fs.readFileSync(require.resolve('../'+name+'.js'),'utf8');
function gallery(images){
 const document={querySelectorAll:()=>[]};
 const ctx={URL,MediaCore,document,location:new URL('https://www.reddit.com/')};
 vm.runInNewContext(script('reddit-inline').split(' function scan()')[0]+'globalThis.collect=collect;})();',ctx);
 return Array.from(ctx.collect({
   getAttribute:key=>key==='permalink'?'/comments/abc/':null,
   querySelectorAll:key=>key==='img'?images:[]
 }).items,item=>item.url);
}
const img=(currentSrc,attrs={})=>({currentSrc,getAttribute:key=>attrs[key]});
test('galeria prefere o original declarado mesmo quando a prévia aparece primeiro',()=>{
 const preview='https://preview.redd.it/a.jpg?width=160', original='https://i.redd.it/a.jpg';
 const lazy='https://i.redd.it/b.png';
 assert.deepEqual(gallery([img(preview),img('',{'data-src':lazy}),img(original)]),[original,lazy]);
});
test('galeria respeita variantes da mesma imagem e recusa credenciais e hosts externos',()=>{
 const preview='https://preview.redd.it/a.jpg?width=160', original='https://i.redd.it/a.jpg';
 const set=original+' 1200w, https://i.redd.it/other.jpg 2000w';
 assert.deepEqual(gallery([img(preview,{srcset:set}),img('https://user@i.redd.it/d.png'),img('https://invalid.example/f.jpg')]),[original]);
});
test('ponte aceita parâmetro de codec e preserva exclusão de segmentos',()=>{
 const ctx={URL,window:{},location:new URL('https://x.com/')};
 vm.runInNewContext(script('traffic-bridge').split(' function playerVariant(')[0]+'globalThis.variant=variant;})();',ctx);
 const v={url:'https://video.twimg.com/vid/test.mp4',content_type:'video/mp4; codecs="avc1"'};
 assert.equal(ctx.variant(v)?.format,'direct');
 assert.equal(ctx.variant({...v,url:v.url+'?range=1-2'}),null);
});
