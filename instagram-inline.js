(()=>{
 if(globalThis.__coletorIg)return;globalThis.__coletorIg=true;
 const C=globalThis.MediaCore,wait=ms=>new Promise(r=>setTimeout(r,ms));let collecting=false;
 const inventoryCaptures=new Map();
 const overlayOwners=new WeakMap();
 document.querySelectorAll('.coletor-ig-control,.coletor-ig-toast').forEach(el=>el.remove());
 function toast(text){document.querySelector('.coletor-ig-toast')?.remove();let d=document.createElement('div');d.className='coletor-ig-toast';d.setAttribute('role','status');d.textContent=text;(document.querySelector('dialog:modal')||document.body).append(d);setTimeout(()=>d.remove(),5000);}
 function button(label,fn){let b=document.createElement('button');b.type='button';b.className='coletor-ig-control';b.title=label;b.setAttribute('aria-label',label);let icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');let path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','M12 3v11m-4-4 4 4 4-4M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.8');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');icon.append(path);b.append(icon);b.addEventListener('click',async e=>{e.preventDefault();e.stopPropagation();if(!e.isTrusted||collecting||b.disabled)return;b.disabled=true;try{await fn();}catch(error){toast(MediaInline.errorMessage(error,'Não foi possível baixar esta mídia.'));}finally{b.disabled=false;}});return b;}
 const reelViewerPath=/^\/(?:reels|reels?\/[A-Za-z0-9_-]+)\/?$/i;
 const profileReelsPath=/^\/([A-Za-z0-9._]+)\/reels\/?$/i;
 function publication(path){
  const match=path.match(/^(?:\/[A-Za-z0-9._]+)?\/(p|reels?)\/([A-Za-z0-9_-]+)\/?$/i);
  if(!match)return null;
  return {post:match[2],postUrl:new URL('/'+(match[1]==='p'?'p':'reel')+'/'+match[2]+'/',location.origin).href};
 }
 function authorIn(scope){
  const links=[...scope.querySelectorAll('header a[href]'),...scope.querySelectorAll('a[href]')];
  return links.filter(a=>a.origin===location.origin).map(a=>a.pathname.match(/^\/([A-Za-z0-9._]+)\/?$/)?.[1])
   .find(name=>name&&!/^(p|reels?|explore|stories|accounts|direct)$/i.test(name))||'';
 }
 function postInfo(scope){
  if(location.pathname.startsWith('/stories/')){let parts=location.pathname.split('/').filter(Boolean);return {post:parts[2]||'',postUrl:location.href,page:parts[1]||''};}
  const links=[...scope.querySelectorAll('a[href]')].filter(a=>a.origin===location.origin);
  const routePost=publication(location.pathname);
  const linkedPost=links.map(a=>publication(a.pathname)).find(Boolean);
  // On a standalone permalink without an article, main also wraps recommendations.
  const mainPermalink=routePost&&(scope.tagName==='MAIN'||scope.getAttribute?.('role')==='main')&&!scope.querySelector?.('article');
  return {...((mainPermalink?routePost:linkedPost)||routePost||{post:'',postUrl:''}),page:authorIn(scope)};
 }
 function media(el,context){let video=el.tagName==='VIDEO';if(video&&el.mediaKeys)return null;let raw=video?(el.currentSrc||el.getAttribute('src')||el.querySelector('source[src]')?.src):C.bestSource(el.currentSrc||el.src,el.getAttribute('srcset'),document.baseURI);let url=C.absolute(raw,document.baseURI);if(!url)return null;if(video&&/[?&](range|bytestart|byteend)=/i.test(url))return null;let info=context||postInfo(el.closest('article,[role=dialog]')||document);return {id:info.post?`instagram:${info.post}:${C.key(url)}`:C.key(url),kind:video?'video':'image',url,format:/\.m3u8(?:[?#]|$)/i.test(url)?'hls':/\.mpd(?:[?#]|$)/i.test(url)?'dash':'direct',width:el.naturalWidth||el.videoWidth||0,height:el.naturalHeight||el.videoHeight||0,site:'instagram.com',...info,available:true};}
 async function confirmVideo(el,item,current){
  const typed=[...el.querySelectorAll('source[src]')].find(node=>node.src===item.url)?.type||'';
  return MediaInline.confirm(item,()=>el.isConnected&&current()&&
   C.absolute(MediaInline.sourceOf(el),document.baseURI)===item.url,{sourceType:typed});
 }
 async function preferReelCapture(el,direct,info,current,onFallback=()=>{}){
  const source=el.currentSrc||el.src;
  const width=el.videoWidth,height=el.videoHeight;
  const pixels=width*height;
  if(!/^blob:/.test(source)||!direct.width||!direct.height||pixels<=direct.width*direct.height)return false;
  const {preferredVideoQuality='max'}=await chrome.storage.local.get('preferredVideoQuality');
  if(preferredVideoQuality!=='max'&&Math.min(el.videoWidth,el.videoHeight)>Number(preferredVideoQuality))return false;
  const validate=()=>{
   if(!current()||!el.isConnected||el.mediaKeys||(el.currentSrc||el.src)!==source)throw Error(MediaInline.retry);
  };
  validate();
  let snapshot;
  try{snapshot=await MediaCapture.waitForSnapshot(el,()=>false,
   ()=>toast('Aguardando todos os trechos do Reel na resolução do player…'),validate);}
  catch(error){
   validate();
   if(/proteção/i.test(String(error.message)))throw error;
   onFallback(error.message);return false;
  }
  validate();
  if(!snapshot||snapshot.blob!==source||el.videoWidth!==width||el.videoHeight!==height){
   onFallback('A resolução ou a fonte mudou durante a identificação.');
   return false;
  }
  const output=await MediaInline.preferredOutput?.()||'original';
  validate();
  try{
   await MediaCapture.download(el,{...info,site:'instagram.com',expectedCaptureWidth:width,expectedCaptureHeight:height},output,true,()=>false,null,
    ()=>toast('Processando o Reel na resolução do player…'),validate,snapshot);
  }catch(error){
   validate();
   if(!String(error.message).includes('A resolução do Reel capturado'))throw error;
   onFallback(error.message);return false;
  }
  toast('Reel salvo a partir do player.');
  return true;
 }
 function reelDashCandidate(direct,dashManifest,preferredVideoQuality){
  if(!dashManifest)return null;
  if(/ContentProtection\b/i.test(dashManifest))throw Error('Este vídeo usa proteção de mídia.');
  const dash=C.instagramDashManifest?.(dashManifest,preferredVideoQuality);
  if(dash?.protected)throw Error('Este vídeo usa proteção de mídia.');
  if(!dash||dash.width*dash.height<=direct.width*direct.height)return null;
  return {...direct,url:dash.tracks[0].url,format:'instagram-dash',mp4Direct:false,
   fallbackUrl:direct.url,fallbackId:direct.id,id:direct.id+':dash:'+dash.width+'x'+dash.height,
   fallbackWidth:direct.width,fallbackHeight:direct.height,width:dash.width,height:dash.height,
   instagramDashTracks:dash.tracks,expectedAudio:dash.expectedAudio,duration:dash.duration,
   expectedCaptureWidth:dash.width,expectedCaptureHeight:dash.height,
   reason:'DASH de maior resolução; MP4 direto como alternativa.'};
 }
 async function currentMedia(el,info,ensureCurrent,reel=false){
  if(el.tagName==='VIDEO'&&el.mediaKeys)throw Error('Este vídeo usa proteção de mídia.');
  if(info.post&&ensureCurrent()){
   const full=embeddedCarousels(document,reel).get(info.post);
   if(full?.length===1&&full[0].kind==='video'&&ensureCurrent()){
    let captureReason='';
    const {dashManifest,...direct}=full[0];
    if(reel&&dashManifest){
     const {preferredVideoQuality='max'}=await chrome.storage.local.get('preferredVideoQuality');
     const dash=reelDashCandidate({...direct,id:'instagram:'+info.post+':'+C.key(direct.url)},dashManifest,preferredVideoQuality);
     if(dash){
      if(!ensureCurrent()||el.mediaKeys)throw Error(MediaInline.retry);
      await enqueue([{...dash,...info}]);
      toast('Reel em '+Math.min(dash.width,dash.height)+'p enfileirado; alternativa MP4 se a fonte não estiver disponível.');
      return;
     }
    }
    if(reel&&await preferReelCapture(el,full[0],info,ensureCurrent,reason=>{captureReason=reason;}))return;
    if(!ensureCurrent())throw Error(MediaInline.retry);
    await enqueue([{...direct,...info,id:'instagram:'+info.post+':'+C.key(direct.url)}]);
    if(captureReason)toast('MP4 direto de '+Math.min(full[0].width,full[0].height)+'p enfileirado. '+captureReason);
    return;
   }
  }
  const item=media(el,info);
  if(item){
   await enqueue([item.kind==='video'?await confirmVideo(el,item,ensureCurrent):item]);
   return;
  }
  if(el.tagName==='VIDEO'){
   await savePlayer(el,info,location.pathname.startsWith('/stories/')?'Story':'vídeo',()=>{
    if(!el.isConnected||!ensureCurrent())throw Error(MediaInline.retry);
   });
   return;
  }
  throw Error('Esta mídia ainda não está disponível.');
 }
 async function enqueue(items){let uniq=[...new Map(items.filter(Boolean).map(x=>[x.id,x])).values()];if(!uniq.length)throw Error('A mídia não possui um endereço direto identificável. Abra o painel e verifique as fontes detectadas.');let r=await chrome.runtime.sendMessage({target:'worker',action:'enqueue',items:uniq,skip:false});if(r?.error)throw Error(r.error);toast(`${uniq.length} mídia(s) adicionada(s) à fila.`);}
 function visible(el){let r=el.getBoundingClientRect();return r.width>=180&&r.height>=180&&r.right>0&&r.left<innerWidth&&r.bottom>0&&r.top<innerHeight;}
 function withoutPosters(elements){
  const players=elements.filter(el=>el.tagName==='VIDEO');
  return elements.filter(el=>el.tagName!=='IMG'||!players.some(video=>{
   if(video.poster&&video.poster===(el.currentSrc||el.src))return true;
   const image=el.getBoundingClientRect(),box=video.getBoundingClientRect();
   return image.width>0&&image.height>0&&Math.abs(image.left-box.left)<3&&Math.abs(image.top-box.top)<3&&
    Math.abs(image.width-box.width)<3&&Math.abs(image.height-box.height)<3;
  }));
 }
 function current(scope){return withoutPosters([...scope.querySelectorAll('img,video')].filter(e=>!e.closest('.coletor-ig-control')&&visible(e)&&!/foto do perfil|profile picture/i.test(e.alt||'')));}
 function exposedCarouselElements(scope){
  const controls=[...scope.querySelectorAll('button[aria-label]')];
  const semanticCarousel=[...scope.querySelectorAll('[aria-roledescription],[aria-label]')].some(el=>
   /^(?:carousel|carrossel)$/i.test(el.getAttribute('aria-roledescription')||'')||
   /\b(?:slide|carousel|carrossel)\b.*\b\d+\s+(?:of|de)\s+\d+\b/i.test(el.getAttribute('aria-label')||''));
  const hasCarousel=semanticCarousel||controls.some(button=>/^(?:avançar|next|próximo|previous|prev|anterior)$/i.test(button.getAttribute('aria-label')||''));
  if(!hasCarousel)return [];
  return withoutPosters([...scope.querySelectorAll('img,video')].filter(el=>{
   if(el.closest('.coletor-ig-control')||!/^(IMG|VIDEO)$/.test(el.tagName)||
    /foto do perfil|profile picture/i.test(el.alt||''))return false;
   const box=el.getBoundingClientRect();
   if(box.width<180||box.height<180)return false;
   let style;try{style=getComputedStyle(el);}catch{}
   return style?.display!=='none'&&style?.visibility!=='hidden'&&style?.opacity!=='0';
  }));
 }
 function slideKey(scope){return carouselSignature(scope);}
 function inventoryVideo(el,scope,info,position,route,signature){
  if(el.mediaKeys)return {id:`instagram:${info.post}:protected:${position}`,kind:'video',site:'instagram.com',...info,
   available:false,mseCapture:false,reason:'Este vídeo usa proteção de mídia.'};
  const candidate=media(el,{...info,mediaPosition:position});
  if(candidate)return {...candidate,association:'instagram-player',playerSource:el.currentSrc||el.src||''};
  const source=el.currentSrc||el.getAttribute('src')||el.querySelector('source[src]')?.src||'';
  const binding=captureInfo(el,scope,position);
  if(!/^blob:/i.test(source)||!binding?.postUrl){
   return {id:`instagram:${info.post||'unknown'}:pending:${position}:${source.slice(0,80)}`,kind:'video',site:'instagram.com',...info,
    available:false,mseCapture:false,reason:'Fonte temporária sem associação segura ao post e ao slide.'};
  }
  if(!current(scope).includes(el))return {id:`instagram:${binding.post}:pending:${position}:${simpleKey(source)}`,
   kind:'video',format:'mse',site:'instagram.com',...binding,available:false,mseCapture:false,
   reason:'Player temporário fora da mídia ativa; permaneceu pendente sem navegar o carrossel.'};
  const id=`instagram:${binding.post}:mse:${position}:${simpleKey(source+'|'+signature)}`;
  const item={id,kind:'video',format:'mse',url:binding.postUrl,playerSource:source,site:'instagram.com',...binding,
   available:true,mseCapture:true,reason:'Vídeo temporário associado ao post; selecione para capturar.'};
  inventoryCaptures.set(id,{id,element:el,source,scope,route,signature,binding});
  return item;
 }
 function simpleKey(value){let hash=2166136261;for(const ch of String(value))hash=Math.imul(hash^ch.charCodeAt(0),16777619);return(hash>>>0).toString(36);}
 function captureInfo(video,providedScope,position){
  if(!video||video.tagName!=='VIDEO')return null;
  const story=location.pathname.startsWith('/stories/');
  const reel=activeReel();
  let scope=providedScope||video.closest('article,[role="dialog"],dialog')||
   (reel?.video===video?reel.card:document.body);
  let info=story?postInfo(document):reel?.video===video?reel.info:postInfo(scope);
  if(!info?.post||!info?.postUrl)return null;
  const elements=exposedCarouselElements(scope);
  const index=elements.indexOf(video);
  const mediaPosition=position||((index>=0?index:[...scope.querySelectorAll('video')].indexOf(video))+1);
  return {...info,page:info.page||authorIn(scope),site:'instagram.com',mediaPosition,
   slideSignature:slideKey(scope),captureId:`instagram:${info.post}:${mediaPosition}`};
 }
 function captureInfoCurrent(video,binding,scope){
  const scopeConnected=scope===document||scope===document.body||scope?.isConnected;
  if(!video?.isConnected||!scopeConnected||!scope?.contains(video))return false;
  const current=captureInfo(video,scope,binding.mediaPosition);
  return !!current&&current.post===binding.post&&current.postUrl===binding.postUrl&&
   current.mediaPosition===binding.mediaPosition&&current.slideSignature===binding.slideSignature;
 }
 // Only inspect JSON already embedded by Instagram. Never follow arbitrary links.
 function embeddedCarousels(rootDocument=document,includeDash=false){
  const posts=new Map();
  if(/^\/(direct|accounts)(\/|$)/.test(location.pathname))return posts;
  let chars=6000000,nodes=80000;
  for(const script of rootDocument.querySelectorAll('script[type="application/json"]')){
   const raw=script.textContent||'';
   if(!raw||raw.length>chars)continue;
   chars-=raw.length;
   if(!/carousel_media|edge_sidecar_to_children|video_versions|video_url|image_versions2|display_url/.test(raw))continue;
   let root;try{root=JSON.parse(raw);}catch{continue;}
   const stack=[root];
   while(stack.length&&--nodes>0){
    const obj=stack.pop();
    if(!obj||typeof obj!=='object')continue;
    const story=location.pathname.startsWith('/stories/');
    const code=story?String(obj.pk||obj.id||'').split('_')[0]:obj.shortcode||obj.code;
    if(story&&code!==location.pathname.split('/')[3]){for(const value of Object.values(obj))if(value&&typeof value==='object')stack.push(value);continue;}
    const edges=obj.edge_sidecar_to_children?.edges;
    const children=obj.carousel_media||(Array.isArray(edges)&&edges.length<=30?edges.map(edge=>edge?.node):null);
    if(typeof code==='string'&&Array.isArray(children)&&children.length>=2&&children.length<=30&&
      Number(obj.carousel_media_count??obj.edge_sidecar_to_children?.count??children.length)===children.length){
     const entries=children.map(embeddedChild);
     if(entries.every(Boolean)&&new Set(entries.map(item=>C.key(item.url))).size===entries.length&&
        entries.length>(posts.get(code)?.length||0))posts.set(code,entries);
    }
    if(typeof code==='string'&&code&&!children&&!obj.carousel_media_count&&!obj.edge_sidecar_to_children&&
       !obj.is_drm_protected&&!obj.drm_info&&obj.media_type!==8){
     const single=embeddedChild(obj),previous=posts.get(code);
     if(single){
      const prev=previous?.length===1?previous[0]:null;
      if(includeDash&&single.kind==='video'&&typeof obj.video_dash_manifest==='string'&&obj.video_dash_manifest.length<=1000000)
       single.dashManifest=obj.video_dash_manifest;
      if(!previous||(prev&&(prev.kind==='image'&&single.kind==='video'||prev.kind===single.kind&&single.width*single.height>prev.width*prev.height))){
       if(includeDash&&prev?.dashManifest&&!single.dashManifest&&single.kind==='video')single.dashManifest=prev.dashManifest;
       posts.set(code,[single]);
      }else if(includeDash&&prev?.kind==='video'&&single.dashManifest&&!prev.dashManifest)prev.dashManifest=single.dashManifest;
     }
    }
    for(const value of Object.values(obj))if(value&&typeof value==='object')stack.push(value);
   }
   if(nodes<=0)break;
  }
  return posts;
 }
 function embeddedChild(child){
  if(!child||child.is_drm_protected||child.drm_info)return null;
  const imageOnly=child.media_type===1||child.__typename==='GraphImage'||child.is_video===false;
  const video=Number(child.media_type)===2||child.is_video||child.video_url||child.__typename==='GraphVideo'||
   (Array.isArray(child.video_versions)&&(child.video_versions.length>0||!imageOnly));
  const variants=video?child.video_versions:child.image_versions2?.candidates||child.display_resources;
  const choices=Array.isArray(variants)?variants.slice(0,50):[];
  const direct={url:video?child.video_url:child.display_url};
  if(!choices.length){
   direct.width=child.original_width||child.dimensions?.width;
   direct.height=child.original_height||child.dimensions?.height;
  }
  choices.push(direct);
  let best;
  for(const src of choices){
   let url;try{url=new URL(src?.url||src?.src);}catch{continue;}
   if(url.protocol!=='https:'||url.username||url.password||url.port||
      !/(^|\.)(cdninstagram\.com|fbcdn\.net|instagram\.com)$/i.test(url.hostname)||
      /[?&](range|bytestart|byteend)=/i.test(url.href)||
      !(video?/\.mp4$/i:/\.(jpe?g|webp|avif|png)$/i).test(url.pathname))continue;
   // Original slide dimensions do not identify the resolution of a CDN variant.
   const width=Number(src.width||src.config_width)||0;
   const height=Number(src.height||src.config_height)||0;
   if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<0||height<0)continue;
   if(!best||width*height>best.width*best.height)best={url:url.href,width,height,kind:video?'video':'image',
    format:'direct',available:true,site:'instagram.com',association:'instagram-post',mp4Direct:!!video};
  }
  return best;
 }
 function linkedChildren(index,scope,info){
  const entries=index.get(info.post);
  if(!entries||entries.length===1&&entries[0].kind==='image'&&scope.querySelector?.('video')||[...scope.querySelectorAll('video')].some(el=>el.mediaKeys))return null;
  const links=[...scope.querySelectorAll('a[href]')].filter(a=>a.origin===location.origin).map(a=>publication(a.pathname)?.post).filter(Boolean);
  const routePost=publication(location.pathname);
  const mainPermalink=routePost?.post===info.post&&(scope.tagName==='MAIN'||scope.getAttribute?.('role')==='main')&&
   !scope.querySelector?.('article')&&links.includes(info.post);
  if(!mainPermalink&&(links.some(code=>code!==info.post)||(!links.length&&scope.tagName==='ARTICLE'&&routePost?.post!==info.post)))return null;
  return entries.map((item,i)=>({...item,...info,id:'instagram:'+info.post+':'+C.key(item.url),mediaPosition:i+1}));
 }
 async function inventoryLoaded(){
  inventoryCaptures.clear();
  const route=location.href,items=[],pending=[];
  const dialog=[...document.querySelectorAll('dialog[open],[role="dialog"]')].find(scope=>visibleArea(scope));
  const storyRoute=location.pathname.startsWith('/stories/'),story=storyRoute?storyMedia():null;
  const reel=activeReel();
  const reelRoute=reelViewerPath.test(location.pathname)||profileReelsPath.test(location.pathname);
  const posts=[...document.querySelectorAll('main article,[role=main] article')];
  const scopes=dialog?[dialog]:storyRoute?(story?[story.closest('article,[role="dialog"],main,[role="main"]')||document.body]:[]):
   reel?[reel.card]:reelRoute?[]:posts;
  if(storyRoute&&!story)pending.push({id:'instagram-story',reason:'Story ainda não está exposto na página.'});
  if(reelRoute&&!reel)pending.push({id:'instagram-reel',reason:'Reel ainda não está exposto na página.'});
  const exposedElements=scope=>[...scope.querySelectorAll('img,video')].filter(el=>{
   if(el.closest?.('.coletor-ig-control')||!/^(IMG|VIDEO)$/.test(el.tagName)||
    /foto do perfil|profile picture/i.test(el.alt||''))return false;
   const box=el.getBoundingClientRect();if(box.width<180||box.height<180)return false;
   let style;try{style=getComputedStyle(el);}catch{}
   return style?.display!=='none'&&style?.visibility!=='hidden'&&style?.opacity!=='0';
  });
  const indexByPost=embeddedCarousels(document,!!reel);
  if(!dialog&&collectionPath()){
   // A single article can wrap the entire saved grid. Resolve each card independently.
   scopes.length=0;
   for(const link of document.querySelectorAll('main a[href], [role="main"] a[href]')){
    const info=link.origin===location.origin&&publication(link.pathname);
    if(!info||link.closest('[role=dialog],dialog')||!link.querySelector('img,video'))continue;
    const entries=linkedChildren(indexByPost,link,info);
    if(entries)items.push(...entries);
    else pending.push({id:info.post,reason:'Abra a publicação para identificar os arquivos originais.'});
   }
  }
  if(!scopes.length&&publication(location.pathname)&&!reelRoute){
   const main=document.querySelector('main,[role="main"]');
   if(main)scopes.push(main);
  }
  for(const scope of scopes){
   if(location.href!==route||!(scope===document||scope===document.body||scope.isConnected)){pending.push({id:'instagram',reason:'A página mudou durante a descoberta.'});break;}
   const reelOwnsScope=reel&&(scope===reel.card||scope.contains?.(reel.video));
   const info=reelOwnsScope&&reel.info?.post?reel.info:postInfo(scope),videos=[...scope.querySelectorAll('video')].filter(video=>!video.mediaKeys);
   if(!info.post||!info.postUrl){for(const video of videos)pending.push({id:'instagram-video',reason:'Vídeo visível sem link de publicação confirmado.'});continue;}
   const embedded=linkedChildren(indexByPost,scope,info);
   if(embedded){
    const {preferredVideoQuality='max'}=reelOwnsScope&&embedded.length===1&&embedded[0].dashManifest
     ?await chrome.storage.local.get('preferredVideoQuality'):{};
    for(const {dashManifest,...item} of embedded){
     if(reelOwnsScope&&embedded.length===1&&(reel.video?.mediaKeys||/ContentProtection\b/i.test(dashManifest||''))){
      pending.push({id:info.post,reason:'Este vídeo usa proteção de mídia.'});continue;
     }
     const dash=reelOwnsScope&&embedded.length===1&&publication(location.pathname)?.post===info.post
      ?reelDashCandidate(item,dashManifest,preferredVideoQuality):null;
     items.push(dash||item);
    }
    continue;
   }
   const elements=storyRoute&&story?[story]:reelOwnsScope&&reel.video?[reel.video]:exposedCarouselElements(scope).length?exposedCarouselElements(scope):withoutPosters(exposedElements(scope)),signature=slideKey(scope);
   const startCount=items.length;
   for(const [index,el] of elements.entries()){
    if(location.href!==route||!(scope===document||scope===document.body||scope.isConnected)){pending.push({id:info.post,reason:'A página ou publicação mudou durante a descoberta.'});break;}
    if(el.tagName==='IMG'){
     const found=media(el,{...info,mediaPosition:index+1});if(found)items.push({...found,association:'instagram-post'});continue;
    }
    if(el.tagName==='VIDEO'){
     const found=inventoryVideo(el,scope,info,index+1,route,signature);
     if(found.available||found.mseCapture)items.push(found);else pending.push({id:info.post,reason:found.reason});
    }
   }
   if(!storyRoute&&!reelOwnsScope&&incomplete(scope,items.length-startCount))pending.push({id:info.post,reason:partialMessage});
  }
  return {items:[...new Map(items.map(item=>[item.id,item])).values()],pending,route};
 }
 async function captureSelected(ids,outputFormat,skip=false,grant){
  outputFormat||=await MediaInline.preferredOutput?.()||'original';
  const result={saved:0,failed:[]};
  for(const id of [...new Set(Array.isArray(ids)?ids:[])].slice(0,100)){
   const target=inventoryCaptures.get(id);
   if(!target||location.href!==target.route||
    (target.element.currentSrc||target.element.getAttribute('src')||target.element.querySelector('source[src]')?.src||'')!==target.source||
    !captureInfoCurrent(target.element,target.binding,target.scope)){
    result.failed.push({id,error:'O post, o slide ou o player mudou. Atualize a descoberta antes de baixar.'});continue;
   }
   try{
    await MediaCapture.download(target.element,{kind:'video',format:'mse',...target.binding,skip:skip===true,...(grant?{grant}:{})},outputFormat,true,()=>false,
     ()=>{},()=>{},()=>{if(!captureInfoCurrent(target.element,target.binding,target.scope))throw Error(MediaInline.retry);});
    result.saved++;
   }catch(error){result.failed.push({id,error:MediaInline.errorMessage(error,'Não foi possível capturar o vídeo.')});}
  }
  return result;
 }
 async function directCarouselItems(scope,info,stillHere,index=embeddedCarousels()){
  const embedded=linkedChildren(index,scope,info);
  if(embedded&&stillHere())return embedded;
  const elements=exposedCarouselElements(scope);
  if(elements.length<2)return null;
  const snapshot=elements.map(el=>el.currentSrc||el.getAttribute('src')||el.src||'');
  const unchanged=()=>stillHere()&&elements.every((el,index)=>el.isConnected&&scope.contains(el)&&
   (el.currentSrc||el.getAttribute('src')||el.src||'')===snapshot[index]);
  const items=[];
  for(let index=0;index<elements.length;index++){
   if(!unchanged())return null;
   const el=elements[index],candidate=media(el,{...info,mediaPosition:index+1});
   if(!candidate)return null;
   if(candidate.kind==='video'){
    try{items.push(await confirmVideo(el,candidate,()=>unchanged()&&
     C.absolute(MediaInline.sourceOf(el),document.baseURI)===candidate.url));}
    catch{return null;}
   }else items.push(candidate);
  }
  return unchanged()&&items.length>1?[...new Map(items.map(item=>[item.id,item])).values()]:null;
 }
 function sameMediaElements(scope,before){const after=current(scope);return after.length===before.length&&after.every((el,index)=>el===before[index]);}
 function mediaPath(raw){try{const url=new URL(raw,document.baseURI);url.search='';url.hash='';return url.href;}catch{return String(raw||'');}}
 function carouselSignature(scope){
  const media=current(scope),boxes=media.map(el=>el.getBoundingClientRect());
  const mediaState=media.map(el=>[el.tagName,mediaPath(el.currentSrc||el.src),mediaPath(el.poster||'')]);
  const indicators=[...scope.querySelectorAll('[aria-current],[aria-selected],[data-state],[role="tab"],[aria-label]')].filter(el=>{
   const label=[el.getAttribute('aria-label'),el.getAttribute('title'),el.getAttribute('data-testid')].filter(Boolean).join(' ');
   const rect=el.getBoundingClientRect?.();
   if(!rect)return false;
   const near=boxes.some(box=>rect.right>=box.left-24&&rect.left<=box.right+24&&rect.bottom>=box.top-24&&rect.top<=box.bottom+88);
   if(!near)return false;
   const slideLabel=/\b(?:slide|carousel|carrossel|p[aá]gina|pagina)\b.*\d|\b\d+\s+(?:of|de)\s+\d+\b/i.test(label);
   const small=rect.width>=3&&rect.width<=24&&rect.height>=3&&rect.height<=24;
   let style;try{style=getComputedStyle(el);}catch{}
   const radius=parseFloat(style?.borderTopLeftRadius)||0;
   const dot=small&&radius>=Math.min(rect.width,rect.height)*.4;
   const active=el.getAttribute('aria-current')&&el.getAttribute('aria-current')!=='false'||
    el.getAttribute('aria-selected')==='true'||el.getAttribute('data-state')==='active';
   return rect.width<=180&&rect.height<=72&&(slideLabel||dot&&active);
  }).map(el=>{
   let visual='',point='';
   const rect=el.getBoundingClientRect();
   try{
    const style=getComputedStyle(el);visual=[style.backgroundColor,style.color,style.opacity].join('|');
    const radius=parseFloat(style.borderTopLeftRadius)||0;
    if(rect.width>=3&&rect.width<=24&&rect.height>=3&&rect.height<=24&&radius>=Math.min(rect.width,rect.height)*.4){
     const box=boxes.reduce((nearest,candidate)=>{
      const distance=Math.hypot((rect.left+rect.width/2)-(candidate.left+candidate.width/2),
       (rect.top+rect.height/2)-(candidate.top+candidate.height/2));
      return !nearest||distance<nearest.distance?{...candidate,distance}:nearest;
     },null);
     if(box)point=`${Math.round((rect.left+rect.width/2-box.left)/Math.max(1,box.width)*100)}:${Math.round((rect.top+rect.height/2-box.top)/Math.max(1,box.height)*100)}`;
    }
   }catch{}
   return [el.tagName,el.getAttribute('aria-label')||'',el.getAttribute('aria-current')||'',
    el.getAttribute('aria-selected')||'',el.getAttribute('data-state')||'',visual,point];
  });
  return JSON.stringify({mediaState,indicators});
 }
 const playSelector='[aria-label="Reproduzir"],[aria-label="Reproduzir vídeo"],[aria-label="Play"],[aria-label="Play video"]';
 function playMarker(scope){return [...scope.querySelectorAll(playSelector)].find(el=>{
  const box=el.getBoundingClientRect();return box.width>0&&box.height>0;
 });}
 async function savePlayer(el,info,label,ensureCurrent){
  if(el.mediaKeys)throw Error('Este vídeo usa proteção e não pode ser processado.');
  await MediaCapture.download(el,{site:'instagram.com',...info},await MediaInline.preferredOutput?.()||'original',true,()=>false,
   ()=>toast('Aguardando os trechos deste '+label+'…'),()=>toast('Processando '+label+' no navegador…'),ensureCurrent);
  toast(label==='Story'?'Story salvo na pasta de downloads.':'Vídeo salvo na pasta de downloads.');
 }
 function visibleNext(scope){return [...scope.querySelectorAll('button[aria-label]')].find(b=>/^(avançar|next|próximo)$/i.test(b.getAttribute('aria-label')||'')&&b.getBoundingClientRect().width>0);}
 const partialMessage='Carrossel parcial. Somente as mídias expostas puderam ser processadas sem mudar de slide.';
 function incomplete(scope,count){
  const labels=[...scope.querySelectorAll('[aria-current],[aria-label]')];
  const totals=labels.map(el=>Number(/\b\d+\s+(?:of|de)\s+(\d+)\b/i.exec(el.getAttribute('aria-label')||'')?.[1])||0);
  if(totals.some(Boolean))return totals.some(total=>total>count);
  return !!visibleNext(scope)||[...scope.querySelectorAll('button[aria-label]')].some(el=>/^(previous|prev|anterior)$/i.test(el.getAttribute('aria-label')||''));
 }
 async function completePostIndex(info,scope,current){
  const index=embeddedCarousels();
  if(index.get(info.post)?.length>1||!info.post||!incomplete(scope,0))return index;
  const canonical=new URL('/p/'+encodeURIComponent(info.post)+'/',location.origin);
  // Read the authorized permalink once. Parse inert JSON only, without mounting any HTML.
  try{
   const response=await fetch(canonical,{credentials:'same-origin',mode:'same-origin',redirect:'error',signal:AbortSignal.timeout(12000)});
   if(!response.ok||!response.headers.get('content-type')?.includes('text/html'))return index;
   const html=await response.text();
   if(!current()||html.length>16000000)return index;
   const scripts=Array.from(html.matchAll(/<script\b[^>]*\btype=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi),
    match=>({textContent:match[1]}));
   const entries=embeddedCarousels({querySelectorAll:()=>scripts}).get(info.post);
   if(entries?.length>1)index.set(info.post,entries);
  }catch{ /* Keep the locally exposed sources when the permalink is unavailable. */ }
  return index;
 }
 async function carousel(scope){
  collecting=true;
  try{
   const info=postInfo(scope),all=[],route=location.href;
   const stillHere=()=>scope.isConnected&&location.href===route&&postInfo(scope).post===info.post;
   let saved=0,videoError;
   const attempted=new Set();
   const index=await completePostIndex(info,scope,stillHere);
   if(!stillHere())throw Error(MediaInline.retry);
   const exposed=await directCarouselItems(scope,info,stillHere,index);
   if(exposed?.length){if(!stillHere())throw Error(MediaInline.retry);await enqueue(exposed);
    if(!linkedChildren(index,scope,info)&&incomplete(scope,exposed.length))toast(partialMessage);
    return;}
   {
    const marker=playMarker(scope);
    let visibleMedia=current(scope);
    if(marker&&!visibleMedia.some(el=>el.tagName==='VIDEO')){
     try{
      const trigger=marker.closest('button,[role="button"]')||marker.parentElement;
      const video=await MediaCapture.startPlayer(scope,trigger);
      visibleMedia=[video];
     }catch(error){videoError=error;visibleMedia=[];}
    }
   const slideElements=current(scope),slideState=carouselSignature(scope);
   const sameSlide=()=>stillHere()&&sameMediaElements(scope,slideElements)&&carouselSignature(scope)===slideState;
    for(const el of visibleMedia){
     const found=media(el,info);
     if(found){
      if(found.kind==='image'){all.push(found);continue;}
      try{all.push(await confirmVideo(el,found,()=>sameSlide()&&el.isConnected&&current(scope).includes(el)));}
      catch(error){videoError=error;}
      continue;
     }
     if(el.tagName!=='VIDEO')continue;
     const source=el.currentSrc||el.src;
     const blobKey=source;
     if(attempted.has(blobKey))continue;
     attempted.add(blobKey);
     try{
      await savePlayer(el,info,'vídeo',()=>{if(!sameSlide()||!el.isConnected||!current(scope).includes(el)||(el.currentSrc||el.src)!==source)throw Error(MediaInline.retry);});
      saved++;
     }catch(error){videoError=error;}
    }
    if(!stillHere())throw Error(MediaInline.retry);
    if(!sameSlide())throw Error(MediaInline.retry);
   }
   if(all.length)await enqueue(all);
   if(!videoError&&incomplete(scope,all.length+saved))toast(partialMessage);
   if(videoError){if(!all.length&&!saved)throw videoError;toast('Vídeo pendente: '+videoError.message);}
   if(!all.length&&!saved&&!videoError)throw Error('Nenhuma mídia disponível nesta publicação.');
  }finally{collecting=false;}
 }
 function collectionPath(){return /^\/(?:[\w.]+\/)?(?:saved|tagged)(?:\/|$)/i.test(location.pathname);}
 function exploreGridLink(element){
  if(!collectionPath()&&!/^\/explore\/?$/.test(location.pathname))return null;
  const link=element.closest('a[href]');
  return link?.origin===location.origin&&publication(link.pathname)?link:null;
 }
 async function downloadGridImage(link){
  const info=publication(link.pathname);
  const images=[...link.querySelectorAll('img')].filter(image=>!image.closest('.coletor-ig-control'));
  const image=images.find(item=>item.currentSrc||item.src);
  if(!info||!image)throw Error('A imagem deste cartão não está disponível.');
  await enqueue([media(image,{...info,page:''})]);
 }
 async function downloadGridCarousel(link){
  const target=publication(link.pathname);
  if(!target)throw Error('Não foi possível identificar esta publicação.');
  const alreadyOpen=document.querySelector('[role="dialog"],dialog[open]');
  if(alreadyOpen)throw Error('Feche a publicação aberta antes de baixar este carrossel.');
  link.click();
  for(let count=0;count<45;count++){
   await wait(150);
   const active=publication(location.pathname);
   const dialog=[...document.querySelectorAll('[role="dialog"],dialog[open]')].find(el=>visibleArea(el));
   if(active&&active.post!==target.post)throw Error('A publicação exibida mudou; nenhum carrossel foi baixado.');
   if(dialog&&active?.post===target.post){
    const scope=dialog.querySelector('article')||dialog;
    if(postInfo(scope).post!==target.post)throw Error(MediaInline.retry);
    if(!current(scope).length&&!playMarker(scope))continue;
    await carousel(scope);return;
   }
  }
  throw Error('Não foi possível abrir o carrossel. Abra o post e use o botão ao lado de Salvar.');
 }
 function scanExploreImages(){
  if(!collectionPath()&&!/^\/explore\/?$/.test(location.pathname))return;
  for(const link of document.querySelectorAll('main a[href], [role="main"] a[href]')){
   if(link.origin!==location.origin||!publication(link.pathname)||link.closest(collectionPath()?'[role=dialog],dialog':'article,[role=dialog],dialog')||!link.querySelector('img,video'))continue;
   if(collectionPath()){
    if(getComputedStyle(link).position==='static')link.style.position='relative';
    if(!link.querySelector(':scope > .coletor-ig-saved')){
     const control=button('Baixar publicação original',async()=>{
      const info=link.origin===location.origin&&publication(link.pathname);
      if(!info||!link.isConnected||!collectionPath())throw Error(MediaInline.retry);
      const entries=linkedChildren(embeddedCarousels(),link,info);
      if(entries)return enqueue(entries);
      await downloadGridCarousel(link);
     });
     control.classList.add('coletor-ig-saved');link.append(control);
    }
    continue;
   }
   if(link.querySelector('video'))continue;
   if(getComputedStyle(link).position==='static')link.style.position='relative';
   link.classList.add('coletor-ig-grid-card');
   link.querySelectorAll('.coletor-ig-container > .coletor-ig-overlay').forEach(el=>el.remove());
   if(!link.querySelector(':scope > .coletor-ig-grid-photo')){
    const control=button('Baixar imagem deste cartão',()=>downloadGridImage(link));
    control.classList.add('coletor-ig-grid-photo');link.append(control);
   }
   const isCarousel=!!link.querySelector('svg[aria-label="Carrossel"],svg[aria-label="Carousel"],svg[aria-label="Carrousel"]');
   const all=link.querySelector(':scope > .coletor-ig-grid-all');
   if(isCarousel&&!all){
    const control=button('Baixar todas as mídias do carrossel',()=>downloadGridCarousel(link));
    control.classList.add('coletor-ig-grid-all');control.append(document.createTextNode(' Todas'));link.append(control);
   }else if(!isCarousel)all?.remove();
  }
 }
 function storyMedia(){
  if(!location.pathname.startsWith('/stories/'))return null;
  const candidates=[...document.querySelectorAll('img,video')].filter(e=>!e.closest('.coletor-ig-control')&&visible(e)&&!/foto do perfil|profile picture/i.test(e.alt||'')&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).opacity!=='0');
  const outside=candidates.filter(e=>!e.closest('main,[role=main],article'));const list=outside.length?outside:candidates;
  const distance=el=>{
   const box=el.getBoundingClientRect();
   return Math.abs(box.left+box.width/2-innerWidth/2);
  };
  return list.sort((a,b)=>{
   const delta=distance(a)-distance(b);
   return Math.abs(delta)>8?delta:Number(b.tagName==='VIDEO')-Number(a.tagName==='VIDEO');
  })[0]||null;
 }
 async function storyDownload(){
  const el=storyMedia();
  if(!el)throw Error('Story não identificado. Aguarde o carregamento.');
  const info=postInfo(document),route=location.href;
  await currentMedia(el,info,()=>location.href===route&&storyMedia()===el);
 }
 function updateStory(){
  let existing=document.querySelector('.coletor-ig-story');if(!location.pathname.startsWith('/stories/')){existing?.remove();return;}
  let el=storyMedia();if(!el){existing?.remove();return;}const viewer=el.closest('dialog,[role="dialog"],main,[role="main"]')||document.body;
  const r=viewer.getBoundingClientRect();
  if(!existing){existing=button('Baixar este Story',storyDownload);existing.classList.add('coletor-ig-story');viewer.append(existing);}
  if(existing.parentElement!==viewer)viewer.append(existing);
  existing.style.left=`${Math.max(8,Math.min(innerWidth-44,r.right-44))}px`;existing.style.top=`${Math.max(8,Math.min(innerHeight,r.bottom)-96)}px`;
 }
 function visibleArea(el){
  if(el.closest('[hidden],[aria-hidden="true"]')||el.checkVisibility?.({visibilityProperty:true,opacityProperty:true})===false)return 0;
  const box=el.getBoundingClientRect();
  if(box.width<120||box.height<100)return 0;
  return Math.max(0,Math.min(innerWidth,box.right)-Math.max(0,box.left))
   *Math.max(0,Math.min(innerHeight,box.bottom)-Math.max(0,box.top));
 }
 function selectVisible(elements,target){
  const candidates=elements.map(el=>({el,area:visibleArea(target(el))})).filter(x=>x.area>0)
   .sort((a,b)=>b.area-a.area);
  // Two equally visible players may be crossing during a swipe.
  if(!candidates.length||(candidates[1]&&candidates[0].area<1.5*candidates[1].area))return null;
  return candidates[0].el;
 }
 function reelCard(player){
  let card=player.parentElement||player;
  const boundary=player.closest('article,[role="dialog"],dialog,main,[role="main"]')||document.body;
  while(card!==boundary&&card.parentElement&&card.parentElement.querySelectorAll('video').length<=1){
   if(card.parentElement===document.body)break;
   card=card.parentElement;
  }
  return card;
 }
 function playRegion(marker){
  for(let node=marker;node&&node!==document.body;node=node.parentElement){
   if(visibleArea(node))return node;
  }
  return marker;
 }
 function hasVideoSource(video){
  return video&&(video.currentSrc||video.src||video.querySelector('source[src]'));
 }
 function activeReel(){
  if(location.pathname.startsWith('/stories/'))return null;
  const viewer=reelViewerPath.test(location.pathname);
  const profile=location.pathname.match(profileReelsPath);
  if(!viewer&&!profile)return null;
  let root=[...document.querySelectorAll('[role="dialog"],dialog[open]')].reverse().find(dialog=>
   visibleArea(dialog)&&(dialog.querySelector('video')||playMarker(dialog)));
  if(!root&&!viewer)return null;
  root||=document.querySelector('main,[role="main"]')||document.body;
  const visibleVideos=[...root.querySelectorAll('video')].filter(video=>visibleArea(video)>0);
  const playing=visibleVideos.filter(video=>!video.paused&&!video.ended);
  const video=selectVisible(visibleVideos,el=>el)||(playing.length===1?playing[0]:null);
  if(!video&&visibleVideos.length)return null;
  const playbackScope=video?reelCard(video):root;
  const trigger=hasVideoSource(video)?null:selectVisible([...playbackScope.querySelectorAll(playSelector)]
   .map(marker=>marker.closest('button,[role="button"]')||marker.parentElement)
   .filter((trigger,index,all)=>trigger&&all.indexOf(trigger)===index),playRegion);
  if(!video&&!trigger)return null;
  const card=video?playbackScope:playRegion(trigger);
  const links=[...card.querySelectorAll('a[href]')].filter(a=>a.origin===location.origin)
   .map(a=>publication(a.pathname)).filter(info=>info&&info.postUrl.includes('/reel/'));
  const [onlyPost]=new Map(links.map(link=>[link.post,link])).values();
  const linked=links.every(link=>link.post===onlyPost?.post)?onlyPost:null;
  const routePost=publication(location.pathname);
  if(routePost&&linked&&routePost.post!==linked.post)return null;
  const info=routePost||linked||
   {post:'',postUrl:viewer?new URL('/reels/',location.origin).href:''};
  return {video,trigger,card,anchor:video||card,info:{...info,page:authorIn(card)||profile?.[1]||''}};
 }
 async function downloadReel(){
  const target=activeReel();
  if(!target)throw Error('Aguarde até que o Reel atual esteja visível.');
  const route=location.pathname;
  let player=target.video;
  if(!hasVideoSource(player)){
   player=await MediaCapture.startPlayer(target.card,target.trigger);
  }
  const current=activeReel();
  if(location.pathname!==route||current?.video!==player||(target.info.post&&current.info.post!==target.info.post))
   throw Error('O Reel mudou durante a identificação do player.');
  const info=current.info;
  if(!info.postUrl&&!media(player,info))throw Error('Abra o Reel para identificar o vídeo.');
  await currentMedia(player,info,()=>{
   const active=activeReel();
   return location.pathname===route&&active?.video===player&&active.info.postUrl===info.postUrl;
  },true);
 }
 function updateReel(){
  const existing=document.querySelector('.coletor-ig-reel');
  const target=activeReel();
  if(!target){existing?.remove();return false;}
  const host=target.anchor.closest('dialog[open]')||document.body;
  const control=existing||button('Baixar este Reel',downloadReel);
  if(!existing)control.classList.add('coletor-ig-reel');
  if(control.parentElement!==host)host.append(control);
  const box=target.anchor.getBoundingClientRect();
  control.style.left=`${Math.max(8,Math.min(innerWidth-44,box.right-44))}px`;
  control.style.top=`${Math.max(8,Math.min(innerHeight-44,box.top+12))}px`;
  return true;
 }
 function scan(){
  updateStory();
  const reelDisplayed=updateReel();
  if(reelViewerPath.test(location.pathname)||reelDisplayed)return;
  if(ProfileCollector.profileUrl()) {let h=document.querySelector('main header,main [role="heading"],[role="main"] header,header');if(h&&!h.querySelector('.coletor-ig-profile')){let b=button('Baixar mídias do perfil',()=>{if(!ColetorInline.startProfile({limit:0,kind:'all',autoDownload:true,skip:false}))throw Error('Já existe uma coleta em andamento.');toast('Coleta do perfil iniciada. Acompanhe o progresso no painel.');});b.classList.add('coletor-ig-profile');b.append(document.createTextNode(' Baixar perfil'));h.append(b);}}
  scanExploreImages();
  if(collectionPath()&&!document.querySelector('[role=dialog],dialog[open]'))return;
  if(location.pathname.startsWith('/stories/'))return;
  const scopes=[...document.querySelectorAll('[role="dialog"],article,main')];
  for(const scope of scopes){
   for(const el of current(scope)){
    if(exploreGridLink(el))continue;
    const parent=el.parentElement;
    if(!parent||parent.closest('.coletor-ig-control'))continue;
    const previous=parent.querySelector(':scope > .coletor-ig-overlay');
    if(previous&&overlayOwners.get(previous)?.isConnected)continue;
    previous?.remove();
    if(getComputedStyle(parent).position==='static')parent.style.position='relative';
    parent.classList.add('coletor-ig-container');
    const control=button('Baixar esta mídia',async()=>{
     const post=el.closest('article,[role=dialog]')||document;
     const info=postInfo(post),route=location.href;
     await currentMedia(el,info,()=>el.isConnected&&location.href===route&&postInfo(post).post===info.post);
    });
    control.classList.add('coletor-ig-overlay');
    overlayOwners.set(control,el);
    parent.append(control);
   }
  }
  const postScopes=[...document.querySelectorAll('[role="dialog"],article')];
  if(/^\/(p|reel)\//.test(location.pathname)&&!postScopes.length){
   const main=document.querySelector('main,[role="main"]');
   if(main)postScopes.push(main);
  }
  for(const scope of postScopes){
   if(scope.querySelector('article')||(!current(scope).length&&!playMarker(scope))||scope.querySelector('.coletor-ig-all'))continue;
   const save=scope.querySelector('svg[aria-label="Salvar"],svg[aria-label="Save"],button[aria-label="Salvar"],button[aria-label="Save"],[role="button"][aria-label="Salvar"],[role="button"][aria-label="Save"]');
   const anchor=save?.closest('button,[role="button"]')||save?.parentElement;
   if(!anchor?.parentElement){
    const info=postInfo(scope);
    if(!info.post||new Set([...scope.querySelectorAll('a[href]')].filter(a=>a.origin===location.origin)
      .map(a=>publication(a.pathname)?.post).filter(Boolean)).size>1)continue;
    if(getComputedStyle(scope).position==='static')scope.style.position='relative';
    const fallback=button('Baixar publicação',()=>carousel(scope));
    fallback.classList.add('coletor-ig-all','coletor-ig-fallback');scope.append(fallback);continue;
   }
   const bar=anchor.parentElement;
   const b=button('Baixar todas as mídias desta publicação',()=>carousel(scope));
   b.classList.add('coletor-ig-all');bar.classList.add('coletor-ig-action-group');bar.insertBefore(b,anchor);
  }
 }
 globalThis.ColetorFeed={inventoryLoaded,captureInfo,captureSelected,collect:async(update,stopped,paused,outputFormat)=>{
  outputFormat||=await MediaInline.preferredOutput?.()||'original';
  const posts=[...document.querySelectorAll('main article,[role=main] article')],all=[],pending=[];
  const route=location.href,indexByPost=embeddedCarousels();let count=0,savedVideos=0;
  for(const scope of posts){
   while(paused()&&!stopped())await wait(250);
   if(stopped())break;
   const info=postInfo(scope);
   if(!info.post){pending.push({id:'post',reason:'Link da publicação não encontrado.'});continue;}
   const stillHere=()=>location.href===route&&scope.isConnected&&posts.includes(scope)&&postInfo(scope).post===info.post;
   if(!stillHere()){pending.push({id:info.post,reason:MediaInline.retry});break;}
   scope.scrollIntoView({block:'center',behavior:'instant'});
   await wait(350);
   let found=[],savedPostVideos=0;
   const attemptedBlobs=new Set();
   const exposed=await directCarouselItems(scope,info,stillHere,indexByPost);
   if(exposed?.length&&!stillHere()){pending.push({id:info.post,reason:MediaInline.retry});break;}
   if(exposed?.length)found.push(...exposed);
   if(!exposed?.length&&!stopped()&&stillHere()){
    while(paused()&&!stopped())await wait(250);
    if(stopped()||!stillHere())break;
    const slideElements=current(scope),slideState=carouselSignature(scope);
    const sameSlide=()=>stillHere()&&sameMediaElements(scope,slideElements)&&carouselSignature(scope)===slideState;
    for(const el of current(scope)){
     if(!sameSlide())break;
     const item=media(el,info);
     if(item){
      if(item.kind==='image'){found.push(item);continue;}
      try{found.push(await confirmVideo(el,item,()=>sameSlide()&&scope.contains(el)&&current(scope).includes(el)));}
      catch(error){pending.push({id:info.post,reason:MediaInline.errorMessage(error,'Vídeo não verificado.')});}
      continue;
     }
     if(el.tagName!=='VIDEO')continue;
     if(el.mediaKeys){pending.push({id:info.post,reason:'Este vídeo usa proteção e não pode ser processado.'});continue;}
     const source=el.currentSrc||el.src;
     if(!/^blob:/i.test(source||'')){
      if(source)pending.push({id:info.post,reason:'A fonte deste vídeo não pôde ser confirmada para download.'});
      continue;
     }
     const blobKey=source;
     if(attemptedBlobs.has(blobKey))continue;
     attemptedBlobs.add(blobKey);
     const ensureCurrent=()=>{
      if(!sameSlide()||!scope.contains(el)||!el.isConnected||!current(scope).includes(el)||
       (el.currentSrc||el.src)!==source)throw Error(MediaInline.retry);
     };
     const stopIfChanged=()=>{ensureCurrent();return stopped();};
     try{
      await MediaCapture.download(el,{site:'instagram.com',...info},outputFormat,true,
       stopIfChanged,undefined,ensureCurrent,ensureCurrent);
      savedPostVideos++;savedVideos++;
     }catch(error){pending.push({id:info.post,reason:MediaInline.errorMessage(error,'Vídeo não verificado.')});}
     if(stopped()||!stillHere())break;
    }
    if(stopped())break;
    if(!sameSlide()){
     if(!pending.some(p=>p.id===info.post&&p.reason===MediaInline.retry))pending.push({id:info.post,reason:MediaInline.retry});
     break;
    }
   }
   if(stillHere()&&!linkedChildren(indexByPost,scope,info)&&incomplete(scope,found.length+savedPostVideos)&&
      !pending.some(p=>p.id===info.post))pending.push({id:info.post,reason:partialMessage});
   if(!stillHere()&&!pending.some(p=>p.id===info.post&&p.reason===MediaInline.retry))pending.push({id:info.post,reason:MediaInline.retry});
   if(!found.length&&!savedPostVideos&&!pending.some(p=>p.id===info.post))pending.push({id:info.post,reason:'Nenhuma mídia disponível foi identificada.'});
   all.push(...found);count++;update({posts:count,pending:[...pending],discovered:posts.length,mediaCount:all.length+savedVideos});
   if(!stillHere())break;
  }
  return {items:[...new Map(all.map(x=>[x.id,x])).values()],pending,savedVideos};
 }};
 let timer;
 function scheduleScan(){if(!timer)timer=setTimeout(()=>{timer=null;scan();},150);}
 new MutationObserver(scheduleScan).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['src','aria-label','aria-hidden','hidden','href','open','poster','role']});
 window.addEventListener('resize',scheduleScan,{passive:true});
 window.addEventListener('scroll',scheduleScan,{passive:true,capture:true});
 window.addEventListener('popstate',scheduleScan);
 window.navigation?.addEventListener('currententrychange',scheduleScan);
 scan();
})();
