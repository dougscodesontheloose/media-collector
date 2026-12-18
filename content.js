(() => {
  if (globalThis.__coletorMidias) return;
  const C = globalThis.MediaCore, adapter = globalThis.MediaAdapters.select(location.hostname);
  const items = new Map();
  const captureTargets = new Map();
  const instagramInventoryPrevious = new Map();
  const documentToken=crypto.randomUUID?.()||String(Math.random());
  const state = {phase:'idle', rounds:0, limit:200, unchanged:0, stopReason:'', updated:Date.now()};
  let timer = null, scanTimer = null, running = false, stopped = false, paused = false, profileMode = false;
  const webGeneral = adapter.id === 'generic';
  const socialPage = ['facebook','linkedin'].includes(adapter.id);
  const measuredImages = new Map();
  function measureImage(url,element) {
    if(!url)return null;
    let entry=measuredImages.get(url);
    if(entry)return entry.loaded?entry:null;
    entry={loaded:false,width:0,height:0};measuredImages.set(url,entry);
    const probe=new Image();
    probe.onload=()=>{entry.loaded=true;entry.width=probe.naturalWidth;entry.height=probe.naturalHeight;if(element.isConnected)laterScan();};
    probe.onerror=()=>{entry.loaded=true;};probe.src=url;
    return null;
  }
  const editorialBody='.entry-content,[itemprop="articleBody"]';
  const articleBody=editorialBody+',.post-content,.article-content';
  const contentRegion='main,article,[role="main"],'+articleBody;
  const surroundingRegion='header,nav,footer,aside,[role="banner"],[role="navigation"],[role="complementary"],[role="contentinfo"],#comments,.comments,.comments-area,#sidebar,#sidebar_main,.sidebar,.related-posts,table.related';
  const interfaceName=/(?:^|[\s_-])(logo|icon|ícone|avatar|sprite|arrow|seta|indicator|indicador|wpd-avatar)(?:$|[\s_-])/i;
  function parentOf(element){return element.parentElement||element.getRootNode().host;}
  function youtubePreviewContext(element){
    const evidence=[];
    let node=element;
    for(let depth=0;node&&node!==document.body&&depth<6;depth++,node=parentOf(node)){
      evidence.push(node.id,node.getAttribute?.('class'),node.getAttribute?.('aria-label'),node.getAttribute?.('title'));
      if(node.matches?.('a[href]'))evidence.push(node.href);
      const link=node.closest?.('a[href]');
      if(link)evidence.push(link.href);
    }
    return evidence.filter(Boolean).join(' ');
  }
  function isInterface(element){
    const filename=element.localName==='img'?(element.currentSrc||element.src).split(/[?#]/)[0].split('/').at(-1):'';
    if(interfaceName.test(filename.replace(/\.[^.]+$/,'')))return true;
    const link=element.closest('a[href]');
    const table=element.closest('table');
    const body=table?.closest('[itemprop="articleBody"]');
    const specificBody=body?.querySelector('.entry-content');
    const withinEditorial=element.closest('.entry-content')||(body&&!specificBody);
    if(link&&table&&!withinEditorial&&document.querySelector(editorialBody)){
      const pageLink=C.absolute(link.href)&&link.pathname!==location.pathname&&
       !/\.(?:jpe?g|png|webp|avif|gif|svg|bmp|ico)(?:[?#]|$)/i.test(link.href)&&!link.hasAttribute('download');
      if(pageLink)return true;
    }
    for(let node=element;node&&node!==document.body;node=parentOf(node)){
      const labels=[node.id,node.getAttribute('class'),node.getAttribute('aria-label'),node.getAttribute('alt')].filter(Boolean).join(' ');
      if(interfaceName.test(labels)||node.matches(surroundingRegion))return true;
      if(node.matches(contentRegion))return false;
    }
    return false;
  }
  function rendered(element){
    if(!element.isConnected||!element.getClientRects().length)return false;
    const style=getComputedStyle(element);
    return style.visibility==='visible'&&style.opacity!=='0';
  }
  function imageAlternatives(image){
    const picture=image.closest('picture');
    const current=C.absolute(image.currentSrc,document.baseURI);
    const source=picture&&Array.from(picture.querySelectorAll('source[srcset]')).find(source=>
      (!source.media||matchMedia(source.media).matches)&&C.responsiveCandidates(source.getAttribute('srcset'),document.baseURI).includes(current));
    const attributes=source?[source.getAttribute('srcset')]:[image.getAttribute('srcset'),image.getAttribute('data-srcset')];
    const urls=attributes.flatMap(src=>C.responsiveCandidates(src,document.baseURI));
    // A loaded preview can coexist with a larger lazy source. Verify on demand in the panel.
    for(const attr of ['data-original','data-src','data-lazy-src']){
      const candidate=C.absolute(image.getAttribute(attr),document.baseURI);
      if(!candidate)continue;
      const parsed=new URL(candidate);
      if(!parsed.username&&!parsed.password&&candidate!==location.href)urls.push(candidate);
    }
    const link=image.closest('a[href]');
    if(link&&(link.hasAttribute('download')||/\.(?:jpe?g|png|webp|avif|gif|svg|bmp|ico)(?:[?#]|$)/i.test(link.href))){
      const original=C.absolute(link.href);
      if(original)urls.push(original);
    }
    return [...new Set(urls)];
  }
  function backgroundSource(element){
    if(element===document.body||element===document.documentElement||!rendered(element))return null;
    const match=getComputedStyle(element).backgroundImage.match(/^url\("([^"]+)"\)$/);
    return C.absolute(match?.[1],document.baseURI);
  }
  function imageRecord(element){
    if(!rendered(element))return null;
    const photo=element.localName==='img';
    const shown=photo?C.absolute(element.currentSrc||element.getAttribute('src'),document.baseURI):backgroundSource(element);
    const lazy=photo&&C.absolute(element.getAttribute('data-src')||element.getAttribute('data-original')||element.getAttribute('data-lazy-src'),document.baseURI);
    const waiting=lazy&&(!shown||element.naturalWidth<=1&&shown!==lazy);
    const url=waiting?lazy:shown;
    if(!url){
      if(photo&&/^(blob:|data:)/i.test(element.currentSrc||element.src)){
        return {id:'local:'+element.localName+':'+(element.currentSrc||element.src).slice(0,100),kind:'image',
          available:false,width:element.naturalWidth,height:element.naturalHeight,
          interface:isInterface(element),reason:'Imagem temporária. Use o menu Salvar imagem como do navegador.'};
      }
      return null;
    }
    const dimensions=photo?{width:element.naturalWidth,height:element.naturalHeight}:measureImage(url,element);
    const ready=!!(!waiting&&dimensions?.width&&dimensions?.height&&(!photo||element.complete));
    return {id:url,kind:'image',webImage:true,url,preview:ready?url:'',
      width:ready?dimensions.width:0,height:ready?dimensions.height:0,available:ready,
      interface:isInterface(element),youtubePreview:C.isYouTubePreview(location.hostname,url,youtubePreviewContext(element)),site:location.hostname,page:pageName(element),
      variants:photo?[...new Set([url,...imageAlternatives(element)])]:[],
      reason:ready?'':photo&&element.complete&&!waiting?'A página não conseguiu carregar esta imagem.':'Aguardando a imagem carregar.'};
  }
  function webImageInventory(){
    const found=new Map();
    function read(root){
      for(const element of root.querySelectorAll('*')){
        if(element.shadowRoot)read(element.shadowRoot);
        if(element.localName!=='img'&&!element.matches('div,article,section,span,a,figure,li,[role="img"],button,header,aside'))continue;
        const record=imageRecord(element);
        if(!record)continue;
        const previous=found.get(record.id);
        if(previous){
          const combined=previous.available?previous:record;
          combined.interface=previous.interface&&record.interface;
          combined.youtubePreview=!!(previous.youtubePreview||record.youtubePreview);
          combined.variants=[...new Set([...(previous.variants||[]),...(record.variants||[])])];
          found.set(record.id,combined);
        }else found.set(record.id,record);
      }
    }
    read(document);
    return [...found.values()];
  }
  function mergeSocialImages(){
    if(!socialPage)return;
    for(const record of webImageInventory()){
      if(!record?.url)continue;
      const id=C.key(record.url),previous=items.get(id);
      if(!previous){items.set(id,{...record,id,site:location.hostname});continue;}
      previous.width=Math.max(previous.width||0,record.width||0);
      previous.height=Math.max(previous.height||0,record.height||0);
      previous.available=previous.available||record.available;
      previous.preview=previous.preview||record.preview;
      previous.webImage=true;
      previous.interface=previous.interface===undefined?record.interface:previous.interface&&record.interface;
      previous.youtubePreview=!!(previous.youtubePreview||record.youtubePreview);
      previous.variants=[...new Set([...(previous.variants||[]),...(record.variants||[])])];
      if(previous.available)previous.reason='';
    }
  }
  function pageName(element) {
    if (adapter.id === 'instagram') {
      const story = /^\/stories\/([A-Za-z0-9_.]+)\/(?:\d+\/?)?$/.exec(location.pathname);
      if (story && story[1] !== 'highlights') return story[1];
      const post = element.closest('article,[role="dialog"]');
      for (const link of post?.querySelectorAll('header a[href]') || []) {
        if (link.origin !== location.origin) continue;
        const account = /^\/([A-Za-z0-9_.]+)\/?$/.exec(link.pathname)?.[1];
        if (account && !/^(explore|reels?|stories|accounts|p)$/i.test(account)) return account;
      }
      return ProfileCollector.profileUrl() ? location.pathname.split('/')[1] : '';
    }
    if (adapter.id === 'x') {
      const tweet = element.closest('article');
      const timestamp = [...(tweet?.querySelectorAll('a[href*="/status/"] time') || [])]
        .find(time => time.closest('article') === tweet)?.closest('a');
      if (timestamp?.origin === location.origin) return /^\/([A-Za-z0-9_]+)\/status\/\d+/.exec(timestamp.pathname)?.[1] || '';
      if (tweet && document.querySelectorAll('article').length === 1) return /^\/([A-Za-z0-9_]+)\/status\/\d+/.exec(location.pathname)?.[1] || '';
    }
    if(adapter.id==='facebook'){
      const post=element.closest('[role="article"],[data-pagelet^="FeedUnit_"],[data-testid="fbfeed_story"]');
      const link=post?.querySelector('a[href*="/posts/"],a[href*="/permalink/"],a[href*="story_fbid="]');
      return link?.href||'';
    }
    if(adapter.id==='linkedin'){
      const post=element.closest('.feed-shared-update-v2,[data-urn^="urn:li:activity"],[data-id^="urn:li:activity"],article');
      return post?.getAttribute('data-urn')||post?.getAttribute('data-id')||post?.querySelector('a[href*="/feed/update/"]')?.href||'';
    }
    return '';
  }
  function socialCaptureInfo(element){
    if(!socialPage||!element)return null;
    const facebook=adapter.id==='facebook';
    const scope=element.closest(facebook?'[data-pagelet^="FeedUnit_"],[data-testid="fbfeed_story"],[role="article"],[role="dialog"]':'.feed-shared-update-v2,[data-urn^="urn:li:activity"],[data-id^="urn:li:activity"],article,[role="dialog"]');
    if(!scope)return null;
    const links=[...scope.querySelectorAll('a[href]')].filter(link=>link.origin===location.origin);
    let postUrl='',post='',page='';
    if(facebook){
      const link=links.find(a=>/\/(?:posts|permalink|photos|videos|reel|stories)\//i.test(a.pathname)||/\/(?:story|photo|watch|permalink)\.php$/i.test(a.pathname)||/^\/watch\/?$/i.test(a.pathname)&&new URL(a.href).searchParams.has('v')||/[?&](?:story_fbid|fbid|v)=/i.test(a.href));
      postUrl=link?.href||'';
      if(!postUrl&&/(?:^|\/)(?:stories|reel|watch|videos)(?:\/|$)/i.test(location.pathname))postUrl=location.href;
      const unit=scope.closest('[data-pagelet^="FeedUnit_"]')?.getAttribute('data-pagelet')||scope.getAttribute('data-pagelet')||'';
      post=unit.replace(/^FeedUnit_/,'');
      if(postUrl){const url=new URL(postUrl);post=post||url.searchParams.get('story_fbid')||url.searchParams.get('fbid')||url.searchParams.get('v')||url.pathname.split('/').filter(Boolean).at(-1)||'';}
      const author=links.map(a=>/^\/([A-Za-z0-9.]+)\/?$/.exec(a.pathname)?.[1]).find(Boolean);
      page=author||'';
    }else{
      const urn=scope.getAttribute('data-urn')||scope.getAttribute('data-id')||'';
      post=/(?:^|:)activity:(\d+)/.exec(urn)?.[1]||'';
      const link=links.find(a=>/\/(?:feed\/update|posts|pulse|events)\//i.test(a.pathname));
      postUrl=link?.href||(post?`${location.origin}/feed/update/${encodeURIComponent(urn)}/`:'');
      if(!postUrl&&/(?:^|\/)(?:feed\/update|posts|pulse|events)\//i.test(location.pathname))postUrl=location.href;
      if(postUrl&&!post){const url=new URL(postUrl);post=url.pathname.split('/').filter(Boolean).at(-1)||'';}
      page=links.map(a=>/^\/in\/([A-Za-z0-9._-]+)\/?$/.exec(a.pathname)?.[1]).find(Boolean)||'';
    }
    let mediaPosition=1;
    const videos=[...scope.querySelectorAll('video')].filter(video=>!video.mediaKeys);
    if(videos.includes(element))mediaPosition=videos.indexOf(element)+1;
    return {site:location.hostname,page,post:String(post||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,40),postUrl,mediaPosition,
      captureId:postUrl?`mse:${postUrl}:${mediaPosition}`:''};
  }
  function add(kind, source, width, height, raw, element) {
    const page = pageName(element);
    const instagramUrl=source?C.key(adapter.transform(source)):'';
    if(adapter.id==='instagram'&&instagramUrl&&[...items.values()].some(item=>item.site==='instagram.com'&&item.kind===kind&&item.url===instagramUrl))return;
    if (!source) {
      if (!raw || !/^(blob:|data:|mediastream:)/i.test(raw)) return;
      if(adapter.id==='instagram'&&kind==='video'&&element?.localName==='video'){
        const info=globalThis.ColetorFeed?.captureInfo(element);
        if(info?.postUrl&&[...items.values()].some(item=>item.site==='instagram.com'&&item.kind==='video'&&item.mseCapture&&item.postUrl===info.postUrl&&item.playerSource===raw))return;
      }
      const mseInfo=socialPage&&kind==='video'&&element?.localName==='video'&&/^blob:/i.test(raw)?socialCaptureInfo(element):null;
      const mseCapture=!!mseInfo?.postUrl;
      const id = `unavailable:${kind}:${mseInfo?.postUrl?mseInfo.postUrl+':':''}${raw.slice(0,200)}`;
      if(mseCapture)captureTargets.set(id,{element,source:raw,info:mseInfo});
      if (!items.has(id)) items.set(id, {id, kind, url:'', preview:'', width:width||0, height:height||0, site:location.hostname, page, available:false,
        mseCapture,mseCaptureId:mseInfo?.captureId||'',reason:mseCapture?'Vídeo temporário acessível; pode ser incluído no lote.':socialPage&&kind==='video'&&/^blob:/i.test(raw)?'Vídeo temporário sem associação segura a uma publicação; permanece como pendência.':'Mídia em fluxo ou endereço temporário; download direto indisponível.'});
      return;
    }
    const url = adapter.transform(source), id = C.key(url);
    const previous = items.get(id);
    if (!previous) items.set(id, {id, kind, url, preview:url, width:width||0, height:height||0, site:location.hostname, page, available:true, reason:''});
    else { previous.width = Math.max(previous.width, width||0); previous.height = Math.max(previous.height, height||0); }
  }
  function scan() {
    if(webGeneral||!document.documentElement)return;
    for(const img of document.images){
      const pictureSources=[...(img.closest('picture')?.querySelectorAll('source[srcset]')||[])].map(source=>source.getAttribute('srcset'));
      const sourceSet=[img.getAttribute('srcset')||img.getAttribute('data-srcset'),...pictureSources].filter(Boolean).join(', ');
      const src=C.bestSource(img.currentSrc||img.getAttribute('src')||img.getAttribute('data-src'),sourceSet,document.baseURI);
      add('image',src,img.naturalWidth||img.width,img.naturalHeight||img.height,img.currentSrc||img.src,img);
    }
    for(const video of document.querySelectorAll('video')){
      if(video.mediaKeys)continue;
      const raw=video.currentSrc||video.getAttribute('src')||video.querySelector('source[src]')?.getAttribute('src');
      add('video',C.absolute(raw,document.baseURI),video.videoWidth||video.clientWidth,video.videoHeight||video.clientHeight,raw,video);
    }
    for(const source of document.querySelectorAll('video source[src]')){
      if(!source.closest('video')?.mediaKeys)add('video',C.absolute(source.getAttribute('src'),document.baseURI),0,0,source.getAttribute('src'),source);
    }
    for(const el of document.querySelectorAll('[style*="background-image"]')){
      const match=el.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/i);
      if(match)add('image',C.absolute(match[1],document.baseURI),el.clientWidth,el.clientHeight,match[1],el);
    }
    mergeSocialImages();
    state.updated=Date.now();
  }
  function laterScan() { if(webGeneral||profileMode) return; clearTimeout(scanTimer); scanTimer = setTimeout(scan, 400); }
  if(!webGeneral)new MutationObserver(laterScan).observe(document.documentElement, {subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset','style']});
  scan();
  function delay(ms) { return new Promise(resolve => { timer = setTimeout(resolve, ms); }); }
  async function collect(limit, additional=false) {
    if (running) return;
    const restore= socialPage ? {left:scrollX,top:scrollY} : null;
    running = true; stopped = false; paused = false; state.phase='running'; state.rounds=0; state.unchanged=0; state.stopReason=''; state.limit=Math.max(1,Math.min(2000,Number(limit)||200));
    if(additional)state.limit=Math.min(2000,items.size+Math.max(1,Math.min(2000,Number(limit)||200)));
    try{
      let previous = items.size;
      while (!stopped && items.size < state.limit && state.rounds < 100) {
        if (paused) { await delay(500); continue; }
        window.scrollBy({top:Math.max(window.innerHeight * 0.85, 500),behavior:'auto'});
        await delay(1400); scan(); state.rounds++;
        state.unchanged = items.size === previous ? state.unchanged + 1 : 0;
        previous = items.size;
        if (state.unchanged >= 5) { state.stopReason='Nenhuma mídia nova após cinco rolagens; a página pode ter terminado ou limitado o carregamento.'; break; }
      }
      if (stopped) { state.phase='cancelled'; state.stopReason='Descoberta interrompida; os resultados são parciais.'; }
      else if (items.size >= state.limit) { state.phase='limited'; state.stopReason='Limite de itens atingido; o resultado pode ser parcial.'; }
      else { state.phase='finished'; if (!state.stopReason) state.stopReason='Limite de rolagens atingido; o resultado pode ser parcial.'; }
    }catch(error){state.phase='finished';state.stopReason=error?.message||'A descoberta foi interrompida; os resultados podem ser parciais.';}
    finally{
      if(restore)window.scrollTo({left:restore.left,top:restore.top,behavior:'instant'});
      running=false;state.updated=Date.now();
    }
  }
  async function profileCollect(options) {
    if(running) return;
    running=true; stopped=false; paused=false; profileMode=true; clearTimeout(scanTimer); items.clear();
    const username=location.pathname.split('/').filter(Boolean)[0] || 'perfil';
    Object.assign(state,{phase:'running',mode:'profile',posts:0,discovered:0,savedVideos:0,pending:[],fatal:'',current:'',stopReason:'',autoStatus:''});
    const control={limit:Math.max(0,Math.min(5000,Number(options.limit)||0)),username,images:options.kind!=='video',videos:options.kind!=='image',stopped:()=>stopped,paused:()=>paused,fatal:()=>state.fatal,update:patch=>Object.assign(state,patch)};
    const handledBlob=new Set();
    control.saveVideo=async(modal,postId,postUrl,isReel,mediaPosition)=>{
      const videos=[...modal.querySelectorAll('video')].filter(v=>{const r=v.getBoundingClientRect();return r.width>=100&&r.height>=100;});
      if(!videos.length&&isReel&&options.autoDownload){
        const marker=modal.querySelector('[aria-label="Reproduzir"],[aria-label="Reproduzir vídeo"],[aria-label="Play"],[aria-label="Play video"]');
        if(marker) try{videos.push(await MediaCapture.startPlayer(modal,marker.closest('button,[role="button"]')||marker.parentElement));}
        catch(error){return {keys:[],issue:error.message};}
      }
      if(!videos.length)return {keys:[],issue:''};
      const keys=[];let issue='';
      for(const video of videos){
        if(video.mediaKeys){issue='Este vídeo usa proteção e não pode ser processado.';continue;}
        const route=location.href;
        const belongs=()=>modal.isConnected&&modal.contains(video)&&location.href===route;
        const direct=C.absolute(MediaInline.sourceOf(video),document.baseURI);
        if(!direct||/[?&](range|bytestart|byteend)=/i.test(direct)){
          const blob=video.currentSrc||video.src;
          if(handledBlob.has(blob)){keys.push('captura:'+postId);continue;}
          if(!options.autoDownload){issue='Vídeo temporário precisa ser baixado diretamente durante a coleta; selecione o modo de download.';continue;}
          try{
            await MediaCapture.download(video,{post:postId,postUrl,page:username,site:'instagram.com',mediaPosition},options.outputFormat,true,()=>stopped,
             undefined,undefined,()=>{if(!belongs())throw Error(MediaInline.retry);});
            handledBlob.add(blob);state.savedVideos=handledBlob.size;keys.push('captura:'+postId);
          }catch(error){issue=MediaInline.errorMessage(error,'Vídeo não verificado.');}
          continue;
        }
        const id='instagram-video:'+postId+':'+C.key(direct);
        const format=/\.m3u8(?:[?#]|$)/i.test(direct)?'hls':/\.mpd(?:[?#]|$)/i.test(direct)?'dash':'direct';
        const sourceType=[...video.querySelectorAll('source[src]')].find(node=>node.src===direct)?.type||'';
        try{
          const item=await MediaInline.confirm({id,kind:'video',url:direct,format,
            width:video.videoWidth||0,height:video.videoHeight||0,site:'instagram.com',page:username,post:postId,postUrl,mediaPosition,available:true},
           ()=>belongs()&&C.absolute(MediaInline.sourceOf(video),document.baseURI)===direct,{sourceType});
          items.set(id,item);keys.push(id);
        }catch(error){issue=MediaInline.errorMessage(error,'Vídeo não verificado.');}
      }
      return {keys,issue};
    };
    function save(img,postId,mediaPosition) {
      const pictureSources=[...(img.closest('picture')?.querySelectorAll('source[srcset]')||[])].map(s=>s.getAttribute('srcset')).join(', ');
      const sourceSet=[img.getAttribute('srcset'),pictureSources].filter(Boolean).join(', ');
      const url=C.bestSource(img.currentSrc||img.src,sourceSet,document.baseURI);
      if(!url) return null;
      let filename; try {filename=new URL(url).pathname.split('/').pop();} catch {return null;}
      const id=`instagram:${postId}:${filename}`;
      const old=items.get(id);
      const found={id,kind:'image',url,preview:url,width:img.naturalWidth||img.width||0,height:img.naturalHeight||img.height||0,site:'instagram.com',page:username,post:postId,mediaPosition,available:true,reason:''};
      if(!old || found.width>old.width) items.set(id,found);
      return id;
    }
    try {
      const result=await ProfileCollector.run(control,save);
      Object.assign(state,{phase:result.phase,stopReason:result.reason,pending:result.pending});
      if(options.autoDownload && result.phase!=='cancelled') {
        if(!items.size) state.autoStatus=state.savedVideos?`${state.savedVideos} vídeo(s) salvo(s).`:'Nenhuma mídia encontrada para iniciar o download.';
        else {
          state.autoStatus='Enviando mídias para a fila de download…';
          const response=await chrome.runtime.sendMessage({target:'worker',action:'enqueue',items:[...items.values()],skip:options.skip,outputFormat:options.outputFormat});
          state.autoStatus=response?.error ? `Não foi possível iniciar a fila: ${response.error}` : `Fila iniciada com até ${items.size} mídia(s); confira o andamento abaixo.`;
        }
      }
    } catch(error) { Object.assign(state,{phase:'finished',stopReason:error.message || 'Não foi possível coletar este perfil.',autoStatus:''}); }
    finally { running=false; }
  }
  async function feedCollect(options){
   if(running)return;running=true;stopped=false;paused=false;profileMode=true;clearTimeout(scanTimer);items.clear();Object.assign(state,{phase:'running',mode:'feed',posts:0,discovered:0,pending:[],stopReason:'',autoStatus:''});
   try{const result=await ColetorFeed.collect(patch=>Object.assign(state,patch),()=>stopped,()=>paused,options.outputFormat);for(const item of result.items)items.set(item.id,item);state.pending=result.pending;state.phase=stopped?'cancelled':'finished';state.stopReason=stopped?'Coleta interrompida; resultado parcial.':'Feed carregado examinado; itens indisponíveis constam nas pendências.';if(result.savedVideos)state.autoStatus=result.savedVideos+' vídeo(s) salvo(s).';if(!stopped&&result.items.length){let r=await chrome.runtime.sendMessage({target:'worker',action:'enqueue',items:result.items,skip:options.skip,outputFormat:options.outputFormat});state.autoStatus=[state.autoStatus,r?.error||'Mídias adicionadas à fila.'].filter(Boolean).join(' ');}}
   catch(e){state.phase='finished';state.stopReason=e.message||'Falha ao examinar o feed.';}finally{running=false;}
  }
  async function feedScan(){
   if(running)throw Error('Já existe uma coleta em andamento.');
   if(!globalThis.ColetorFeed?.inventoryLoaded)throw Error('O inventário do Instagram ainda não está pronto. Atualize a aba e tente novamente.');
   running=true;stopped=false;paused=false;clearTimeout(scanTimer);
   Object.assign(state,{phase:'running',mode:'feed',posts:0,discovered:0,pending:[],stopReason:'',autoStatus:''});
   try{
    const route=location.href,result=await ColetorFeed.inventoryLoaded();
    if(location.href!==route)result.pending.push({id:'instagram',reason:'A página mudou durante a descoberta.'});
    for(const [id,previous] of instagramInventoryPrevious){if(previous)items.set(id,previous);else items.delete(id);}
    instagramInventoryPrevious.clear();
    for(const item of result.items){
     const genericId=item.url?C.key(adapter.transform(item.url)):'';
     if(genericId)for(const [id,existing] of items){
      if(id===genericId&&id!==item.id&&!instagramInventoryPrevious.has(id)&&existing.kind===item.kind&&existing.url===item.url){instagramInventoryPrevious.set(id,existing);items.delete(id);}
     }
     if(item.mseCapture&&item.playerSource)for(const [id,existing] of items){
      if(id===`unavailable:video:${item.playerSource.slice(0,200)}`&&!instagramInventoryPrevious.has(id)&&existing.kind==='video'&&!existing.available){
       instagramInventoryPrevious.set(id,existing);items.delete(id);
      }
     }
     if(!instagramInventoryPrevious.has(item.id))instagramInventoryPrevious.set(item.id,items.get(item.id)||null);
     items.set(item.id,item);
    }
    Object.assign(state,{phase:'finished',posts:new Set(result.items.map(item=>item.post).filter(Boolean)).size,
     discovered:result.items.length,mediaCount:result.items.length,pending:result.pending,autoStatus:'',
     stopReason:'Inventário atualizado. Nenhuma mídia foi enfileirada ou baixada.'});
   }catch(error){state.phase='finished';state.stopReason=error.message||'Falha ao descobrir as mídias já expostas.';}
   finally{running=false;state.updated=Date.now();}
  }
  async function captureSocialCandidates(message){
    if(!socialPage||!globalThis.MediaCapture)throw Error('A captura de vídeos temporários está indisponível nesta página.');
    if(running)throw Error('Aguarde a descoberta atual antes de baixar os vídeos temporários.');
    const ids=[...new Set((Array.isArray(message.ids)?message.ids:[]).filter(id=>typeof id==='string'))].slice(0,100);
    if(!ids.length)throw Error('Nenhum vídeo temporário acessível foi selecionado.');
    const currentStatus=await chrome.runtime.sendMessage({target:'worker',action:'status'});
    if(['running','paused'].includes(currentStatus?.job?.status))throw Error('Aguarde a fila atual antes de baixar vídeos temporários.');
    const result={saved:0,skipped:0,failed:[],cancelled:false};
    for(const id of ids){
      const target=captureTargets.get(id),candidate=items.get(id);
      if(!target||!candidate?.mseCapture){result.failed.push({id,error:'O vídeo temporário não está mais disponível na página.'});continue;}
      const video=target.element;
      const currentSource=()=>video.currentSrc||video.getAttribute('src')||video.querySelector('source[src]')?.getAttribute('src')||'';
      const currentInfo=()=>socialCaptureInfo(video);
      const valid=()=>video.isConnected&&currentSource()===target.source&&(()=>{const info=currentInfo();return info?.postUrl===target.info.postUrl&&info?.post===target.info.post&&info?.mediaPosition===target.info.mediaPosition;})();
      if(!valid()){result.failed.push({id,error:'A publicação ou o vídeo mudou desde a descoberta.'});continue;}
      const info={kind:'video',format:'mse',...target.info,skip:message.skip===true};
      try{
        const outcome=await MediaCapture.download(video,info,message.outputFormat||'original',true,()=>stopped,
          ()=>{state.autoStatus='Aguardando os próximos trechos do vídeo…';state.updated=Date.now();},
          ()=>{state.autoStatus='Processando vídeo temporário…';state.updated=Date.now();},
          ()=>{if(!valid())throw Error(MediaInline.retry);});
        if(outcome?.skipped)result.skipped++;else result.saved++;
      }catch(error){
        result.failed.push({id,error:MediaInline.errorMessage(error,'Não foi possível processar o vídeo temporário.')});
        const latest=await chrome.runtime.sendMessage({target:'worker',action:'status'}).catch(()=>null);
        if(latest?.job?.cancelledByUser===true){result.cancelled=true;break;}
      }
    }
    state.autoStatus='';state.updated=Date.now();
    return result;
  }
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (!message || message.target !== 'collector') return;
    if (message.action === 'web-overlay-settings') {
      if(sender.id!==chrome.runtime.id){reply({ok:false});return;}
      document.querySelectorAll('.mc-web-image-download,.mc-web-image-notice').forEach(control=>control.remove());
      reply({ok:true});return;
    }
    if (message.action === 'snapshot') { if(!profileMode) scan(); reply({items:[...items.values()], state:{...state}, adapter:adapter.label, url:location.href, documentToken}); }
    if (message.action === 'start') { if(!running){profileMode=false; state.mode='page'; collect(message.limit);} reply({ok:true}); }
    if (message.action === 'social-discover') {
      if(!socialPage){reply({error:'A descoberta estendida está disponível apenas no Facebook e LinkedIn.'});return;}
      if(running){reply({error:'Já existe uma descoberta em andamento.'});return;}
      profileMode=false;state.mode='social';collect(message.limit,true);reply({ok:true});return;
    }
    if(message.action==='social-capture'){
      if(sender.id!==chrome.runtime.id||!sender.url?.startsWith(chrome.runtime.getURL(''))){reply({error:'Abra o painel para baixar vídeos temporários.'});return;}
      captureSocialCandidates(message).then(reply,error=>reply({error:error?.message||'Falha ao capturar vídeos temporários.'}));return true;
    }
    if (message.action === 'feed-start') { if(running) reply({error:'Já existe uma coleta em andamento.'}); else if(!globalThis.ColetorFeed) reply({error:'Abra o feed do Instagram.'}); else { feedCollect(message);reply({ok:true}); } }
    if (message.action === 'feed-scan') { if(running) reply({error:'Já existe uma coleta em andamento.'}); else if(!globalThis.ColetorFeed?.inventoryLoaded) reply({error:'Abra ou atualize a página do Instagram e tente novamente.'}); else { feedScan().then(()=>reply({ok:true}),error=>reply({error:error?.message||'Falha na descoberta.'}));return true; } }
    if (message.action === 'instagram-capture') {
      if(sender.id!==chrome.runtime.id||!sender.url?.startsWith(chrome.runtime.getURL(''))){reply({error:'Abra o painel para capturar os vídeos selecionados.'});return;}
      if(!globalThis.ColetorFeed?.captureSelected){reply({error:'A captura MSE do Instagram está indisponível nesta página.'});return;}
      if(running){reply({error:'Aguarde a descoberta terminar antes de baixar.'});return;}
      const ids=[...new Set((Array.isArray(message.ids)?message.ids:[]).filter(id=>typeof id==='string'))].slice(0,100);
      ColetorFeed.captureSelected(ids,message.outputFormat||'original',message.skip===true,message.grant).then(reply,error=>reply({error:error?.message||'Não foi possível capturar os vídeos selecionados.'}));return true;
    }
    if (message.action === 'profile-start') { if(running) reply({error:'Já existe uma coleta em andamento.'}); else if(!ProfileCollector.profileUrl()) reply({error:'Abra a grade de um perfil do Instagram antes de iniciar.'}); else { profileCollect(message); reply({ok:true}); } }
    if (message.action === 'pause') { if (running) { paused = !paused; state.phase = paused ? 'paused' : 'running'; } reply({ok:true}); }
    if (message.action === 'stop') { stopped=true; paused=false; reply({ok:true}); }
    if (message.action === 'clear') { items.clear();captureTargets.clear();instagramInventoryPrevious.clear(); if(!profileMode) scan(); reply({ok:true}); }
  });
  if(webGeneral){
    let walk;
    globalThis.ColetorWebImages=(step,id)=>{
      if(step==='restore'){
        if(walk?.id===id){window.scrollTo({left:walk.x,top:walk.y,behavior:'instant'});walk=null;}
        return null;
      }
      if(step==='start'||step==='advance'&&walk?.id!==id){
        walk={id,x:scrollX,y:scrollY};
        window.scrollTo({left:scrollX,top:0,behavior:'instant'});
      }else if(step==='advance'){
        window.scrollBy({top:Math.max(100,innerHeight*0.8),behavior:'instant'});
      }
      const scroll=document.scrollingElement;
      return {documentToken,url:location.href,items:webImageInventory(),atEnd:!scroll||scroll.scrollHeight<=scroll.scrollTop+innerHeight+2};
    };
  }
  globalThis.ColetorInline={startProfile:opts=>{if(running)return false;profileCollect(opts);return true;},isRunning:()=>running};
  globalThis.__coletorMidias = true;
})();
