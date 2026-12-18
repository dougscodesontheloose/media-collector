/* Scanned only when the user opens or refreshes the panel. */
(() => {
 if (globalThis.MediaWebDetector) return;
 const bindings=new WeakMap();
 const protectedPlayer=el=>!!el.mediaKeys||!!globalThis.__mcEncryptedPlayers?.has(el);
 const mediaSelector = 'video,audio';
 let captureEnabled=false;
 const players=new Map(),ids=new WeakMap();
 function roots(root, result) {
  result.push(root);
  if(root.shadowRoot)roots(root.shadowRoot,result);
  for (const element of root.querySelectorAll('*')) {
   if (element.shadowRoot) roots(element.shadowRoot, result);
  }
  return result;
 }
 function closestAcrossRoots(element,selector){
  let current=element;
  while(current){
   const match=current.closest?.(selector);if(match)return match;
   const root=current.getRootNode?.();
   current=root?.host||current.parentElement||null;
   if(current===element)break;
  }
  return null;
 }
 function absolute(source) {
  if (!source) return null;
  try {
   const url = new URL(source, document.baseURI);
   return !url.username&&!url.password&&['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
 }
 function mime(value){
  return (value||'').split(';')[0].trim().toLowerCase();
 }
 function responseType(url){
  return mime(globalThis.performance?.getEntriesByName?.(url,'resource')?.at(-1)?.contentType);
 }
 function adaptive(type){
  if(/^(?:application|audio)\/(?:vnd\.apple\.mpegurl|x-mpegurl|mpegurl)$/.test(type))return 'hls';
  return type==='application/dash+xml'?'dash':'';
 }
 function declaredType(element,url){
  for(const node of [element,...element.querySelectorAll('source[src],source[data-src]')]){
   if(absolute(node.getAttribute('src'))===url||absolute(node.getAttribute('data-src'))===url){
    const type=mime(node.getAttribute('type'));
    if(type)return type;
   }
  }
  return '';
 }
 function format(url,element) {
  const stream=adaptive(responseType(url))||adaptive(declaredType(element,url));
  if(stream)return stream;
  const path = new URL(url).pathname.toLowerCase();
  if (/\.m3u8$/.test(path)) return 'hls';
  if (/\.mpd$/.test(path)) return 'dash';
  return 'direct';
 }
 function sources(element){
  const poster=absolute(element.getAttribute('poster'));
  const children=[...element.querySelectorAll('source[src],source[data-src]')]
   .filter(node=>!/^image\//i.test((node.getAttribute('type')||'').trim()));
  const playable=raw=>{
   if(!raw?.trim()||/^data:image\//i.test(raw.trim()))return false;
   const url=absolute(raw);
   return /^blob:/i.test(raw.trim()) || (url && url!==poster && !/\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i.test(new URL(url).pathname));
  };
  const nodes=[element,...children];
  const active=[element.currentSrc,...nodes.map(node=>node.getAttribute('src'))].filter(playable);
  const usable=active.filter(raw=>!previewResponse(absolute(raw)));
  if(usable.length)return usable;
  // Lazy attributes can also contain preview images. Accept a media path or matching MIME evidence.
  const suffix=element.tagName==='AUDIO' ? /\.(?:aac|flac|m4a|mp3|oga|ogg|opus|wav|webm|m3u8|mpd)$/i :
   /\.(?:m4v|mov|mp4|ogv|webm|m3u8|mpd)$/i;
  const lazy=[];
  for(const node of nodes){
   const raw=node.getAttribute('data-src');
   const url=absolute(raw);
   if(!url||!playable(raw)||previewResponse(url))continue;
   const declared=mime(node.getAttribute('type'));
   const observed=responseType(url);
   const matches=type=>adaptive(type)||type.startsWith(element.tagName==='AUDIO'?'audio/':'video/');
   if(declared&&!matches(declared))continue;
   if(observed&&observed!=='application/octet-stream'&&!matches(observed))continue;
   if(matches(observed)||matches(declared)||suffix.test(new URL(url).pathname))lazy.push(raw);
  }
  return lazy.length?lazy:active;
 }
 // Early responses may predate the worker's per-tab inventory. Only use
 // explicit MIME evidence for the same URL in this document.
 function previewResponse(url){
  if(!url)return false;
  return responseType(url).startsWith('image/');
 }
 // Keep identity-bearing query fields (e.g. id, variant, quality) and fragments.
 // Never synthesize a signature. A replacement must already exist on this player.
 function asset(raw){
  const url=new URL(raw);
  for(const name of [...url.searchParams.keys()]){
   if(/^(?:token|signature|sig|expires|exp|policy|key-pair-id|x-amz-(?:signature|date|expires|security-token|credential))$/i.test(name))
    url.searchParams.delete(name);
  }
  return url.href;
 }
 function opaqueSignature(value){let hash=2166136261;for(const char of String(value)){hash=Math.imul(hash^char.charCodeAt(0),16777619);}return(hash>>>0).toString(16).padStart(8,'0');}
 function slideIdentity(element,scope){
  if(!scope)return 'media:1';
  const tree=roots(scope,[]),media=tree.flatMap(root=>[...root.querySelectorAll('video,img,iframe')]);
  const labels=tree.flatMap(root=>[...root.querySelectorAll('[aria-label],[aria-roledescription],button[title]')])
   .map(node=>`${node.getAttribute('aria-label')||''} ${node.getAttribute('aria-roledescription')||''} ${node.title||''}`.trim()).filter(Boolean);
  const slideLabels=[scope.getAttribute?.('aria-label')||'',scope.getAttribute?.('aria-roledescription')||'',...labels]
   .map(label=>label.match(/(?:slide|carrossel|carousel|p[aá]gina|pagina)\D{0,12}(\d+)\s*(?:of|de)\s*(\d+)|(?:slide|p[aá]gina|pagina)\D{0,12}(\d+)/i))
   .filter(Boolean).map(match=>`${match[1]||match[3]}${match[2]?`/${match[2]}`:''}`);
  const explicit=[...new Set(slideLabels)];
  const carousel=/\b(?:carousel|carrossel)\b/i.test(`${scope.getAttribute?.('aria-label')||''} ${scope.getAttribute?.('aria-roledescription')||''}`)||
   labels.some(label=>/\b(?:carousel|carrossel|next|previous|pr[oó]ximo|anterior|avançar|voltar)\b/i.test(label));
  if(explicit.length===1)return `slide:${explicit[0]}`;
  const activeNodes=tree.flatMap(root=>[...root.querySelectorAll('[aria-current],[aria-selected],[data-state]')])
   .filter(node=>node.getAttribute('aria-current')&&node.getAttribute('aria-current')!=='false'||
    node.getAttribute('aria-selected')==='true'||node.getAttribute('data-state')==='active').filter(node=>{
     const label=`${node.getAttribute('aria-label')||''} ${node.title||''} ${node.getAttribute('aria-roledescription')||''}`;
     if(/\b(?:slide|carousel|carrossel|page|p[aá]gina|photo|foto|image|imagem)\b/i.test(label))return true;
     if(node.getAttribute('role')==='tab')return node.parentElement?.getAttribute('role')==='tablist';
     let parent=node.parentElement;
     while(parent&&parent!==scope){
      if(parent.getAttribute('role')==='tablist'||/\b(?:carousel|carrossel)\b/i.test(`${parent.getAttribute('aria-label')||''} ${parent.getAttribute('aria-roledescription')||''}`))return true;
      parent=parent.parentElement;
     }
     return false;
    });
  const active=activeNodes
   .map(node=>[node.tagName,node.getAttribute('aria-label')||'',node.getAttribute('aria-current')||'',
    node.getAttribute('aria-selected')||'',node.getAttribute('data-state')||'',node.parentElement?[...node.parentElement.children].indexOf(node):-1]);
  if(carousel){
   if(active.length!==1)return '';
   return `active:${opaqueSignature(JSON.stringify(active))}`;
  }
  if(explicit.length>1)return '';
  const contentMedia=media.filter(node=>{
   const label=`${node.getAttribute?.('alt')||''} ${node.getAttribute?.('aria-label')||''} ${node.getAttribute?.('data-testid')||''}`;
   if(/profile|perfil|avatar|foto de perfil|profile picture/i.test(label))return false;
   const box=node.getBoundingClientRect?.(),boxWidth=Number(box?.width||0),boxHeight=Number(box?.height||0);
   const width=boxWidth>0?boxWidth:Number(node.videoWidth||node.naturalWidth||node.clientWidth||0);
   const height=boxHeight>0?boxHeight:Number(node.videoHeight||node.naturalHeight||node.clientHeight||0);
   return width>=100&&height>=100;
  });
  // A reused player can keep the same DOM position while a gallery swaps its
  // source. Without an explicit slide marker, multiple content media nodes
  // make that position ambiguous, even when only one slide is visible.
  if(contentMedia.length>1)return '';
  const visibleMedia=media.filter(node=>{
   const label=`${node.getAttribute?.('alt')||''} ${node.getAttribute?.('aria-label')||''} ${node.getAttribute?.('data-testid')||''}`;
   if(/profile|perfil|avatar|foto de perfil|profile picture/i.test(label))return false;
   const box=node.getBoundingClientRect?.(),width=Number(box?.width||node.videoWidth||node.naturalWidth||node.clientWidth||0),height=Number(box?.height||node.videoHeight||node.naturalHeight||node.clientHeight||0);
   return width>=100&&height>=100&&node.checkVisibility?.({visibilityProperty:true,opacityProperty:true})!==false;
  });
  const position=visibleMedia.indexOf(element);
  return position<0?'':`media:${position+1}`;
 }
 function currentPostContext(element){
  const host=location.hostname.toLowerCase(),current=()=>{
   const url=new URL(location.href);url.hash='';return url.href;
  },sameOrigin=value=>{
   const href=absolute(value);if(!href)return '';
   try{const url=new URL(href);if(url.origin!==location.origin)return '';url.hash='';return url.href;}catch{return '';}
  },social=/(^|\.)(?:instagram|x|twitter|reddit|facebook|linkedin)\.com$/.test(host);
  const route=location.pathname;
  let scope=null,postUrl='';
  if(/(^|\.)instagram\.com$/.test(host)){
   if(/^\/stories\//i.test(route)){postUrl=current();scope=closestAcrossRoots(element,'[role="dialog"]')||element.parentElement;}
   else{
    scope=closestAcrossRoots(element,'article,[role="dialog"]');
    const links=scope?[...roots(scope,[]).flatMap(root=>[...root.querySelectorAll('a[href]')])]:[];
    postUrl=links.map(link=>sameOrigin(link.href)).find(href=>href&&/^\/(?:[^/]+\/)?(?:p|reel|reels)\/[A-Za-z0-9_-]+\/?(?:[?#]|$)/i.test(new URL(href).pathname))||'';
    if(!postUrl&&/^\/(?:[^/]+\/)?(?:p|reel)\/[A-Za-z0-9_-]+\/?$/i.test(route))postUrl=current();
   }
  }else if(/(^|\.)(?:x\.com|twitter\.com)$/.test(host)){
   scope=closestAcrossRoots(element,'article');
   const links=scope?[...scope.querySelectorAll('a[href*="/status/"]')]:[];
   postUrl=links.map(link=>sameOrigin(link.href)).find(href=>href&&/^\/(?:[A-Za-z0-9_]+\/status|i\/web\/status)\/\d+(?:\/|$)/i.test(new URL(href).pathname))||'';
   if(!postUrl&&/^\/(?:[A-Za-z0-9_]+\/status|i\/web\/status)\/\d+(?:\/|$)/i.test(route))postUrl=current();
  }else if(/(^|\.)reddit\.com$/.test(host)){
   scope=closestAcrossRoots(element,'shreddit-post,article[data-testid="post-container"],.thing.link');
   const declared=scope?.getAttribute('permalink')||scope?.getAttribute('data-permalink');
   const links=scope?[...roots(scope,[]).flatMap(root=>[...root.querySelectorAll('a[href*="/comments/"]')])]:[];
   postUrl=sameOrigin(declared||links[0]?.href);
   if(!postUrl&&!/^\/r\/[^/]+\/comments\/[A-Za-z0-9]+(?:\/|$)/i.test(route))postUrl='';
   else if(!postUrl)postUrl=current();
  }else if(/(^|\.)(?:facebook|linkedin)\.com$/.test(host)){
   const context=element.tagName==='IFRAME'?globalThis.MediaCollectorSocial?.contextForEmbed?.(element):
    globalThis.MediaCollectorSocial?.contextForPlayer?.(element);
   postUrl=sameOrigin(context?.postUrl);
   if(context&&postUrl)return {postUrl,post:context.post||'',postIdentity:context.identity||postUrl,slideIdentity:context.slideIdentity||''};
  }
  if(!postUrl&&social)return {postUrl:'',post:'',postIdentity:'',slideIdentity:''};
  if(!postUrl)postUrl=current();
  const url=new URL(postUrl),post=url.pathname.match(/\/(?:status|comments|p|reel|reels)\/([^/]+)(?:\/|$)/i)?.[1]||'';
  return {postUrl,post,postIdentity:postUrl,slideIdentity:scope?slideIdentity(element,scope):social?'':'media:1'};
 }
 function frameEmbeds(){
  return roots(document,[]).flatMap(root=>[...root.querySelectorAll('iframe')]).filter(frame=>frame.tagName==='IFRAME').map(frame=>{
   const src=absolute(frame.getAttribute('src')||frame.src||'');
   if(!src)return null;
   const context=currentPostContext(frame);
   return {src,site:location.hostname,postUrl:context.postUrl,post:context.post,
    postIdentity:context.postIdentity,slideIdentity:context.slideIdentity};
  }).filter(Boolean);
 }
 function context(element){
  const owner=closestAcrossRoots(element,'article,[role="article"],shreddit-post,[data-post-id],[data-media-id],[data-video-id]');
  const postContext=currentPostContext(element);
  const mark=[location.href,element.getAttribute('poster'),postContext.postUrl,postContext.postIdentity,postContext.slideIdentity];
  for(const node of [owner,element]){
   for(const attr of ['id','data-post-id','data-media-id','data-video-id','data-permalink'])
    mark.push(node?.getAttribute(attr));
  }
  return {owner,mark:JSON.stringify(mark),postContext};
 }
 function matches(binding,ctx){
  return binding&&binding.owner===ctx.owner&&binding.mark===ctx.mark;
 }
 function revalidate(id,url){
  const element=players.get(id);
  if(!element?.isConnected||protectedPlayer(element)||element.srcObject)return null;
  const binding=bindings.get(element);
  if(!matches(binding,context(element))||!binding.urls.has(url))return null;
  const candidates=[...new Set(sources(element).map(absolute).filter(Boolean))];
  const key=asset(url);
  const current=candidates.filter(candidate=>asset(candidate)===key);
  if(current.length!==1||previewResponse(current[0]))return null;
  if(current[0]!==url){
   const original=new URL(url);
   if(!/\.(?:mp4|m4v|webm|mov|ogv|mkv|m3u8|mpd|mp3|m4a|aac|wav|ogg|flac|opus)$/i.test(original.pathname))return null;
  }
  return {url:current[0],format:format(current[0],element)};
 }
 function scan() {
  for(const [key,element] of players)if(!element.isConnected){players.delete(key);ids.delete(element);bindings.delete(element);}
  const items = [], elements = [];
  const allRoots = roots(document, []);
  for (const root of allRoots) elements.push(...root.querySelectorAll(mediaSelector));
  for (const [index, element] of elements.entries()) {
   const kind = element.tagName === 'AUDIO' ? 'audio' : 'video';
   const box=element.getBoundingClientRect?.();
   const renderedArea=box&&box.width>0&&box.height>0&&element.checkVisibility?.({visibilityProperty:true,opacityProperty:true})!==false
    ?Math.round(box.width*box.height):0;
   const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : null;
   const ctx=context(element);
   if(!matches(bindings.get(element),ctx)){
    players.delete(ids.get(element));
    ids.delete(element);
    bindings.set(element,{...ctx,urls:new Set(),captureSources:new Set()});
   }
   if(!ids.has(element)){const key=crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16)).join('-');ids.set(element,key);players.set(key,element);}
   const player = ids.get(element);
   const playerLabel = element.getAttribute('aria-label') || element.getAttribute('title') || 'Player ' + (index + 1);
   const general = !/(^|\.)(instagram\.com|x\.com|twitter\.com|reddit\.com)$/i.test(location.hostname);
   const currentSource = element.currentSrc;
   const protectedMedia = protectedPlayer(element);
   const rawSources = sources(element);
   const seen = new Set();
   if (!rawSources.length) rawSources.push('');
   for (const raw of rawSources) {
    const url = absolute(raw);
    const key=url||raw||'temporaria';
    if (seen.has(key)) continue;
    seen.add(key);
    const blob=/^blob:/.test(raw);
    const social=/(^|\.)(?:instagram|x|twitter|reddit|facebook|linkedin)\.com$/i.test(location.hostname);
    const capture=blob && captureEnabled && kind==='video' && !protectedMedia && element.getRootNode()===document &&
     (!social||!!ctx.postContext.postUrl&&!!ctx.postContext.slideIdentity);
    if(capture)bindings.get(element).captureSources.add(raw);
    const preview=previewResponse(url);
    if(url&&!protectedMedia&&!preview){
     const urls=bindings.get(element).urls;
     urls.delete(url);urls.add(url);
     if(urls.size>100)urls.delete(urls.values().next().value);
    }
    const unknown = !url;
    const current = !general || raw === currentSource || url && url === absolute(currentSource);
    const reason = protectedMedia ? 'Player com proteção de mídia.' :
     preview ? 'A fonte retornou uma imagem de prévia. Reproduza a mídia e atualize a lista.' :
     capture ? 'Fonte temporária em captura. Os trechos precisam cobrir toda a reprodução.' :
     blob ? 'Fonte temporária. Ative a captura e reabra o player nesta página.' :
     unknown ? 'Inicie a reprodução para o player disponibilizar a fonte.' : '';
    items.push({
     id: player + ':' + (url || raw || 'temporaria'), kind, url: url || '', source: capture ? raw : '', format: capture ? 'mse' : url ? format(url,element) : '',
     protected:protectedMedia, available: (!!url || capture) && !protectedMedia && !preview, reason,
     width: current ? element.videoWidth || (general ? 0 : element.clientWidth) : 0,
     height: current ? element.videoHeight || (general ? 0 : element.clientHeight) : 0,
     duration: current ? duration : null, capture,
     declaredSource:blob&&!protectedMedia?absolute(element.getAttribute('data-src')):null,
     poster:kind==='video'?absolute(element.getAttribute('poster')):null, site: location.hostname, page: '', contextPage:location.href, ...ctx.postContext, player, playerLabel,
     renderedArea, association: 'player', expectedAudio: kind === 'audio' ? true : null
    });
   }
  }
  return {items,frameUrl:location.href,embeds:frameEmbeds(),directChildOfTop:
   typeof window!=='undefined'&&window!==window.top&&window.parent===window.top};
 }
 function enable(){captureEnabled=true;return true;}
 function confirm(id,url){
  const element=players.get(id);
  return !!element?.isConnected&&!protectedPlayer(element)&&matches(bindings.get(element),context(element))&&bindings.get(element).urls.has(url)&&!previewResponse(url)&&sources(element).some(source=>absolute(source)===url);
 }
 async function capture(id,source,output,expectedContext={}){
  const element=players.get(id),binding=element&&bindings.get(element);
  const ensureCurrent=()=>{
   if(!element?.isConnected||protectedPlayer(element)||element.srcObject||
      (element.currentSrc||element.src)!==source||!captureEnabled||!binding?.captureSources.has(source))
    throw Error('O player ou sua mídia mudou. Atualize a lista.');
   const latest=context(element);
   if(!matches(binding,latest)||
      expectedContext.page!==location.href||
      expectedContext.postUrl!==latest.postContext.postUrl||
      expectedContext.postIdentity!==latest.postContext.postIdentity||
      expectedContext.slideIdentity!==latest.postContext.slideIdentity)
    throw Error('A página, publicação ou slide mudou durante a captura. Atualize a lista e tente novamente.');
  };
  ensureCurrent();
  return MediaCapture.download(element,{site:location.hostname,page:'',postUrl:location.href},output,true,()=>false,undefined,undefined,ensureCurrent);
 }

 function directMP4(id,url){
  const element=players.get(id);
  if(!confirm(id,url)||format(url,element)!=='direct')return false;
  const typed=declaredType(element,url)==='video/mp4';
  return typed||/\.mp4$/i.test(new URL(url).pathname);
 }
 async function metadata(id,url){
  if(!confirm(id,url))return null;
  const element=players.get(id);
  if(element.currentSrc&&absolute(element.currentSrc)!==url)return null;
  if(element.readyState===0){
   element.preload='metadata';
   element.load();
  }
  const until=Date.now()+10000;
  while(Date.now()<until){
   if(!confirm(id,url)||element.error)return null;
   if(absolute(element.currentSrc)===url&&element.videoWidth&&element.videoHeight)
    return {width:element.videoWidth,height:element.videoHeight,duration:Number.isFinite(element.duration)?element.duration:null};
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  return null;
 }
 globalThis.MediaWebDetector = {scan,enable,confirm,revalidate,directMP4,metadata,capture};
})();
