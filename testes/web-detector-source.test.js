const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
require('../observed-media.js');
const {bindUniqueTemporaryPlayer}=globalThis.ObservedMedia;

const source=fs.readFileSync(path.join(__dirname,'..','web-detector.js'),'utf8');

function setup(){
 const labels={slide:'Slide 1 of 2',control:''};
 const activeNodes=[];
 const location={hostname:'x.com',origin:'https://x.com',pathname:'/alice/status/123',href:'https://x.com/alice/status/123'};
 let downloads=0;
 const document={baseURI:location.href,querySelectorAll(selector){return selector==='video,audio'?[video]:[];}};
 const link={href:location.href};
 const label={getAttribute(name){return name==='aria-label'?labels.slide:null;},title:''};
 const control={getAttribute(name){return name==='aria-label'?labels.control:null;},title:''};
 const article={querySelectorAll(selector){
  if(selector==='*')return [];
  if(selector.includes('/status/'))return [link];
  if(selector.includes('aria-current')||selector.includes('aria-selected')||selector.includes('data-state'))return activeNodes;
  if(selector.includes('aria-label')||selector.includes('aria-roledescription'))return [label,control];
  if(selector==='video,img,iframe')return [video];
  return [];
 }};
 const video={tagName:'VIDEO',currentSrc:'blob:https://x.com/reused',src:'',duration:24,ended:false,readyState:4,
  videoWidth:1280,videoHeight:720,mediaKeys:null,isConnected:true,clientWidth:640,clientHeight:360,
  getAttribute(){return null;},querySelectorAll(){return [];},closest(){return article;},getRootNode(){return document;}};
 document.__video=video;
 const captureState={defer:false,finish:null};
 const context=vm.createContext({URL,Set,Map,WeakMap,Number,String,RegExp,JSON,crypto:require('node:crypto'),
  document,location,innerWidth:1200,innerHeight:900,setTimeout,clearTimeout,
  MediaCapture:{download(...args){downloads++;const ensureCurrent=args[7];
   if(captureState.defer)return new Promise((resolve,reject)=>{captureState.finish=()=>{try{ensureCurrent?.();resolve({ok:true});}catch(error){reject(error);}};});
   ensureCurrent?.();return Promise.resolve({ok:true});}}});
 context.globalThis=context;
 vm.runInContext(source,context,{filename:'web-detector.js'});
 return {context,labels,location,activeNodes,captureState,get downloads(){return downloads;}};
}

test('captura temporária revalida página, post e slide antes de iniciar',async()=>{
 const h=setup();h.context.MediaWebDetector.enable();
 const item=h.context.MediaWebDetector.scan().items[0];
 assert.equal(item.slideIdentity,'slide:1/2');
 const expected={page:h.location.href,postUrl:h.location.href,postIdentity:h.location.href,slideIdentity:'slide:1/2'};
 await h.context.MediaWebDetector.capture(item.player,item.source,'compatible',expected);
 assert.equal(h.downloads,1);
 h.labels.slide='Slide 2 of 2';
 await assert.rejects(h.context.MediaWebDetector.capture(item.player,item.source,'compatible',expected),/slide mudou/);
 assert.equal(h.downloads,1);
});

test('não cria prova de slide para carrossel sem indicador observável',()=>{
 const h=setup();h.labels.slide='';h.labels.control='Next';
 // The next/previous controls identify this as a carousel, but the active slide
 // has no label, marker, or separate visible media position to bind.
 h.context.MediaWebDetector.enable();
 const item=h.context.MediaWebDetector.scan().items[0];
 assert.ok(item,'o player continua descoberto');
 assert.equal(item.available,true);
 assert.equal(item.slideIdentity,'');
});

test('não usa posição de mídia alheia do post como prova para player reutilizado',()=>{
 const h=setup();h.labels.slide='';h.labels.control='Next';
 const avatar={tagName:'IMG'};
 // The post contains an avatar and one reused video element. The video index
 // stays constant when the carousel changes, so it is not a slide identity.
 const article=h.context.document;
 const articleQuery=selector=>selector==='*'?[]:
  selector.includes('/status/')?[{href:h.location.href}]:
  selector.includes('aria-label')||selector.includes('aria-roledescription')?[{getAttribute:name=>name==='aria-label'?'Next':null,title:''}]:
  selector==='video,img,iframe'?[avatar,h.context.document.__video]:[];
 article.querySelectorAll=articleQuery;
 const video=h.context.document.__video;
 video.closest=()=>article;
  h.context.document.querySelectorAll=selector=>selector==='video,audio'?[video]:articleQuery(selector);
 h.context.MediaWebDetector.enable();
 const item=h.context.MediaWebDetector.scan().items[0];
 assert.equal(item.slideIdentity,'');
});

test('ignora estado ativo sem relação comprovada com o indicador do carrossel',()=>{
 const h=setup();h.labels.slide='';h.labels.control='Next';
 h.activeNodes.push({tagName:'BUTTON',parentElement:{children:[],getAttribute(){return null;}},
  getAttribute(name){return name==='data-state'?'active':name==='aria-label'?'Play':null;},title:''});
 h.context.MediaWebDetector.enable();
 const item=h.context.MediaWebDetector.scan().items[0];
 assert.equal(item.slideIdentity,'');
});

test('o detector atravessa o shadowRoot do próprio host Reddit usado como scope',()=>{
 const location={hostname:'www.reddit.com',origin:'https://www.reddit.com',pathname:'/r/example/comments/abc123/post',
  href:'https://www.reddit.com/r/example/comments/abc123/post'};
 const video={tagName:'VIDEO',currentSrc:'blob:https://www.reddit.com/reused',src:'',duration:24,ended:false,readyState:4,
  videoWidth:1280,videoHeight:720,mediaKeys:null,isConnected:true,clientWidth:640,clientHeight:360,
  getAttribute(){return null;},querySelectorAll(){return[];},closest(){return host;},getRootNode(){return shadow;},
  getBoundingClientRect(){return{width:640,height:360};}};
 const shadow={host:null,querySelectorAll(selector){
  if(selector==='*')return[video];
  if(selector==='video,audio'||selector==='video,img,iframe')return[video];
  return[];
 }};
 const host={tagName:'SHREDDIT-POST',shadowRoot:shadow,querySelectorAll(){return[];},
  getAttribute(name){return name==='permalink'?'/r/example/comments/abc123/post':null;},
  closest(selector){return selector.includes('shreddit-post')?this:null;}};
 shadow.host=host;
 const document={baseURI:location.href,querySelectorAll(selector){return selector==='*'?[host]:[];}};
 const context=vm.createContext({URL,Set,Map,WeakMap,Number,String,RegExp,JSON,crypto:require('node:crypto'),
  document,location,innerWidth:1200,innerHeight:900,setTimeout,clearTimeout,window:{parent:null,top:null},
  MediaCapture:{download(){return Promise.resolve({ok:true});}}});
 context.globalThis=context;
 vm.runInContext(source,context,{filename:'web-detector.js'});
 const item=context.MediaWebDetector.scan().items[0];
 assert.equal(item.postUrl,location.href);
 assert.equal(item.slideIdentity,'media:1');
});

test('Reddit: galeria sem marcador de slide não vincula player reutilizado a outro item oculto',()=>{
 const location={hostname:'www.reddit.com',origin:'https://www.reddit.com',pathname:'/r/example/comments/abc123/post',
  href:'https://www.reddit.com/r/example/comments/abc123/post'};
 const video={tagName:'VIDEO',currentSrc:'blob:https://www.reddit.com/reused',src:'',duration:24,ended:false,readyState:4,
  videoWidth:1280,videoHeight:720,mediaKeys:null,isConnected:true,clientWidth:640,clientHeight:360,
  getAttribute(){return null;},querySelectorAll(){return[];},closest(){return host;},getRootNode(){return shadow;},
  getBoundingClientRect(){return{width:640,height:360};}};
 const hiddenSlide={tagName:'IMG',naturalWidth:640,naturalHeight:480,getAttribute(){return null;},
  getBoundingClientRect(){return{width:0,height:0};}};
 const shadow={host:null,querySelectorAll(selector){
  if(selector==='*')return[video,hiddenSlide];
  if(selector==='video,audio')return[video];
  if(selector==='video,img,iframe')return[video,hiddenSlide];
  return[];
 }};
 const host={tagName:'SHREDDIT-POST',shadowRoot:shadow,querySelectorAll(){return[];},
  getAttribute(name){return name==='permalink'?'/r/example/comments/abc123/post':null;},
  closest(selector){return selector.includes('shreddit-post')?this:null;}};
 shadow.host=host;
 const document={baseURI:location.href,querySelectorAll(selector){return selector==='*'?[host]:[];}};
 const context=vm.createContext({URL,Set,Map,WeakMap,Number,String,RegExp,JSON,crypto:require('node:crypto'),
  document,location,innerWidth:1200,innerHeight:900,setTimeout,clearTimeout,window:{parent:null,top:null},
  MediaCapture:{download(){return Promise.resolve({ok:true});}}});
 context.globalThis=context;
 vm.runInContext(source,context,{filename:'web-detector.js'});
 const item=context.MediaWebDetector.scan().items[0];
 assert.equal(item.postUrl,location.href);
 assert.equal(item.slideIdentity,'');
 const record={url:'https://cdn.example/media.mp4',status:200,mime:'video/mp4',frameId:0,documentId:'doc-current',page:location.href};
 assert.equal(bindUniqueTemporaryPlayer(record,[record],[{...item,frameId:0,documentId:'doc-current'}]),null);
});

test('revalida a publicação e a slide enquanto a captura MSE aguarda trechos',async()=>{
 const h=setup();h.context.MediaWebDetector.enable();
 const item=h.context.MediaWebDetector.scan().items[0];
 const expected={page:h.location.href,postUrl:h.location.href,postIdentity:h.location.href,slideIdentity:'slide:1/2'};
 h.captureState.defer=true;
 const pending=h.context.MediaWebDetector.capture(item.player,item.source,'compatible',expected);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(typeof h.captureState.finish,'function');
 h.labels.slide='Slide 2 of 2';
 h.captureState.finish();
 await assert.rejects(pending,/slide mudou durante a captura/);
});
