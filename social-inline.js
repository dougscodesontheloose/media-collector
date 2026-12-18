(() => {
 if (globalThis.__mediaCollectorSocial) return;
 globalThis.__mediaCollectorSocial = true;
 const C=globalThis.MediaCore,adapter=globalThis.MediaAdapters.select(location.hostname),site=location.hostname;
 const facebook=adapter.id==='facebook';
 const buttonClass='mc-social-download',noticeClass='mc-social-notice';
 const mediaMin=100;
 const controls=new Map();
 document.querySelectorAll('.'+buttonClass+',.'+noticeClass).forEach(el=>el.remove());

 function closestAcrossRoots(element,selector){
  let current=element;
  while(current){
   const match=current.closest?.(selector);if(match)return match;
   const root=current.getRootNode?.();current=root?.host||current.parentElement||null;
   if(current===element)break;
  }
  return null;
 }
 function roots(root,result=[]){
  result.push(root);
  if(root.shadowRoot)roots(root.shadowRoot,result);
  for(const element of root.querySelectorAll('*'))if(element.shadowRoot)roots(element.shadowRoot,result);
  return result;
 }
 function queryAll(root,selector){return roots(root,[]).flatMap(tree=>[...tree.querySelectorAll(selector)]);}
 function containsAcrossRoots(scope,element){
  if(scope.contains?.(element))return true;
  let current=element;
  while(current){if(current===scope)return true;const tree=current.getRootNode?.();current=tree?.host||current.parentElement||null;if(current===element)break;}
  return false;
 }

 function notice(message){
  document.querySelector('.'+noticeClass)?.remove();
  const el=document.createElement('div');el.className=noticeClass;el.setAttribute('role','status');el.textContent=message;
  document.body.append(el);setTimeout(()=>el.remove(),6500);
 }
 function safeUrl(raw){
  const url=C.absolute(raw,document.baseURI);
  return url&&/^https?:$/.test(new URL(url).protocol)?url:'';
 }
 function profile(scope){
  const links=queryAll(scope,'a[href]');
  for(const link of links){
   try{
    const url=new URL(link.href);if(url.origin!==location.origin)continue;
    const match=facebook?url.pathname.match(/^\/([A-Za-z0-9.]+)\/?$/):url.pathname.match(/^\/in\/([A-Za-z0-9._-]+)\/?$/);
    if(match&&!/^(?:groups|watch|reels|stories|marketplace|events|feed|company|jobs|learning)$/i.test(match[1]))return match[1];
   }catch{}
  }
  return '';
 }
 function postInfo(scope){
  const links=queryAll(scope,'a[href]');let postUrl='',post='',identity='';
  if(facebook){
   const unit=closestAcrossRoots(scope,'[data-pagelet^="FeedUnit_"]')?.getAttribute('data-pagelet')||scope.getAttribute?.('data-pagelet')||'';
   post=unit.replace(/^FeedUnit_/,'');if(unit)identity=`facebook:${unit}`;
   for(const link of links){
    const url=safeUrl(link.href);if(!url||new URL(url).origin!==location.origin)continue;
    const path=new URL(url).pathname;
    if(/\/(?:posts|permalink|photos|videos|reel|stories)\//i.test(path)||/\/(?:story\.php|photo\.php|watch\.php)$/i.test(path)||/^\/watch\/?$/i.test(path)&&new URL(url).searchParams.has('v')||/[?&](?:story_fbid|fbid|v)=/i.test(url)){
     postUrl=url;post=new URL(url).searchParams.get('story_fbid')||new URL(url).searchParams.get('fbid')||path.split('/').filter(Boolean).at(-1)||'';identity=`facebook:${url}`;break;
    }
   }
   if(!postUrl&&/(?:^|\/)(?:stories|reel|watch|videos)(?:\/|$)/i.test(location.pathname)){postUrl=location.href;identity=`facebook:${postUrl}`;}
   if(!postUrl&&scope.matches?.('[role="dialog"]')&&location.pathname.includes('/stories/'))postUrl=location.href;
   if(!post&&postUrl)post=new URL(postUrl).searchParams.get('story_fbid')||new URL(postUrl).searchParams.get('fbid')||new URL(postUrl).pathname.split('/').filter(Boolean).at(-1)||'';
  }else{
   const urnValue=scope.getAttribute('data-urn')||scope.getAttribute('data-id')||'';
   const urn=urnValue.match(/urn:li:activity:(\d+)/);if(urn){post=urn[1];identity=`linkedin:${urnValue}`;postUrl=`${location.origin}/feed/update/${encodeURIComponent(urnValue)}/`;}
   for(const link of links){
    const url=safeUrl(link.href);if(!url||new URL(url).origin!==location.origin)continue;
    const path=new URL(url).pathname;
    if(/\/(?:feed\/update|posts|pulse|events)\//i.test(path)){postUrl=url;post=post||path.split('/').filter(Boolean).at(-1)||'';identity=`linkedin:${url}`;break;}
   }
   if(!identity&&/(?:^|\/)(?:feed\/update|posts|pulse|events)\//i.test(location.pathname)){postUrl=location.href;identity=`linkedin:${postUrl}`;}
  }
  return {site,page:profile(scope),post:String(post||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,40),postUrl,identity};
 }
 function boxVisible(el){
  const box=el.getBoundingClientRect();
  if(box.width<mediaMin||box.height<mediaMin||box.right<=0||box.bottom<=0||box.left>=innerWidth||box.top>=innerHeight)return false;
  let style;try{style=getComputedStyle(el);}catch{}
  return style?.display!=='none'&&style?.visibility!=='hidden'&&style?.opacity!=='0';
 }
 function profileImage(el){
  const evidence=[el.alt,el.getAttribute('aria-label'),el.getAttribute('data-testid'),closestAcrossRoots(el,'a[href]')?.getAttribute('aria-label')].filter(Boolean).join(' ');
  return /profile|perfil|avatar|foto de perfil/i.test(evidence);
 }
 function audioPresence(video){
  if(video.audioTracks&&Number.isInteger(video.audioTracks.length)){
   if(video.audioTracks.length>0)return true;
   if(video.readyState>=1)return false;
  }
  if(typeof video.mozHasAudio==='boolean')return video.mozHasAudio;
  if(Number(video.webkitAudioDecodedByteCount)>0)return true;
  return null;
 }
 function opaqueSignature(value){let hash=2166136261;for(const char of String(value)){hash=Math.imul(hash^char.charCodeAt(0),16777619);}return(hash>>>0).toString(16).padStart(8,'0');}
 function slideIdentity(scope,element,position,info){
  const labels=queryAll(scope,'[aria-label],[aria-roledescription],button[title]')
   .map(node=>`${node.getAttribute('aria-label')||''} ${node.getAttribute('aria-roledescription')||''} ${node.title||''}`.trim()).filter(Boolean);
  const slideLabels=[scope.getAttribute?.('aria-label')||'',scope.getAttribute?.('aria-roledescription')||'',...labels]
   .map(label=>label.match(/(?:slide|carrossel|carousel|p[aá]gina|pagina)\D{0,12}(\d+)\s*(?:of|de)\s*(\d+)|(?:slide|p[aá]gina|pagina)\D{0,12}(\d+)/i))
   .filter(Boolean).map(match=>`${match[1]||match[3]}${match[2]?`/${match[2]}`:''}`);
  const explicit=[...new Set(slideLabels)];
  const carousel=/\b(?:carousel|carrossel)\b/i.test(`${scope.getAttribute?.('aria-label')||''} ${scope.getAttribute?.('aria-roledescription')||''}`)||
   labels.some(label=>/\b(?:carousel|carrossel|next|previous|pr[oó]ximo|anterior|avançar|voltar)\b/i.test(label));
  if(explicit.length===1)return `slide:${explicit[0]}`;
  const activeNodes=queryAll(scope,'[aria-current],[aria-selected],[data-state]')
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
  const visibleMedia=queryAll(scope,'img,video,iframe').filter(node=>{
   const box=node.getBoundingClientRect(),label=`${node.alt||''} ${node.getAttribute('aria-label')||''} ${node.getAttribute('data-testid')||''}`;
   return !/profile|perfil|avatar|foto de perfil|profile picture/i.test(label)&&box.width>=100&&box.height>=100&&node.checkVisibility?.({visibilityProperty:true,opacityProperty:true})!==false;
  });
  const positionInView=visibleMedia.indexOf(element);
  if(positionInView<0)return '';
  const source=element.tagName==='VIDEO'?element.currentSrc||element.src:element.currentSrc||element.src;
  let sourcePath='';try{sourcePath=new URL(source,document.baseURI).pathname;}catch{}
  return `media:${positionInView+1}:${opaqueSignature(`${info.identity}|${sourcePath}`)}`;
 }
 function media(scope){
  const found=new Map(),info=postInfo(scope),route=location.href;
  for(const el of queryAll(scope,'img,video')){
   if(closestAcrossRoots(el,'.'+buttonClass)||!boxVisible(el)||el.tagName==='IMG'&&profileImage(el))continue;
   const video=el.tagName==='VIDEO';if(video&&el.mediaKeys)continue;
   let raw='';
   if(video)raw=MediaInline.sourceOf(el);
   else raw=C.bestSource(el.currentSrc||el.getAttribute('src'),el.getAttribute('srcset')||el.getAttribute('data-srcset'),document.baseURI);
   const url=safeUrl(raw);
   const item={id:info.post?`social:${info.post}:${url?C.key(url):'mse:'+found.size}`:url?C.key(url):`mse:${found.size}`,
    kind:video?'video':'image',url,format:video?(/\.m3u8(?:[?#]|$)/i.test(url)?'hls':/\.mpd(?:[?#]|$)/i.test(url)?'dash':'direct'):'direct',
    width:video?(el.videoWidth||0):(el.naturalWidth||el.width||0),
    height:video?(el.videoHeight||0):(el.naturalHeight||el.height||0),expectedAudio:video?audioPresence(el):undefined,
    available:!!url,site,page:info.page,post:info.post,postUrl:info.postUrl,postIdentity:info.identity,mediaPosition:found.size+1,captureElement:el};
   if(video)item.capturePosition=queryAll(scope,'video').filter(node=>!node.mediaKeys).indexOf(el)+1;
   if(video&&url&&/[?&](?:range|bytestart|byteend)=/i.test(url))continue;
   if(video&&!url){
    const rawVideo=el.currentSrc||el.getAttribute('src')||queryAll(el,'source[src]')[0]?.getAttribute('src')||'';
    if(!/^blob:/i.test(rawVideo))continue;
    item.capture=true;item.captureSource=rawVideo;item.captureElement=el;item.available=true;
   }
   if(!video&&!url)continue;
   if(video&&url){
    item.captureElement=el;
   }
   found.set(url?C.key(url):item.id,item);
  }
  const values=[...found.values()];
  values.forEach((item,index)=>{item.mediaPosition=values.length>1?index+1:undefined;
   item.slideIdentity=slideIdentity(scope,item.captureElement,index+1,info);});
  const counter=queryAll(scope,'[aria-label],[aria-roledescription]').map(el=>`${el.getAttribute('aria-label')||''} ${el.getAttribute('aria-roledescription')||''}`).join(' ');
  const total=/(?:slide|carrossel|carousel)[^\d]{0,20}(\d+)\s+(?:of|de)\s+(\d+)|(\d+)\s+(?:of|de)\s+(\d+)\s+(?:slides?|itens?)|(?:^|\s)(\d+)\s+(?:of|de)\s+(\d+)(?:\s|$)/i.exec(counter);
  const carouselTotal=total?Number(total[2]||total[4]||total[6]):0;
  const carouselExposed=/\bcarousel\b|\bcarrossel\b/i.test(counter)||queryAll(scope,'button[aria-label],button[title]').some(el=>/\b(next|previous|próximo|anterior|avançar|voltar)\b/i.test(`${el.getAttribute('aria-label')||''} ${el.title||''}`));
  return {items:values,info,route,partial:carouselTotal>values.length||carouselExposed};
 }
 async function confirmVideo(item,el,current){
  const type=queryAll(el,'source[src]').find(source=>source.src===item.url)?.type||'';
  return MediaInline.confirm(item,()=>el.isConnected&&current()&&C.absolute(MediaInline.sourceOf(el),document.baseURI)===item.url,{sourceType:type});
 }
 function sameSurface(scope,initial){
  if(!scope.isConnected||location.href!==initial.route)return false;
  const current=postInfo(scope);
  return !!initial.info.identity&&current.identity===initial.info.identity&&current.postUrl===initial.info.postUrl&&current.post===initial.info.post;
 }
 function currentMediaMatches(candidate,element,scope){
  const info=postInfo(scope),identity=slideIdentity(scope,element,candidate.mediaPosition||1,info);
  return !!candidate.slideIdentity&&info.postUrl===candidate.postUrl&&info.identity===candidate.postIdentity&&
   identity===candidate.slideIdentity;
 }
 function sourceStillMatches(item,element,scope){
  if(!element?.isConnected||!containsAcrossRoots(scope,element))return false;
  if(item.capture)return (element.currentSrc||element.src||'')===item.captureSource&&/^blob:/i.test(item.captureSource||'');
  const raw=element.tagName==='VIDEO'?MediaInline.sourceOf(element):C.bestSource(element.currentSrc||element.getAttribute('src'),element.getAttribute('srcset')||element.getAttribute('data-srcset'),document.baseURI);
  return C.absolute(raw,document.baseURI)===item.url;
 }
 function contextForPlayer(element){
  if(!element?.isConnected)return null;
  const selector=facebook?'[data-pagelet^="FeedUnit_"],[data-testid="fbfeed_story"],[role="article"]':
   '.feed-shared-update-v2,[data-urn^="urn:li:activity"],[data-id^="urn:li:activity"],article';
  const candidate=closestAcrossRoots(element,selector);
  if(!candidate)return null;
  const owner=facebook?closestAcrossRoots(candidate,'[data-pagelet^="FeedUnit_"],[data-testid="fbfeed_story"]')||candidate:
   closestAcrossRoots(candidate,'.feed-shared-update-v2,[data-urn^="urn:li:activity"],[data-id^="urn:li:activity"]')||candidate;
  const info=postInfo(owner);
  if(!info.identity||!info.postUrl)return null;
  const entry=media(owner).items.find(item=>item.captureElement===element);
  return entry?.slideIdentity?{postUrl:info.postUrl,post:info.post,identity:info.identity,slideIdentity:entry.slideIdentity}:null;
 }
 function contextForEmbed(element){
  if(!element?.isConnected)return null;
  const selector=facebook?'[data-pagelet^="FeedUnit_"],[data-testid="fbfeed_story"],[role="article"]':
   '.feed-shared-update-v2,[data-urn^="urn:li:activity"],[data-id^="urn:li:activity"],article';
  const candidate=closestAcrossRoots(element,selector);if(!candidate)return null;
  const owner=facebook?closestAcrossRoots(candidate,'[data-pagelet^="FeedUnit_"],[data-testid="fbfeed_story"]')||candidate:
   closestAcrossRoots(candidate,'.feed-shared-update-v2,[data-urn^="urn:li:activity"],[data-id^="urn:li:activity"]')||candidate;
  const info=postInfo(owner);if(!info.identity||!info.postUrl)return null;
  const peers=queryAll(owner,'img,video,iframe').filter(node=>{
   const box=node.getBoundingClientRect();return box.width>=100&&box.height>=100;
  });
  const position=Math.max(1,peers.indexOf(element)+1),identity=slideIdentity(owner,element,position,info);
  return identity?{postUrl:info.postUrl,post:info.post,identity:info.identity,slideIdentity:identity}:null;
 }
 globalThis.MediaCollectorSocial={contextForPlayer,contextForEmbed};
 async function download(button,scope){
  button.disabled=true;
  try{
   const initial=media(scope),same=()=>sameSurface(scope,initial),direct=[],captures=[];
   if(!initial.items.length)throw Error('Nenhuma foto ou vídeo acessível nesta publicação.');
   for(const candidate of initial.items){
    if(!same())throw Error(MediaInline.retry);
    if(candidate.capture){captures.push(candidate);continue;}
    const el=candidate.captureElement;
    if(!same()||!candidate.slideIdentity||!sourceStillMatches(candidate,el,scope))throw Error(MediaInline.retry);
    const verified=candidate.kind==='video'?await confirmVideo(candidate,el,same):candidate;
    if(!same()||!sourceStillMatches(candidate,el,scope)||!currentMediaMatches(candidate,el,scope))throw Error(MediaInline.retry);
    direct.push({...verified,captureElement:el});
   }
   if(captures.length){
    const status=await chrome.runtime.sendMessage({target:'worker',action:'status'});
    if(['running','paused'].includes(status?.job?.status))throw Error('Aguarde a fila atual antes de baixar vídeo temporário desta publicação.');
    let saved=0,queued=0,issues=[],cancelled=false;
    for(const candidate of captures){
     const video=candidate.captureElement,info={kind:'video',format:'mse',site,page:candidate.page,post:candidate.post,postUrl:candidate.postUrl,mediaPosition:candidate.capturePosition||candidate.mediaPosition};
     try{
      if(!candidate.postUrl)throw Error('Vídeo temporário sem link permanente verificável; permanece como pendência.');
      if(!same()||!candidate.slideIdentity||!sourceStillMatches(candidate,video,scope)||!currentMediaMatches(candidate,video,scope))throw Error(MediaInline.retry);
      const output=await MediaInline.preferredOutput?.()||'original';
      if(!same()||!sourceStillMatches(candidate,video,scope)||!currentMediaMatches(candidate,video,scope))throw Error(MediaInline.retry);
      await MediaCapture.download(video,info,output,true,()=>false,
       ()=>notice('Aguardando o vídeo carregar…'),()=>notice('Processando o vídeo no navegador…'),()=>{
        if(!same()||!sourceStillMatches(candidate,video,scope)||!currentMediaMatches(candidate,video,scope))throw Error(MediaInline.retry);
       });
      saved++;
     }catch(error){
      issues.push(MediaInline.errorMessage(error,'Vídeo temporário indisponível.'));
      const latest=await chrome.runtime.sendMessage({target:'worker',action:'status'}).catch(()=>null);
      if(latest?.job?.cancelledByUser===true||/coleta interrompida pelo usuário|download de vídeo cancelado/i.test(error?.message||'')){
       cancelled=true;break;
      }
     }
    }
    if(direct.length&&!cancelled){
     if(!same()||!direct.every(item=>sourceStillMatches(item,item.captureElement,scope)&&currentMediaMatches(item,item.captureElement,scope)))issues.push('A publicação mudou; as outras mídias não foram enfileiradas.');
     else try{
      direct.forEach(item=>delete item.captureElement);
      const response=await chrome.runtime.sendMessage({target:'worker',action:'enqueue',items:direct,skip:false});
      if(response?.error)throw Error(response.error);
      queued=direct.length;
     }catch(error){issues.push(MediaInline.errorMessage(error,'As outras mídias não foram enfileiradas.'));}
    }
    notice(`${saved?`${saved} vídeo(s) processado(s). `:''}${queued?`${queued} mídia(s) na fila. `:''}${cancelled?'Lote cancelado; as próximas mídias não foram iniciadas. ':''}${issues.length?`Resultado parcial: ${issues[0]}`:initial.partial?'Carrossel incompleto: outras mídias ainda não estavam carregadas.':'Download iniciado.'}`);
    return;
   }
   if(!same()||direct.some(item=>!sourceStillMatches(item,item.captureElement,scope)||!currentMediaMatches(item,item.captureElement,scope)))throw Error(MediaInline.retry);
   direct.forEach(item=>delete item.captureElement);
   const response=await chrome.runtime.sendMessage({target:'worker',action:'enqueue',items:direct,skip:false});
   if(response?.error)throw Error(response.error);
   notice(`${direct.length} mídia(s) adicionada(s) à fila.${initial.partial?' Carrossel incompleto: outras mídias ainda não estavam carregadas.':''}`);
  }catch(error){notice(MediaInline.errorMessage(error,'Não foi possível baixar esta publicação.'));}
  finally{button.disabled=false;}
 }
 function button(scope){
  const b=document.createElement('button');b.type='button';b.className=buttonClass;b.title='Baixar mídias desta publicação';b.setAttribute('aria-label',b.title);
  b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11m-4-4 4 4 4-4M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>';
  b.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();if(!event.isTrusted||b.disabled)return;download(b,scope);});
  return b;
 }
 function scopes(){
  const selector=facebook?'[data-pagelet^="FeedUnit_"],[data-testid="fbfeed_story"],[role="article"]':'.feed-shared-update-v2,[data-urn^="urn:li:activity"],[data-id^="urn:li:activity"],article';
  const result=new Set();
  for(const node of queryAll(document,selector)){
   const owner=facebook?closestAcrossRoots(node,'[data-pagelet^="FeedUnit_"],[data-testid="fbfeed_story"]')||node:closestAcrossRoots(node,'.feed-shared-update-v2,[data-urn^="urn:li:activity"],[data-id^="urn:li:activity"]')||node;
   if(owner.matches('article')&&!queryAll(owner,'video,img').length)continue;
   if(postInfo(owner).identity&&media(owner).items.length)result.add(owner);
  }
  const dialogs=queryAll(document,'[role="dialog"]').filter(dialog=>postInfo(dialog).identity&&media(dialog).items.length);
  dialogs.forEach(dialog=>result.add(dialog));
  return [...result];
 }
 function insert(scope){
  if(controls.has(scope))return;
  const b=button(scope),actionButtons=queryAll(scope,'button[aria-label],button[title],[role="button"][aria-label]');
  const action=actionButtons.filter(el=>/like|curtir|comment|comentar|share|compartilhar|repost|send|enviar/i.test(`${el.getAttribute('aria-label')||''} ${el.title||''}`)).at(-1);
  const row=action?.parentElement;
  if(row&&row!==scope&&row.getBoundingClientRect().width>0){
   b.classList.add('mc-social-in-row');row.append(b);
  }else{
   scope.classList.add('mc-social-positioned');b.classList.add('mc-social-corner');scope.append(b);
  }
  controls.set(scope,b);
 }
 function scan(){
  const eligible=new Set(scopes());
  for(const [scope,control] of controls){if(!scope.isConnected||!eligible.has(scope)){control.remove();scope.classList.remove('mc-social-positioned');controls.delete(scope);}}
  for(const scope of eligible)insert(scope);
 }
 let timer;
 const schedule=()=>{if(timer)return;timer=setTimeout(()=>{timer=null;scan();},400);};
 new MutationObserver(schedule).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset','style','aria-label','aria-hidden','hidden','href','open','poster','role','data-urn']});
 window.addEventListener('popstate',schedule);window.navigation?.addEventListener('currententrychange',schedule);scan();
})();
