const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const rect={left:100,top:100,right:500,bottom:500,width:400,height:400};
const videoFixture=source=>({tagName:'VIDEO',currentSrc:source,src:source,isConnected:true,alt:'',mediaKeys:null,
 getBoundingClientRect:()=>rect,closest:()=>null,getAttribute:name=>name==='src'?source:null,
 querySelector:()=>null,querySelectorAll:()=>[]});
const imageFixture=(source,box=rect)=>({tagName:'IMG',currentSrc:source,src:source,isConnected:true,alt:'Publicação',naturalWidth:1080,naturalHeight:1350,
 getBoundingClientRect:()=>box,closest:()=>null,getAttribute:name=>name==='src'?source:null});

function setup({videoSlides,preloadedElements,autoComplete=false,hasSlideIndicator=true,hasDotIndicators=false,unrelatedState=false,nextClickNoop=false}={}){
 let href='https://www.instagram.com/';
 let pathname='/';
 let linkHref='https://www.instagram.com/p/POST_1/';
 let collecting=false;
 videoSlides||=[[videoFixture('blob:instagram-video')]];
 let slideIndex=0,slideAdvances=0,scrollIntoViews=0,activeVideos=videoSlides[0];
 const allVideos=videoSlides.flat();
 const advanceSlide=()=>{slideIndex++;slideAdvances++;activeVideos=videoSlides[slideIndex]||[];};
 const indicators=videoSlides.map((_,index)=>({
  tagName:'BUTTON',
  getAttribute(name){
   if(name==='aria-label')return `Slide ${index+1} of ${videoSlides.length}`;
   if(name==='aria-current')return index===slideIndex?'true':null;
   if(name==='class')return index===slideIndex?'active':'inactive';
   return null;
  },
  hasAttribute(name){return name==='aria-label'||(name==='aria-current'&&index===slideIndex);},
  getBoundingClientRect(){return {left:280+index*10,top:520,right:288+index*10,bottom:528,width:8,height:8};}
 }));
 const dotIndicators=videoSlides.map((_,index)=>({
  tagName:'BUTTON',isSlideDot:true,
  getAttribute(name){
   if(name==='aria-current')return index===slideIndex?'true':null;
   return null;
  },
  hasAttribute(name){return name==='aria-current'&&index===slideIndex;},
  getBoundingClientRect(){return {left:280+index*10,top:520,right:288+index*10,bottom:528,width:8,height:8};}
 }));
 const unrelatedIndicator={tagName:'BUTTON',getAttribute(name){
  if(name==='aria-label')return 'Current feed item';
  if(name==='aria-current')return slideIndex?'true':null;
  return null;
 },hasAttribute(name){return name==='aria-label'||(name==='aria-current'&&slideIndex>0);},
 getBoundingClientRect(){return {left:280,top:520,right:288,bottom:528,width:8,height:8};}};
 const next={getAttribute:name=>name==='aria-label'?'Next':null,getBoundingClientRect:()=>rect,
  click:()=>{if(!nextClickNoop)advanceSlide();}};
 const link={get href(){return linkHref;},get origin(){return new URL(linkHref).origin;},get pathname(){return new URL(linkHref).pathname;}};
 const scope={isConnected:true,scrollIntoView(){scrollIntoViews++;},contains:element=>allVideos.includes(element)||(preloadedElements||[]).includes(element),
  querySelectorAll(selector){
   if(selector==='a[href]')return [link];
   if(selector==='img,video')return preloadedElements||activeVideos;
   if(selector==='video')return activeVideos.filter(el=>el.tagName==='VIDEO');
   if(selector==='button[aria-label]')return slideIndex<videoSlides.length-1?[next]:[];
   if(selector.includes('[aria-current]'))return [
    ...(hasSlideIndicator&&videoSlides.length>1?indicators:[]),
    ...(hasDotIndicators?dotIndicators:[]),
    ...(unrelatedState?[unrelatedIndicator]:[])
   ];
   return [];
  },
  querySelector(selector){return selector==='video'?activeVideos[0]||null:null;}
 };
 const document={baseURI:'https://www.instagram.com/',documentElement:{},body:{append(){}},
  querySelector:()=>null,
  querySelectorAll(selector){
   if(collecting&&selector==='main article,[role=main] article')return [scope];
   return [];
  },createElement(){throw Error('O scan inicial não deve criar controles de UI no teste.');},
  createElementNS(){throw Error('O scan inicial não deve criar controles de UI no teste.');}
 };
 const enteredPromiseHolder={};
 let releaseCapture;
 const captureGate=new Promise(resolve=>{releaseCapture=resolve;});
 const captureCalls=[];
 const enqueueCalls=[];
 const MediaInline={retry:'A mídia exibida mudou. Passe o mouse novamente e tente baixar.',errorMessage:error=>error.message,
  sourceOf:video=>video.currentSrc||video.src,
  async confirm(item,current){if(!current())throw Error(this.retry);return item;}};
 const MediaCapture={async download(video,info,format,waitForCompletion,stopped,onWait,onProcessing,ensureCurrent){
  const call={video,info,format,waitForCompletion,stopped,onProcessing,ensureCurrent};captureCalls.push(call);
  enteredPromiseHolder.value(call);
  ensureCurrent();
  if(!autoComplete)await captureGate;
  stopped();
  ensureCurrent();
  onProcessing?.();
  return {ok:true};
 }};
 const context=vm.createContext({document,location:{get href(){return href;},set href(value){href=value;},get pathname(){return pathname;},set pathname(value){pathname=value;},origin:'https://www.instagram.com'},
  URL,MediaCore:{absolute(raw){return /^https?:\/\//i.test(raw||'')?new URL(raw).href:null;},bestSource:raw=>raw,key:raw=>raw},
  MediaInline,MediaCapture,ProfileCollector:{profileUrl:()=>false},ColetorInline:{},
  MutationObserver:class{observe(){}},window:{addEventListener(){}},chrome:{runtime:{async sendMessage(message){if(message.action==='enqueue')enqueueCalls.push(message.items);return {ok:true};}}},
  innerWidth:1200,innerHeight:800,getComputedStyle:el=>({position:'static',display:'block',visibility:'visible',opacity:'1',
   borderTopLeftRadius:el?.isSlideDot?'50%':'0px',backgroundColor:el?.getAttribute?.('aria-current')?'rgb(255, 255, 255)':'rgba(255, 255, 255, 0.3)',color:'rgb(255, 255, 255)'}),
  setTimeout:fn=>{queueMicrotask(fn);return 1;},clearTimeout(){}});
 vm.runInContext(fs.readFileSync(path.join(root,'instagram-inline.js'),'utf8'),context);
 collecting=true;
 let resolveEntered;
 const enteredPromise=new Promise(resolve=>{resolveEntered=resolve;});
 enteredPromiseHolder.value=resolveEntered;
 return {
  context,scope,
  get video(){return activeVideos[0];},
  captureCalls,enqueueCalls,
  get slideAdvances(){return slideAdvances;},
  get scrollIntoViews(){return scrollIntoViews;},
  get linkHref(){return linkHref;},
  set linkHref(value){linkHref=value;},
  setRoute(value,newPath){href=value;pathname=newPath;},
  replaceVideo(){activeVideos=[videoFixture('blob:replacement-video')];allVideos.push(...activeVideos);},
  advanceSlide,
  detachScope(){scope.isConnected=false;},
  enteredPromise,
  releaseCapture
 };
}

test('carrossel usa mídias-filhas já expostas sem avançar slide por slide',async()=>{
 const first=imageFixture('https://cdn.test/post-child-1.jpg');
 const second=imageFixture('https://cdn.test/post-child-2.jpg',{left:1300,top:100,right:1700,bottom:500,width:400,height:400});
 const s=setup({videoSlides:[[first],[second]],preloadedElements:[first,second],autoComplete:true});
 const result=await s.context.ColetorFeed.collect(()=>{},()=>false,()=>false,'mp4');
 assert.deepEqual(Array.from(result.items,item=>item.url),[first.src,second.src]);
 assert.deepEqual(Array.from(result.items,item=>item.mediaPosition),[1,2]);
 assert.equal(result.pending.length,0);
 assert.equal(s.captureCalls.length,0);
 assert.equal(s.slideAdvances,0);
});

test('vídeo direto confirmado não impede a captura MSE de outro blob no mesmo slide',async()=>{
 const direct=setup({videoSlides:[[
  // Um vídeo direto verificável e outro player MSE convivem no mesmo post.
  videoFixture('https://cdn.test/direct.mp4'),videoFixture('blob:instagram-mse-1')
 ]],autoComplete:true});
 const result=await direct.context.ColetorFeed.collect(()=>{},()=>false,()=>false,'mp4');
 assert.equal(result.items.length,1);
 assert.equal(result.items[0].url,'https://cdn.test/direct.mp4');
 assert.equal(result.savedVideos,1);
 assert.equal(direct.captureCalls.length,1);
 assert.equal(direct.captureCalls[0].video.currentSrc,'blob:instagram-mse-1');
 assert.equal(direct.captureCalls[0].info.post,'POST_1');
 assert.equal(direct.captureCalls[0].info.mediaPosition,undefined);
 assert.equal(result.pending.length,0);
});

for(const options of [{hasSlideIndicator:true},{hasSlideIndicator:false,hasDotIndicators:true}]){
 test('deduplica blob e informa parcial sem avançar o player reutilizado '+JSON.stringify(options),async()=>{
  const reused=videoFixture('blob:instagram-reused-player');
  const s=setup({videoSlides:[[reused,reused],[reused]],autoComplete:true,...options});
  s.context.MediaInline.preferredOutput=async()=>'original';
  const result=await s.context.ColetorFeed.collect(()=>{},()=>false,()=>false);
  assert.equal(result.savedVideos,1);
  assert.equal(s.captureCalls.length,1);
  assert.equal(s.captureCalls[0].format,'original');
  assert.equal(s.slideAdvances,0);
  assert.match(result.pending[0].reason,/carrossel parcial/i);
 });
}

test('aborta MSE se o indicador mudar durante captura do player reutilizado',async()=>{
 const reused=videoFixture('blob:instagram-reused-player');
 const s=setup({videoSlides:[[reused],[reused]]});
 const resultPromise=s.context.ColetorFeed.collect(()=>{},()=>false,()=>false,'mp4');
 const capture=await s.enteredPromise;
 s.advanceSlide();
 s.releaseCapture();
 const result=await resultPromise;
 assert.equal(result.savedVideos,0);
 assert.equal(result.items.length,0);
 assert.equal(result.pending.length,1);
 assert.match(result.pending[0].reason,/mídia exibida mudou/i);
});

test('ignora remount idêntico e estado ARIA próximo sem indicador circular',async()=>{
 const s=setup({videoSlides:[
  [videoFixture('blob:instagram-reused-player')],[videoFixture('blob:instagram-reused-player')]
 ],autoComplete:true,hasSlideIndicator:false,unrelatedState:true});
 const result=await s.context.ColetorFeed.collect(()=>{},()=>false,()=>false,'mp4');
 assert.equal(result.savedVideos,1);
 assert.equal(result.pending.length,1);
 assert.match(result.pending[0].reason,/carrossel parcial/i);
});

for(const [name,mutate] of [
 ['rota',s=>s.setRoute('https://www.instagram.com/p/OTHER/','/p/OTHER/')],
 ['post vinculado ao artigo',s=>{s.linkHref='https://www.instagram.com/p/POST_2/';}],
 ['elemento de vídeo',s=>s.replaceVideo()],
 ['vínculo do artigo no DOM',s=>s.detachScope()]
]){
 test(`fallback MSE do feed aborta se mudar ${name} durante a captura`,async()=>{
  const s=setup();
  const resultPromise=s.context.ColetorFeed.collect(()=>{},()=>false,()=>false,'mp4');
  const capture=await s.enteredPromise;
  assert.equal(capture.video,s.video,'a captura deve receber o player selecionado no artigo');
  assert.equal(capture.info.post,'POST_1');
  assert.equal(capture.format,'mp4');
  mutate(s);
  s.releaseCapture();
  const result=await resultPromise;
  assert.equal(result.savedVideos,0,'uma captura invalidada não conta como vídeo salvo');
  assert.equal(result.items.length,0);
  assert.equal(result.pending.length,1);
  assert.match(result.pending[0].reason,/mídia exibida mudou/i);
 });
}

test('descoberta inclui mídia atual e foto de outro slide já montada sem avançar nem baixar',async()=>{
 const photo=imageFixture('https://cdn.test/mounted-carousel-photo.jpg',{left:1300,top:100,right:1700,bottom:500,width:400,height:400});
 const video=videoFixture('https://cdn.test/current-carousel-video.mp4');
 const s=setup({videoSlides:[[video],[imageFixture('https://cdn.test/other-slide.jpg')]],preloadedElements:[photo,video],autoComplete:true});
 const result=await s.context.ColetorFeed.inventoryLoaded();
 assert.deepEqual(Array.from(result.items,item=>item.kind),['image','video']);
 assert.equal(result.items[0].url,photo.src);
 assert.equal(result.items[1].url,video.currentSrc);
 assert.equal(result.items[1].post,'POST_1');
 assert.equal(result.items[1].mediaPosition,2);
 assert.equal(s.slideAdvances,0,'a descoberta não avança o carrossel');
 assert.equal(s.scrollIntoViews,0,'a descoberta não percorre posts com scroll');
 assert.equal(s.captureCalls.length,0,'a descoberta não inicia captura MSE');
 assert.equal(s.enqueueCalls.length,0,'a descoberta não enfileira downloads');
});

test('captura MSE começa somente após seleção explícita do item inventariado',async()=>{
 const blob=videoFixture('blob:instagram-selected-mse');
 const s=setup({videoSlides:[[blob],[videoFixture('blob:other-slide')]],preloadedElements:[blob],autoComplete:true});
 const discovered=await s.context.ColetorFeed.inventoryLoaded();
 const candidate=discovered.items.find(item=>item.mseCapture);
 assert.ok(candidate);
 assert.equal(s.captureCalls.length,0);
 const outcome=await s.context.ColetorFeed.captureSelected([candidate.id],'mp4');
 assert.equal(outcome.saved,1);
 assert.deepEqual(Array.from(outcome.failed),[]);
 assert.equal(s.captureCalls.length,1);
 assert.equal(s.captureCalls[0].video,blob);
 assert.equal(s.captureCalls[0].info.post,'POST_1');
 assert.equal(s.captureCalls[0].info.mediaPosition,1);
 assert.equal(s.slideAdvances,0);
 assert.equal(s.enqueueCalls.length,0);
});

test('captura selecionada fica pendente se o slide mudar após a descoberta',async()=>{
 const blob=videoFixture('blob:instagram-stale-slide');
 const s=setup({videoSlides:[[blob],[videoFixture('blob:other-slide')]],preloadedElements:[blob],autoComplete:true});
 const discovered=await s.context.ColetorFeed.inventoryLoaded();
 const candidate=discovered.items.find(item=>item.mseCapture);
 assert.ok(candidate);
 assert.equal(s.slideAdvances,0);
 s.advanceSlide();
 const outcome=await s.context.ColetorFeed.captureSelected([candidate.id],'mp4');
 assert.equal(outcome.saved,0);
 assert.match(outcome.failed[0].error,/slide ou o player mudou/i);
 assert.equal(s.captureCalls.length,0,'player stale não é passado à captura');
 assert.equal(s.enqueueCalls.length,0);
});

for(const [name,mutate] of [
 ['rota',s=>s.setRoute('https://www.instagram.com/p/OTHER/','/p/OTHER/')],
 ['post vinculado',s=>{s.linkHref='https://www.instagram.com/p/POST_2/';}],
 ['fonte do player',s=>{s.video.currentSrc='blob:replacement-source';}]
]){
 test(`captura selecionada permanece pendente se mudar ${name}`,async()=>{
  const blob=videoFixture('blob:instagram-bound-player');
  const s=setup({videoSlides:[[blob],[videoFixture('blob:other-slide')]],preloadedElements:[blob],autoComplete:true});
  const discovered=await s.context.ColetorFeed.inventoryLoaded();
  const candidate=discovered.items.find(item=>item.mseCapture);
  assert.ok(candidate);
  mutate(s);
  const outcome=await s.context.ColetorFeed.captureSelected([candidate.id],'mp4');
  assert.equal(outcome.saved,0);
  assert.match(outcome.failed[0].error,/post, o slide ou o player mudou/i);
  assert.equal(s.captureCalls.length,0);
  assert.equal(s.enqueueCalls.length,0);
 });
}

for(const graph of [false,true])test('carrossel misto por JSON sem trocar de slide '+graph,async()=>{
 const photo='https://s.cdninstagram.com/a.jpg',video='https://s.fbcdn.net/a.mp4';
 const s=setup({videoSlides:[[imageFixture(photo)],[videoFixture(video)]],autoComplete:true});
 const doc=s.context.document,original=doc.querySelectorAll;
 const children=[{display_url:photo},{is_video:true,display_url:photo,video_url:video}];
 const post=graph?{shortcode:'POST_1',edge_sidecar_to_children:{edges:children.map(node=>({node}))}}:
  {code:'POST_1',carousel_media:[{image_versions2:{candidates:[{url:photo}]}},{media_type:2,video_versions:[{url:video,width:720,height:1280}]}]};
 doc.querySelectorAll=selector=>selector==='script[type="application/json"]'?[{textContent:JSON.stringify({post})}]:original.call(doc,selector);
 const feed=s.context.ColetorFeed;
 const inventory=await feed.inventoryLoaded();
 assert.deepEqual(Array.from(inventory.items,i=>i.kind),['image','video']);
 assert.equal(s.enqueueCalls.length,0);
 const result=await feed.collect(()=>{},()=>false,()=>false,'mp4');
 assert.deepEqual(Array.from(result.items,i=>i.url),[photo,video]);
 assert.equal(s.slideAdvances,0);
 s.linkHref='https://www.instagram.com/p/OTHER/';
 assert.equal((await feed.inventoryLoaded()).items.some(i=>i.url===video),false);
});

test('JSON parcial, protegido ou fora do CDN não substitui a mídia montada',async()=>{
 const photo='https://s.cdninstagram.com/live.jpg',video='https://s.fbcdn.net/v.mp4';
 const s=setup({videoSlides:[[imageFixture(photo)]]});
 const doc=s.context.document,original=doc.querySelectorAll;
 const post={code:'POST_1',carousel_media:[{display_url:'https://s.cdninstagram.com/other.jpg'}]};
 doc.querySelectorAll=selector=>selector==='script[type="application/json"]'?[{textContent:JSON.stringify(post)}]:original.call(doc,selector);
 for(const child of [{is_video:true,display_url:photo},{is_video:true,video_url:video,drm_info:{}},
  {is_video:true,video_url:'https://fbcdn.net.example.org/v.mp4'},{is_video:true,video_url:video+'?bytestart=42'}]){
  post.carousel_media[1]=child;
  assert.deepEqual(Array.from((await s.context.ColetorFeed.inventoryLoaded()).items,i=>i.url),[photo]);
 }
 post.carousel_media[1]={is_video:true,video_url:video};
 post.carousel_media_count=3;
 assert.deepEqual(Array.from((await s.context.ColetorFeed.inventoryLoaded()).items,i=>i.url),[photo]);
});
