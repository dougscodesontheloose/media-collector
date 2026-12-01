const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(root,'social-inline.js'),'utf8');

function fakeVideo(src){
 return {tagName:'VIDEO',currentSrc:src,src,videoWidth:1280,videoHeight:720,mediaKeys:null,isConnected:true,
  getAttribute(name){return name==='src'?src:null;},closest(){return null;},querySelectorAll(){return [];},
  getBoundingClientRect(){return {width:200,height:200,left:0,top:0,right:200,bottom:200};}};
}
function fakeImage(src){
 return {tagName:'IMG',currentSrc:src,src,naturalWidth:800,naturalHeight:800,width:800,height:800,isConnected:true,
  alt:'',getAttribute(name){return name==='src'?src:null;},closest(){return null;},
  getBoundingClientRect(){return {width:200,height:200,left:0,top:0,right:200,bottom:200};}};
}

async function runBatch(cancelledByUser){
 const videos=[fakeVideo('blob:first'),fakeVideo('blob:second'),fakeVideo('https://cdn.example/direct.mp4')];
 const image=fakeImage('https://cdn.example/photo.jpg');
 const media=[...videos,image],postUrl='https://www.facebook.com/douglas/posts/12345/';
 const anchor={href:postUrl,getAttribute(name){return name==='href'?postUrl:null;}};
 const listeners={},notices=[],messages=[],scope={isConnected:true,
  classList:{add(){},remove(){}},matches(){return false;},closest(){return null;},contains(element){return media.includes(element);},
  getAttribute(name){return name==='data-pagelet'?'FeedUnit_12345':null;},
  getBoundingClientRect(){return {width:500,height:500,left:0,top:0,right:500,bottom:500};},
  querySelectorAll(selector){
   if(selector==='a[href]')return [anchor];
   if(selector==='img,video')return media;
   if(selector==='video')return videos;
   return [];
  },append(button){this.button=button;}
 };
 const document={baseURI:postUrl,documentElement:{},body:{append(node){notices.push(node.textContent);}},
  querySelectorAll(selector){return selector.startsWith('.mc-social-')?[]:selector.includes('data-pagelet')?[scope]:[];},
  querySelector(){return null;},
  createElement(){return {className:'',classList:{add(){}},setAttribute(){},addEventListener(type,fn){listeners[type]=fn;},remove(){}};}
 };
 const context={document,location:{href:postUrl,hostname:'www.facebook.com',origin:'https://www.facebook.com',pathname:'/douglas/posts/12345/'},
  window:{innerWidth:1000,innerHeight:1000,addEventListener(){}},innerWidth:1000,innerHeight:1000,
  getComputedStyle(){return {display:'block',visibility:'visible',opacity:'1'};},
  URL,Map,Set,MutationObserver:class{observe(){}},setTimeout(){return 1;},clearTimeout(){},
  MediaCore:{absolute(raw,base){try{if(typeof raw!=='string'||!raw)return null;const value=new URL(raw,base);return /^https?:$/.test(value.protocol)?value.href:null;}catch{return null;}},
   bestSource(raw){return raw||'';},key(url){const value=new URL(url);value.hash='';return value.href;}},
  MediaAdapters:{select(){return{id:'facebook'};}},
  MediaInline:{retry:'A mídia mudou.',sourceOf(video){return video.currentSrc||video.src;},confirm:async item=>item,errorMessage(error){return error?.message||'Falha';}},
  MediaCapture:{async download(){context.captureCalls++;throw Error('erro local de captura');}},captureCalls:0,
  chrome:{runtime:{async sendMessage(message){messages.push(message);if(message.action==='status')return messages.filter(item=>item.action==='status').length===1?{job:null}:{job:{status:'cancelled',cancelledByUser}};return{ok:true};}}}
 };
 context.globalThis=context;
 vm.runInContext(source,vm.createContext(context));
 assert.ok(scope.button,'o botão de publicação deve ser inserido');
 assert.equal(typeof listeners.click,'function','o controle da publicação deve instalar o clique');
 listeners.click({isTrusted:true,preventDefault(){},stopPropagation(){}});
 for(let i=0;i<100&&!notices.some(text=>text.includes('Lote cancelado')||text.includes('Resultado parcial'));i++)await new Promise(resolve=>setImmediate(resolve));
 return {captureCalls:context.captureCalls,messages,notices};
}

test('cancelamento do usuário interrompe o lote social antes de outras capturas e do enqueue direto',async()=>{
 const result=await runBatch(true);
 assert.equal(result.captureCalls,1,'a segunda captura não deve iniciar');
 assert.equal(result.messages.filter(message=>message.action==='enqueue').length,0,'mídias diretas não devem entrar na fila após cancelamento');
 assert.match(result.notices.at(-1),/Lote cancelado/);
});

test('falha local sem marcador de cancelamento mantém a continuação parcial',async()=>{
 const result=await runBatch(false);
 assert.equal(result.captureCalls,2,'falha por item não deve ser confundida com cancelamento solicitado');
 const enqueue=result.messages.find(message=>message.action==='enqueue');
 assert.ok(enqueue);assert.equal(enqueue.items.length,2,'foto e vídeo direto elegíveis ainda podem ser enfileirados');
 assert.match(result.notices.at(-1),/Resultado parcial/);
});
