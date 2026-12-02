let fixedTabId=Number(new URL(location.href).searchParams.get('tab'))||null;let tabId=fixedTabId;
const $=id=>document.getElementById(id),selected=new Set(),quality=new Map(),qualityLists=new Map(),qualitySources=new Map(),imageVariants=new Map(),imageVariantLists=new Map(),imageVariantPending=new Set(),imageVariantErrors=new Map(),verifiedVideos=new Map();
let transfers={},starting=new Map(),statusBusy=false;
let items=[],state={},history={},job=null,fingerprint='',busy=false,playerItems=[],lastPlayerScan=0,webGeneral=false,socialCollector=false,currentPageKey='';
async function askTab(action,extra={}){if(!tabId)throw Error('Nenhuma aba selecionada.');const r=await chrome.tabs.sendMessage(tabId,{target:'collector',action,...extra},{frameId:0});if(r?.error)throw Error(r.error);return r;}
async function askWorker(action,extra={}){const r=await chrome.runtime.sendMessage({target:'worker',action,...extra});if(r?.error)throw Error(r.error);return r;}
function report(e){const status=$('action-status');status.hidden=false;status.textContent=e?.message||String(e);}
function rejectedSummary(rejected=[]){
 if(!rejected.length)return '';
 const reasons=[...new Set(rejected.map(item=>item?.reason).filter(Boolean))].slice(0,2);
 const videos=rejected.filter(item=>item?.kind==='video').length,other=rejected.length-videos;
 const countText=[videos?`${videos} vídeo(s)`:null,other?`${other} mídia(s)`:null].filter(Boolean).join(' e ');
 return `${countText} não foram enfileirados.${reasons.length?` ${reasons.join(' ')}`:''}`;
}
async function consumeContextVideoNotice(){
 if(!Number.isInteger(tabId))return;
 const key=`context-video-notice:${tabId}`,stored=await chrome.storage.session.get(key),notice=stored[key];
 if(!notice?.message)return;
 await chrome.storage.session.remove(key).catch(()=>{});
 report(notice.message);
}
function historyKey(id){return MediaNativeStream.transferKey(String(id),'history');}
function wasDownloaded(id){return !!(history[historyKey(id)]||history[id]);}
const imageSizes=[100,200,300,400,500,600,700,800,900,1000,1001];
let overlayPort, lastConnectAttempt=0;
const legacyHoverDisabledHosts=new Set();
let nativeDestination=false,videoMinimum=500;
const videoMinimumStorageKey='webVideoMinimum';
let videoMinimumReady=Promise.resolve();
function activeVideoMinimum(){return videoMinimum;}
globalThis.mediaCollectorVideoMinimum=activeVideoMinimum;
globalThis.mediaCollectorVideoMinimumReady=()=>videoMinimumReady;
function persistImageFilters(){
 chrome.storage.local.set({webHoverOptions:imageFilters()}).catch(report);
}
function disableLegacyHover(host){
 if(!host||legacyHoverDisabledHosts.has(host))return;
 legacyHoverDisabledHosts.add(host);
 chrome.storage.local.get(['webHoverDisabled']).then(({webHoverDisabled={}})=>{
  if(webHoverDisabled[host])return;
  chrome.storage.local.set({webHoverDisabled:{...webHoverDisabled,[host]:true}});
 }).catch(()=>{});
}
function showFile(downloadId,filename){
 return filename?askWorker('destination-reveal',{filename}):chrome.downloads.show(downloadId);
}
async function refreshDestination(){
 let result;
 try{result=await askWorker('destination-get');}
 catch(error){result={available:false,destination:null,error:error.message,nativeError:error.message,extensionId:chrome.runtime.id,nativeHost:'com.media_collector.processor'};}
 nativeDestination=result.available===true;
 $('destination-choose').disabled=false;
 $('destination-downloads').disabled=!nativeDestination;
 $('destination-downloads').checked=result.destination?.isDownloads===true;
 $('destination-recovery').hidden=nativeDestination;
 $('destination-browser-mode').hidden=nativeDestination;
 const extensionId=result.extensionId||chrome.runtime.id,hostName=result.nativeHost||'com.media_collector.processor';
 if(!nativeDestination){
  const nativeError=result.nativeError||result.error||'Não houve resposta do auxiliar local.';
  const mismatch=/forbidden|denied|permission|access/i.test(nativeError);
  const missing=/not found|not installed|could not find/i.test(nativeError);
  const diagnosis=missing?'O host nativo não foi encontrado no registro deste navegador.':mismatch?'O navegador recusou o host nativo. Isso pode indicar que o ID atual da extensão não está em allowed_origins.':'Não foi possível completar o handshake com o host nativo.';
  $('destination-diagnostic').textContent=`${diagnosis} Resposta: ${nativeError}. Host: ${hostName}. ID desta instalação: ${extensionId}.`;
  $('destination-extension-id').textContent=extensionId;
  const browser=await nativeBrowserName();
  $('destination-install-command').textContent=`python3 -B native/install.py --browser ${browser} --extension-id ${extensionId}`;
  $('destination-choose').textContent='Configurar auxiliar / escolher pasta';
  $('destination-recovery').open=true;
  $('destination-status').textContent=result.destination?.mode==='browser'
   ?'Destino do navegador escolhido explicitamente. Pode haver uma pergunta por arquivo. Auxiliar local indisponível; o destino salvo não foi alterado.'
   :result.destination?.folder
    ?`Destino local mantido: ${result.destination.folder}. Auxiliar indisponível; downloads locais pausados até reconectar ou escolher o navegador explicitamente.`
    :`${diagnosis} A gravação local está pausada. Use “Configurar auxiliar” para corrigir o registro ou escolha o destino do navegador explicitamente.`;
  return;
 }
 $('destination-recovery').open=false;
 $('destination-choose').textContent=result.destination?.mode==='folder'&&!result.destination.isDownloads?'Alterar pasta padrão':'Escolher pasta para os downloads';
 $('destination-status').textContent=result.error||(
  result.destination?.mode==='browser'
   ?'Destino do navegador escolhido explicitamente. A preferência “perguntar onde salvar” pode abrir um diálogo a cada arquivo.'
   :result.destination?.isDownloads
    ?`Gravação direta em ${result.destination.folder}`
   :result.destination?.folder
    ?`Memorizada: ${result.destination.folder}`
    :'Auxiliar local conectado. Escolha Downloads ou uma pasta para gravar diretamente.');
}
async function nativeBrowserName(){
 if(/\bcomet\b/i.test(navigator.userAgent||''))return 'comet';
 try{if(await navigator.brave?.isBrave?.())return 'brave';}catch{}
 return 'chrome';
}
async function chooseSaveDestination(remember=false){
 if(!nativeDestination)throw Error('O auxiliar local não está conectado. Abra “Diagnóstico e configuração do auxiliar” ou escolha explicitamente o destino do navegador.');
 const result=await askWorker('destination-choose',{remember});
 if(result.cancelled)return null;
 return result.destination;
}
$('destination-choose').onclick=()=>action(async()=>{
 if(!nativeDestination){$('destination-recovery').hidden=false;$('destination-recovery').open=true;report('Auxiliar local indisponível. Confira o ID desta extensão e copie o comando de registro.');return;}
 const chosen=await chooseSaveDestination(true);
 if(!chosen||chosen.mode!=='folder')return;
 await refreshDestination();
});
$('destination-recheck').onclick=()=>action(refreshDestination);
$('destination-copy-command').onclick=()=>action(async()=>{
 const command=$('destination-install-command').textContent;
 try{await navigator.clipboard.writeText(command);report('Comando copiado. Execute-o no diretório da extensão para registrar o host com o ID atual.');}
 catch{report('Copie manualmente o comando exibido e execute-o no diretório da extensão.');}
});
$('destination-browser-mode').onclick=()=>action(async()=>{
 await askWorker('destination-browser',{enabled:true});await refreshDestination();
 report('Destino do navegador selecionado explicitamente. As preferências do navegador podem perguntar onde salvar cada arquivo.');
});
$('destination-downloads').onchange=()=>action(async()=>{
 try{await askWorker('destination-downloads',{enabled:$('destination-downloads').checked});}
 finally{await refreshDestination();}
});
function currentImageSize(){return $('web-image-filter').checked?(imageSizes[Number($('web-image-size').value)]||100):0;}
function syncOverlay(){
 if(!tabId)return;
 if(!overlayPort){
  const port=chrome.runtime.connect({name:'media-collector-web-overlay'});
  overlayPort=port;
  port.onDisconnect.addListener(()=>{if(overlayPort===port)overlayPort=null;});
 }
 try{
  overlayPort.postMessage({tabId,enabled:false,minimum:0,includeInterface:false,originals:[]});
 }catch{overlayPort=null;}
}
function updateImageSize(){
 const size=currentImageSize(),label=!size?'Sem mínimo':size===1001?'Acima de 1000 × 1000 px':`A partir de ${size} × ${size} px`;
 $('web-image-size').disabled=!size;
 $('web-image-size-label').textContent=label;
 $('web-image-size').setAttribute('aria-valuetext',label);
}
function normalizeVideoMinimum(value){return MediaCore.normalizeVideoMinimum(value);}
function imageSizeIndex(minimum){const value=Number(minimum);if(!Number.isFinite(value)||value<=100)return 0;if(value>1000)return imageSizes.length-1;return Math.max(0,imageSizes.indexOf(Math.floor(value/100)*100));}
function videoThresholdLabel(){return videoMinimum===0?'Qualquer dimensão de vídeo verificada':`Acima de ${videoMinimum} × ${videoMinimum} px`;}
function updateVideoMinimum(){const label=videoThresholdLabel();$('web-video-size').value=String(videoMinimum);$('web-video-size-label').textContent=label;$('web-video-size').setAttribute('aria-valuetext',label);}
function videoQualityAllowed(option){const minimum=activeVideoMinimum();return Number(option.width)>minimum&&Number(option.height)>minimum;}
function hasVerifiedVideoDimensions(option){return Number.isFinite(Number(option?.width))&&Number.isFinite(Number(option?.height))&&Number(option.width)>0&&Number(option.height)>0;}
function videoThresholdError(){const minimum=activeVideoMinimum();return `Nenhuma qualidade confirmada atende ao limite acima de ${minimum} × ${minimum} px.`;}
function videoDimensionsUnavailableError(){return 'Dimensões indisponíveis; não foi possível aplicar o filtro de vídeo. Abra a lateral e use “Verificar fonte” para conferir esta mídia.';}
function videoOptionsError(options){return (options||[]).some(hasVerifiedVideoDimensions)?videoThresholdError():videoDimensionsUnavailableError();}
function selectVideoQuality(item,eligible){
 if(item.quality!==undefined&&!eligible.some(option=>String(option.id)===String(item.quality)))
  throw Error('A qualidade selecionada saiu do filtro atual. Atualize a qualidade antes de baixar.');
 const option=eligible.find(candidate=>item.quality!==undefined&&String(candidate.id)===String(item.quality))||eligible[0];
 if(!hasVerifiedVideoDimensions(option))throw Error(videoDimensionsUnavailableError());
 item.quality=option.id;item.width=Number(option.width);item.height=Number(option.height);
 return option;
}
function refreshVideoQualityLists(){
 for(const [id,source] of qualitySources){
  const item=items.find(candidate=>candidate.id===id);
  const options=item?.kind==='video'&&['hls','dash'].includes(item.format)?source.filter(videoQualityAllowed):source;
  qualityLists.set(id,options);
  const chosen=quality.get(id);
  if(chosen!==undefined&&!options.some(option=>String(option.id)===String(chosen)))quality.delete(id);
 }
}
function persistVideoMinimum(){chrome.storage.local.set({[videoMinimumStorageKey]:videoMinimum}).catch(report);}
function effectiveItem(item){return {...item,...(imageVariants.get(item.id)||{})};}
function passesImageFilter(item){
 return imageAllowed(item,imageFilters());
}
function imageFilters(){
 return {includeInterface:$('web-image-interface').checked,minimum:currentImageSize(),
  minWidth:Number($('min-width').value)||0,minHeight:Number($('min-height').value)||0};
}
function imageAllowed(item,filters){
 if(item.youtubePreview)return !item.interface||filters.includeInterface;
 return (!item.interface||filters.includeInterface)&&item.width>=Math.max(filters.minimum,filters.minWidth)&&item.height>=Math.max(filters.minimum,filters.minHeight);
}
function needsImageVariant(item){return webGeneral&&item.kind==='image'&&item.variants?.length>1&&!passesImageFilter(effectiveItem(item));}
function audioKnown(item){return item?.expectedAudio===true||item?.expectedAudio===false;}
function requiresAudioEvidence(item){return item?.kind==='video'&&item?.format==='mse';}
function mergeExpectedAudio(item,value){
 if(typeof value!=='boolean')return;
 if(audioKnown(item)&&item.expectedAudio!==value)throw Error('A confirmação de áudio da mídia está em conflito. Atualize e verifique a fonte.');
 item.expectedAudio=value;
}
function inspectableStream(item){return item?.kind==='video'&&['hls','dash'].includes(item.format)&&!!item.url;}
function needsVerification(item){return item?.kind==='video'&&!inspectableStream(item)&&((requiresAudioEvidence(item)&&!audioKnown(item))||webGeneral&&(!item.width||!item.height)&&item.url);}
function unconfirmedSource(item){return item?.association==='observed-candidate'||item?.kind==='video'&&item?.association==='player'&&!item.available&&!item.capture;}
function filtered(){return items.filter(i=>{
 if(unconfirmedSource(i))return false;
 if(webGeneral&&i.kind==='image'){
  if(!['all','image'].includes($('kind').value)||i.interface&&!$('web-image-interface').checked)return false;
  return !i.available||needsImageVariant(i)||passesImageFilter(effectiveItem(i));
 }
 if(needsVerification(i)||(i.kind==='video'&&i.association==='player'&&!i.available&&!i.url))return ['all','video'].includes($('kind').value);
 if(needsImageVariant(i))return ['all','image'].includes($('kind').value);
 const effective=effectiveItem(i);
 if(inspectableStream(effective)&&(!effective.width||!effective.height))
  return MediaCore.visible(effective,{kind:$('kind').value,minWidth:$('min-width').value,minHeight:$('min-height').value});
 return (!(effective.kind==='video'&&effective.width&&effective.height)||MediaCore.webEligible(effective,0,activeVideoMinimum()))&&MediaCore.visible(effective,{kind:$('kind').value,minWidth:$('min-width').value,minHeight:$('min-height').value});
});}
function selectedItems(){return filtered().filter(i=>i.available&&!needsVerification(i)&&!needsImageVariant(i)&&selected.has(i.id)).map(i=>{const variant=imageVariants.get(i.id);return {...i,...(variant||{}),id:variant?(webGeneral?variant.url:MediaCore.key(variant.url)):i.id,quality:quality.get(i.id)};});}
async function loadQuality(item,button){button.disabled=true;button.textContent='Lendo…';try{const source=await StreamTools.inspect(item.url,item.format);qualitySources.set(item.id,source);mergeExpectedAudio(item,source.expectedAudio);refreshVideoQualityLists();const options=qualityLists.get(item.id)||[];if(item.kind==='video'&&!options.length)throw Error(videoOptionsError(source));if(options.length&&!quality.has(item.id))quality.set(item.id,options[0].id);renderGrid();}catch(e){button.textContent=e.message||'Qualidades indisponíveis';button.disabled=false;}}
function transferFor(item){
 const output=item.kind==='audio'&&!['mp3','m4a','audio-original'].includes($('video-format').value)?'audio-original':$('video-format').value;
 return transfers[MediaNativeStream.transferKey(item.url,output)];
}
async function readVideoDimensions(item){
 let size=item.association==='player-source'?await askWorker('player-source-confirm',{
  tabId,frameId:item.frameId,documentId:item.documentId,player:item.player,
  rawSource:item.rawSource,url:item.url,sourceProof:item.sourceProof
 }).catch(()=>null):item.association==='player'?await askWorker('player-metadata',{tabId,documentId:item.documentId,player:item.player,url:item.url}).catch(()=>null):null;
 if(!size?.width)size=await new Promise((resolve,reject)=>{
  const video=document.createElement('video');let timer;
  const audioPresence=()=>{
   if(video.audioTracks&&Number.isInteger(video.audioTracks.length))return video.audioTracks.length>0;
   if(typeof video.mozHasAudio==='boolean')return video.mozHasAudio;
   if(Number(video.webkitAudioDecodedByteCount)>0)return true;
   return null;
  };
  const finish=(result,error)=>{clearTimeout(timer);video.removeAttribute('src');video.load();error?reject(Error(error)):resolve(result);};
  timer=setTimeout(()=>finish(null,'Não foi possível verificar as dimensões.'),12000);
  video.onloadedmetadata=()=>finish({width:video.videoWidth,height:video.videoHeight,expectedAudio:audioPresence()});
  video.onerror=()=>finish(null,'Não foi possível ler os metadados do vídeo.');video.preload='metadata';video.src=item.url;
 });
 return size;
}
function mediaState(item){
 if(starting.has(item.id))return {state:'starting',phase:'Iniciando…'};
 return transferFor(item);
}
async function quickDownload(item,again=false,destination){
 if(starting.has(item.id))return;
 starting.set(item.id,true);renderGrid();
 try{
  if(needsVerification(item)){
   if(item.association==='observed-candidate'||item.association==='player-source')await verifyVideo(item);
   else{
    const confirmation=await askWorker('player-confirm',{tabId,documentId:item.documentId,player:item.player,url:item.url});
    const output=$('video-format').value;
    if(!confirmation.mp4||!['mp4','original'].includes(output))await verifyVideo(item);
   }
  }
  await downloadMedia([{...item,quality:quality.get(item.id)}],true,again,destination);
 }catch(error){
  const output=item.kind==='audio'&&!['mp3','m4a','audio-original'].includes($('video-format').value)?'audio-original':$('video-format').value;
  transfers[MediaNativeStream.transferKey(item.url,output)]={output,state:'failed',error:error.message,updatedAt:Date.now()};
  await askWorker('transfer-error',{item:{...item,output},error:error.message}).catch(()=>{});
  report(error);
 }finally{starting.delete(item.id);renderGrid();await refresh();}
}
async function verifyVideo(item){
 const verifiedTab=tabId;
     let size,linkedMetadata=null;
     if(item.association==='player-source'){
      linkedMetadata=await askWorker('player-source-confirm',{tabId,frameId:item.frameId,documentId:item.documentId,
       player:item.player,rawSource:item.rawSource,url:item.url,sourceProof:item.sourceProof});
      item.width=linkedMetadata.width;item.height=linkedMetadata.height;
      mergeExpectedAudio(item,linkedMetadata.expectedAudio);
      item.expectedBytes=linkedMetadata.expectedBytes;
     }
     if(item.association==='observed-candidate'){
      const confirmation=await askWorker('observed-source-confirm',{tabId,frameId:item.frameId,documentId:item.documentId,url:item.url});
      if(confirmation.kind!==item.kind||confirmation.format!==item.format||confirmation.origin!==item.sourceOrigin)
       throw Error('A fonte mudou de tipo ou origem. Atualize a lista.');
      item.mime=confirmation.mime;item.expectedBytes=confirmation.expectedBytes;
      item.mp4Direct=confirmation.kind==='video'&&confirmation.format==='direct'&&confirmation.mime==='video/mp4';
     }
     if(['hls','dash'].includes(item.format)){
      const source=await StreamTools.inspect(item.url,item.format);qualitySources.set(item.id,source);mergeExpectedAudio(item,source.expectedAudio);refreshVideoQualityLists();
      const options=qualityLists.get(item.id)||[];
      if(!options.length)throw Error(videoOptionsError(source));
      qualityLists.set(item.id,options);quality.set(item.id,options[0].id);size={...linkedMetadata,...options[0],
       width:options[0].width||linkedMetadata?.width,height:options[0].height||linkedMetadata?.height,
       expectedAudio:typeof source.expectedAudio==='boolean'?source.expectedAudio:linkedMetadata?.expectedAudio};
      if(item.association==='observed-candidate')await StreamTools.resolve(item.url,item.format,options[0].id);
     }else{
      size=linkedMetadata||await readVideoDimensions(item);
      item.width=size.width;item.height=size.height;
      mergeExpectedAudio(item,size.expectedAudio);
      const minimum=activeVideoMinimum();
      if(!MediaCore.webEligible({kind:'video',...size},0,minimum)){renderGrid();throw Error(`O vídeo não está acima de ${minimum} × ${minimum} px.`);}
     }
     if(requiresAudioEvidence(item)&&!audioKnown(item))throw Error('A captura MSE exige confirmação da presença ou ausência de áudio.');
     if(tabId!==verifiedTab||!items.some(current=>current.id===item.id&&current.url===item.url))throw Error('A página mudou. Atualize a lista.');
     verifiedVideos.set(item.id,{url:item.url,width:size.width,height:size.height});item.width=size.width;item.height=size.height;fingerprint='';renderGrid();
}
function renderGrid(){
 const list=filtered(),available=list.filter(i=>i.available&&!needsVerification(i)&&!needsImageVariant(i)),uncertain=items.filter(i=>unconfirmedSource(i)&&(['all','video'].includes($('kind').value)||i.kind===$('kind').value));$('count').textContent=`${list.length} · ${available.filter(i=>selected.has(i.id)).length}`;$('select-all').textContent=available.length&&available.every(i=>selected.has(i.id))?'Limpar seleção':'Selecionar visíveis';$('empty').hidden=!!list.length;$('grid').replaceChildren();
 $('unconfirmed-media').hidden=!uncertain.length;$('unconfirmed-count').textContent=String(uncertain.length);$('unconfirmed-grid').replaceChildren();
 for(const item of list){const tile=document.createElement('div');tile.dataset.mediaId=item.id;tile.className=`tile${item.available?'':' disabled'}`;
  const check=document.createElement('input');check.type='checkbox';check.checked=selected.has(item.id);check.disabled=!item.available||needsVerification(item)||needsImageVariant(item);check.setAttribute('aria-label',`Selecionar ${item.kind==='image'?'foto':item.kind==='audio'?'áudio':'vídeo'}`);check.onchange=()=>{check.checked?selected.add(item.id):selected.delete(item.id);renderGrid();};tile.append(check);
  if(item.kind==='image'&&item.preview){const im=document.createElement('img');im.loading='lazy';im.alt='Prévia';im.src=item.preview;im.referrerPolicy='no-referrer';tile.append(im);}else{const p=document.createElement('span');p.className='placeholder';p.textContent=item.kind==='video'?'▷':item.kind==='audio'?'♫':'◇';tile.append(p);}
  const variant=imageVariants.get(item.id);const historyIdentity=variant?(webGeneral?variant.url:MediaCore.key(variant.url)):item.id;
  const meta=document.createElement('span');meta.className='meta';meta.textContent=`${item.kind==='video'?'Vídeo':item.kind==='audio'?'Áudio':'Foto'}${item.playerLabel?` · ${item.playerLabel}`:''}${item.format==='hls'?' · HLS':item.format==='dash'?' · DASH':''}${item.width&&item.height?` · ${item.width}×${item.height}`:''}${item.duration?` · ${Math.round(item.duration)} s`:''}${item.kind==='video'?(item.expectedAudio===true?' · áudio confirmado':item.expectedAudio===false?' · sem áudio confirmado':' · áudio não confirmado'):item.kind==='audio'?' · faixa de áudio':''}${wasDownloaded(historyIdentity)?' · baixado':''}${item.reason?` · ${item.reason}`:''}`;tile.append(meta);
  if(needsVerification(item)&&item.available&&['player','player-source','observed-candidate'].includes(item.association)){
  const button=document.createElement('button');button.className='text-button quality';button.textContent=requiresAudioEvidence(item)&&!audioKnown(item)?'Verificar fonte e áudio':'Verificar dimensões e fonte';
   button.onclick=async()=>{
    button.disabled=true;button.textContent='Verificando…';
    try{await verifyVideo(item);}catch(error){button.textContent=error.message||'Não foi possível verificar';button.disabled=false;}
   };tile.append(button);
  }
  if(item.kind==='image' && item.variants?.length>1){
   const known=imageVariantLists.get(item.id);
   const choices=known?.filter(size=>passesImageFilter({kind:'image',...size}));
   if(choices?.length){
    const select=document.createElement('select');select.className='quality';select.setAttribute('aria-label','Resolução da imagem');
    for(const size of choices){const option=document.createElement('option');option.value=size.url;option.textContent=`${size.width} × ${size.height}`;select.append(option);}
    const saved=imageVariants.get(item.id);select.value=choices.some(size=>size.url===(saved?.url||item.url))?(saved?.url||item.url):choices[0].url;
    imageVariants.set(item.id,choices.find(size=>size.url===select.value));check.disabled=!item.available;
    select.onchange=()=>{imageVariants.set(item.id,choices.find(size=>size.url===select.value));renderGrid();};tile.append(select);
   }else if(known){
    const notice=document.createElement('span');notice.className='meta';notice.textContent='Nenhuma resolução atende ao filtro atual.';tile.append(notice);
   }else{
    const button=document.createElement('button');button.className='text-button quality';button.textContent=imageVariantPending.has(item.id)?'Verificando…':imageVariantErrors.get(item.id)||'Ver resoluções';button.disabled=imageVariantPending.has(item.id);
    button.onclick=async()=>{
     const verifiedPage=currentPageKey;imageVariantPending.add(item.id);imageVariantErrors.delete(item.id);renderGrid();
     const sizes=await Promise.all(item.variants.map(url=>new Promise(resolve=>{
      const image=new Image();const timeout=setTimeout(()=>resolve(null),10000);
      image.onload=()=>{clearTimeout(timeout);resolve({url,width:image.naturalWidth,height:image.naturalHeight});};
      image.onerror=()=>{clearTimeout(timeout);resolve(null);};image.src=url;
     })));
     if(verifiedPage!==currentPageKey)return;
     imageVariantPending.delete(item.id);const verified=sizes.filter(Boolean);
     if(verified.length)imageVariantLists.set(item.id,verified);else imageVariantErrors.set(item.id,'Resoluções indisponíveis');
     renderGrid();
    };tile.append(button);
   }
  }
  if(['hls','dash'].includes(item.format)){const options=qualityLists.get(item.id);if(options?.length){let sel=document.createElement('select');sel.className='quality';sel.setAttribute('aria-label','Qualidade do vídeo');for(const q of options){let opt=document.createElement('option');opt.value=q.id;opt.textContent=q.label;sel.append(opt);}sel.value=quality.get(item.id)||options[0].id;sel.onchange=()=>quality.set(item.id,sel.value);tile.append(sel);}else if(qualitySources.has(item.id)){let notice=document.createElement('span');notice.className='meta';notice.textContent=videoOptionsError(qualitySources.get(item.id));tile.append(notice);}else{let b=document.createElement('button');b.className='text-button quality';b.textContent='Qualidade ▾';b.onclick=()=>loadQuality(item,b);tile.append(b);}}
  if(webGeneral&&item.available&&item.kind!=='image'&&['player','observed-candidate'].includes(item.association)&&!needsVerification(item)){
   const quick=document.createElement('button');
   quick.className='text-button quality';
   const transfer=mediaState(item);
   const labels={starting:'Iniciando…',queued:'Na fila',downloading:'Baixando',processing:'Processando',paused:'Pausado',saved:'Salvo',failed:'Falhou',cancelled:'Cancelado'};
   const active=transfer&&['starting','queued','downloading','processing','paused'].includes(transfer.state);
   quick.textContent=active?labels[transfer.state]:transfer?.state==='saved'?'Baixar novamente':
    transfer&&['failed','cancelled'].includes(transfer.state)?'Tentar novamente':item.kind==='audio'?'Baixar áudio':'Baixar vídeo';
   quick.disabled=!!active;
   quick.onclick=()=>quickDownload(item,!!transfer);
   if(transfer){
    const feedback=document.createElement('span');feedback.className='meta transfer-state';
    feedback.setAttribute('role','status');
    const bytes=transfer.bytes||0,total=transfer.totalBytes||0;
    const amount=bytes>0?' · '+(bytes/1048576).toFixed(1)+' MB'+(total>0?' / '+(total/1048576).toFixed(1)+' MB · '+Math.floor(bytes*100/total)+'%':''):'';
    feedback.textContent=(labels[transfer.state]||transfer.state)+(transfer.phase&&transfer.phase!==labels[transfer.state]?' · '+transfer.phase:'')+amount+(transfer.error?' · '+transfer.error:'');
    tile.append(feedback);
    if(active){const progress=document.createElement('progress');progress.max=100;if(total>0)progress.value=bytes*100/total;else if(transfer.total>0)progress.value=transfer.completed*100/transfer.total;tile.append(progress);}
    if(transfer.state==='saved'&&(transfer.filename||Number.isInteger(transfer.downloadId))){
     const show=document.createElement('button');show.className='text-button quality';show.textContent='Mostrar na pasta';
     show.onclick=()=>action(()=>showFile(transfer.downloadId,transfer.filename));tile.append(show);
    }
   }
   if(transfer?.publicationId){
    const retry=document.createElement('button');
    retry.className='text-button quality';retry.textContent='Tentar gravar novamente';
    retry.onclick=()=>action(()=>askWorker('destination-retry',{id:transfer.publicationId}));tile.append(retry);
   }
   tile.append(quick);
   if(!active){
    const saveAs=document.createElement('button');
    saveAs.className='text-button quality';saveAs.textContent='Salvar em…';
    saveAs.onclick=()=>action(async()=>{
     await refreshDestination();
     const destination=await chooseSaveDestination();
     if(destination)await quickDownload(item,!!transfer,destination);
    });
    tile.append(saveAs);
   }
  }
  $('grid').append(tile);
 }
 for(const item of uncertain){const tile=document.createElement('div');tile.dataset.mediaId=item.id;tile.className='tile disabled';const icon=document.createElement('span');icon.className='placeholder';icon.textContent='?';tile.append(icon);const meta=document.createElement('span');meta.className='meta';meta.textContent=`${item.kind==='audio'?'Áudio':'Vídeo'}${item.format==='hls'?' · HLS':item.format==='dash'?' · DASH':''}${item.sourceHost?` · ${item.sourceHost}`:''}${Number.isInteger(item.frameId)?` · quadro ${item.frameId}`:''}${item.reason?` · ${item.reason}`:' · Fonte não associada a um player.'}`;tile.append(meta);$('unconfirmed-grid').append(tile);}
 syncOverlay();
}
function setProgress(el,percent,indeterminate){if(indeterminate)el.removeAttribute('value');else el.value=Math.max(0,Math.min(100,percent||0));}
function renderState(){
 const phases={idle:'Pronto',running:'Coletando',paused:'Pausada',cancelled:'Interrompida',finished:'Parcial possível',limited:'Limite atingido'};$('collect-state').textContent=phases[state.phase]||'Pronto';
 const collecting=['running','paused'].includes(state.phase),profile=state.mode==='profile'||state.mode==='feed';
 $('collect-count').textContent=profile?`${state.posts||0} post(s)`:`${items.length} mídia(s)`;setProgress($('collect-progress'),0,collecting);
 $('collect-detail').textContent=profile?`${state.posts||0} examinadas · ${state.mode==='feed'?(state.mediaCount||0):(items.length+(state.savedVideos||0))} mídias · ${(state.pending||[]).length} pendentes. ${state.current?'Post '+state.current+'. ':''}${state.stopReason||''} ${state.autoStatus||''}`:(state.stopReason||'Aguardando uma coleta.');
 $('profile-pending').textContent=(state.pending||[]).map(p=>`${p.id}: ${p.reason}`).join('\n')||'Nenhuma pendência.';$('errors').textContent=job?.errors?.join('\n')||'';
 $('feed-download').disabled=collecting;$('profile-scan').disabled=collecting;$('profile-download').disabled=collecting||!!(job&&['running','paused'].includes(job.status));$('collect-pause').disabled=!collecting;$('collect-pause').textContent=state.phase==='paused'?'Retomar coleta':'Pausar coleta';$('stop').disabled=!collecting;
 const socialReady=items.some(item=>item.mseCapture===true||item.available&&item.url&&!needsVerification(item)&&!needsImageVariant(item));
 $('social-discover').disabled=!socialCollector||collecting;
 $('social-download-all').disabled=!socialCollector||collecting||!socialReady||!!(job&&['running','paused'].includes(job.status));
 $('download-file-actions').hidden=!job?.lastSavedPath&&!Number.isInteger(job?.lastDownloadId);
 $('open-download').hidden=!Number.isInteger(job?.lastDownloadId);
 $('retry-publication').hidden=!job?.lastPublicationId;
 const awaitingFallback=!!job?.current?.awaitingBrowserFallback;
 const unknownStream=job?.current?.streamPending===true&&job?.current?.streamStatus==='unknown';
 $('browser-fallback-panel').hidden=!awaitingFallback;
 $('stream-uncertain-panel').hidden=!unknownStream;
 $('fallback-detail').textContent=awaitingFallback
  ?`${job.current.item?.label||'Esta mídia'} não foi confirmada no destino selecionado.${job.current.fallbackError?` Motivo: ${job.current.fallbackError}`:''} Você pode tentar a transferência temporária com publicação na pasta selecionada, escolher um destino no navegador só para este item, ou ignorá-lo. A preferência salva permanece intacta.`
  :'';
 $('fallback-browser').disabled=awaitingFallback&&job?.current?.fallbackCanStage===false;
 $('fallback-saveas').disabled=awaitingFallback&&job?.current?.fallbackCanBrowser===false;
 const active=job&&['running','paused'].includes(job.status);$('download').disabled=!!active;$('download-as').disabled=!!active;$('download-pause').disabled=!active||awaitingFallback||unknownStream;$('cancel-download').disabled=!active;$('download-pause').textContent=unknownStream?'Verifique o destino':awaitingFallback?'Aguardando escolha':job?.status==='paused'?'Retomar fila':'Pausar fila';
 const processed=(job?.done||0)+(job?.failed||0),total=job?.total||0;setProgress($('download-progress'),total?100*processed/total:0,false);$('download-count').textContent=total?`${processed} / ${total}`:'—';
 const labels={running:'Baixando',paused:unknownStream?'Resultado não confirmado':awaitingFallback?'Aguardando sua decisão':'Fila pausada',cancelled:'Fila cancelada',finished:'Fila finalizada'};$('download-state').textContent=job?`${labels[job.status]||job.status} · ${job.done} concluído(s), ${job.failed} falha(s).`:'Nenhuma fila ativa.';
 let current=job?.current;const inspection=current?.inspection||job?.lastInspection;
 $('file-state').textContent=current?(current.total>0?`${current.phase}: ${current.completed||0} / ${current.total}`:(current.totalBytes>0?`${current.phase}: ${Math.round((current.bytes||0)*100/current.totalBytes)}%`:`${current.phase||'Processando'}…`)) : inspection?`Último arquivo: ${inspection.video?'vídeo · ':''}${inspection.audio?'áudio presente':inspection.audioExpected==='unknown'?'áudio não identificado na origem':'sem áudio'}${Number.isFinite(inspection.duration)?` · ${Math.round(inspection.duration)} s`:''}`:'';
}
function resetPage(){
 selected.clear();quality.clear();qualityLists.clear();qualitySources.clear();verifiedVideos.clear();imageVariants.clear();
 imageVariantLists.clear();imageVariantPending.clear();imageVariantErrors.clear();
 items=[];state={};playerItems=[];lastPlayerScan=0;fingerprint='';currentPageKey='';
 $('capture-status').hidden=true;$('action-status').hidden=true;$('social-collector-status').textContent='';
}
async function attachedSnapshot(){
 try{return await askTab('snapshot');}catch{}
 if(!tabId||Date.now()-lastConnectAttempt<3000)return null;
 lastConnectAttempt=Date.now();
 await askWorker('collector-connect',{tabId});
 return askTab('snapshot');
}
async function refreshTransfers(){
 if(statusBusy)return;
 statusBusy=true;
 try{
  const worker=await askWorker('status');
  history=worker.history||{};job=worker.job;transfers=worker.transfers||{};
  const next=JSON.stringify([items,history,transfers]);
  if(next!==fingerprint){fingerprint=next;renderGrid();}
  renderState();
 }catch(error){report(error);}finally{statusBusy=false;}
}
async function refresh(){
 if(busy)return;
 busy=true;
 try{
  if(!fixedTabId){
   const saved=(await chrome.storage.session.get('panel-tab'))['panel-tab'];
   const next=saved||tabId||(await chrome.tabs.query({active:true,lastFocusedWindow:true}))[0]?.id;
   if(next!==tabId){tabId=next;resetPage();lastConnectAttempt=0;}
  }
  await consumeContextVideoNotice().catch(()=>{});
  let snapshot, scannedItems=[], connectionError='';
  try{snapshot=await attachedSnapshot();}catch(error){connectionError=error.message||'';}
  const connection=$('connection-status');
  connection.hidden=!!snapshot;
  connection.textContent=snapshot?'':/permission|cannot access|host/i.test(connectionError)?
   'A extensão precisa de acesso a este site. Libere o acesso e clique em Atualizar aba ativa.':
   'Conectando à página. Se o painel continuar vazio, clique em Atualizar aba ativa.';
  const adapterId=snapshot?MediaAdapters.select(new URL(snapshot.url).hostname).id:'';
  webGeneral=adapterId==='generic';
  socialCollector=['facebook','linkedin'].includes(adapterId);
  $('instagram-tools').hidden=adapterId!=='instagram';
  $('social-tools').hidden=!socialCollector;
  $('web-filter-info').hidden=!webGeneral;
  if(snapshot){
   if(webGeneral||socialCollector)disableLegacyHover(new URL(snapshot.url).hostname);
   const pageKey=tabId+':'+snapshot.documentToken+':'+snapshot.url;
   if(currentPageKey&&currentPageKey!==pageKey)resetPage();
   currentPageKey=pageKey;
   state=snapshot.state||{};
   $('site').textContent=snapshot.adapter+' · '+snapshot.url;
   scannedItems=snapshot.items||[];
   if(Date.now()-lastPlayerScan>10000){
    if(webGeneral)await askWorker('collector-connect',{tabId,framesOnly:true}).catch(()=>{});
    const scan=await askWorker('player-scan',{tabId}).catch(()=>({items:[]}));
    playerItems=scan.items||[];
    lastPlayerScan=Date.now();
   }
   if(webGeneral){const result=await askWorker('web-images',{tabId,step:'read'}).catch(()=>({frames:[]}));scannedItems=pageImages(result.frames);}
  }else{
   if(currentPageKey)resetPage();
   $('instagram-tools').hidden=true;
   $('social-tools').hidden=true;
   $('web-filter-info').hidden=true;
   $('site').textContent='Aguardando a página';
  }
  const [,detect]=await Promise.all([refreshTransfers(),snapshot?askWorker('detected',{tabId}):{items:[]}]);
  items=scannedItems;
  mergeMedia(snapshot,detect.items||[]);
  const next=JSON.stringify([items,history,transfers]);
  if(next!==fingerprint){fingerprint=next;renderGrid();}
  else syncOverlay();
  renderState();
 }catch(e){report(e);}finally{busy=false;}
}
function mergeMedia(snapshot,observed){
 const site=snapshot?new URL(snapshot.url).hostname:null;
 const socialFamily=value=>String(value||'').toLowerCase().match(/(?:^|\.)(instagram|x|twitter|reddit|facebook|linkedin)\.com$/)?.[1]||'';
 const parentFamily=socialFamily(site);
 const network=new Map();
 const key=item=>JSON.stringify([item.documentId,item.frameId,item.url]);
 for(const item of observed)if(item.documentId)network.set(key(item),item);
 const urls=new Set(items.map(item=>item.url).filter(Boolean));
 const boundSources=new Set(),boundPlayers=new Set(),boundItems=[],boundPlayerItems=[];
 for(const record of observed){
  if(!record.documentId||!Number.isInteger(record.frameId))continue;
  const proof=ObservedMedia.bindUniqueTemporaryPlayer?.(record,observed,playerItems);
  if(!proof)continue;
  const player=playerItems.find(item=>item.player===proof.playerId&&item.documentId===proof.documentId&&
   item.frameId===proof.frameId&&item.rawSource&&item.rawSource.startsWith('blob:')&&item.active===true);
  if(!player)continue;
  const identity=key(record);if(boundSources.has(identity))continue;
  boundSources.add(identity);boundPlayers.add(proof.playerId);
  const frameFamily=socialFamily(player.frameUrl||record.page);
  const verifiedParent=parentFamily&&player.parentSite===parentFamily&&player.parentFrameId===0&&
   typeof player.parentDocumentId==='string'&&player.parentPostUrl&&player.parentPostIdentity&&player.parentSlideIdentity;
  if(parentFamily&&player.frameId!==0&&!verifiedParent||parentFamily&&frameFamily!==parentFamily&&!verifiedParent){
   items.push({...player,id:`observed:${record.frameId}:${proof.sourceId}`,url:record.url,format:proof.format,
    sourceOrigin:proof.sourceOrigin,available:false,association:'observed-candidate',site,postUrl:'',post:'',
    reason:'Player detectado em um iframe externo; vínculo com a publicação não confirmado.'});
   urls.add(record.url);
   continue;
  }
  const linked={...player,id:`source:${proof.sourceId}`,url:record.url,format:proof.format,
   mime:record.mime,available:true,association:'player-source',sourceProof:proof,
   expectedBytes:proof.expectedBytes,expectedAudio:player.expectedAudio,width:player.width,height:player.height,
   duration:player.duration,site:site||player.site,postUrl:proof.postUrl,post:player.post||'',
   reason:'Fonte de rede vinculada ao player atual.'};
  boundItems.push(linked);
  boundPlayerItems.push({...player,url:record.url,available:true,association:'player'});
 }
 for(const item of boundItems){items.push(item);urls.add(item.url);}
 const playerKeys=new Set();
 for(const item of playerItems.filter(item=>item.kind)){
  if(item.active===true&&boundPlayers.has(item.player)&&item.rawSource?.startsWith('blob:'))continue;
  const identity=key(item);
  if(webGeneral&&playerKeys.has(identity)||!webGeneral&&item.url&&urls.has(item.url))continue;
  playerKeys.add(identity);
  const matched=item.documentId&&item.url&&network.get(key(item));
  const confirmed={...item,site:site||item.site};
  if(matched&&confirmed.available){
   confirmed.format=matched.format;
   if([401,403].includes(matched.status))confirmed.reason='O site recusou esta fonte. Abra ou reproduza o vídeo na sua sessão e tente novamente.';
   if([404,410].includes(matched.status))confirmed.reason='A fonte está indisponível ou expirou. Reabra o player para renovar a fonte.';
  }
  items.push(confirmed);
  if(item.url)urls.add(item.url);
 }
 if(webGeneral){
  for(const item of ObservedMedia.candidates(observed,[...playerItems,...boundPlayerItems],site)){
   if(boundSources.has(key(item)))continue;
   items.push(item);urls.add(item.url);
  }
 }
 const remaining=webGeneral?playerItems.filter(item=>!item.kind):[...observed.filter(item=>!boundSources.has(key(item))),...playerItems.filter(item=>!item.kind)];
 for(const item of remaining){
  if(!item.url||urls.has(item.url))continue;
  if(item.association==='player'&&item.active===true&&boundPlayers.has(item.player)&&item.rawSource?.startsWith('blob:'))continue;
  if(webGeneral&&item.documentId&&playerKeys.has(key(item)))continue;
  items.push({id:MediaCore.key(item.url),kind:item.mediaKind||'video',url:item.url,format:item.format,width:0,height:0,
   site:site||'pagina',page:'',available:!webGeneral,association:'observed-candidate',
   documentId:item.documentId,frameId:item.frameId,reason:'Fonte observada na aba; associação ao player não confirmada.'});
  urls.add(item.url);
 }
 for(const item of items){
  const verification=verifiedVideos.get(item.id);
  if(verification?.url===item.url){item.width=verification.width;item.height=verification.height;}
 }
}
function pageImages(frames){
 const result=new Map();
 for(const frame of frames)for(const item of frame.items){
  const previous=result.get(item.id);
  if(!previous){result.set(item.id,item);continue;}
  const preferred=previous.available?previous:item;
  result.set(item.id,{...preferred,interface:previous.interface&&item.interface,
   youtubePreview:!!(previous.youtubePreview||item.youtubePreview),
   variants:[...new Set([...(previous.variants||[]),...(item.variants||[])])]});
 }
 return [...result.values()];
}
let imageWalk=null;
async function downloadPageImages(){
 if(imageWalk||!webGeneral)return;
 const walk={id:crypto.randomUUID(),tab:tabId,page:currentPageKey,cancelled:false};
 imageWalk=walk;
 const filters=imageFilters(),skip=$('skip').checked,found=new Map();
 const status=$('web-images-status'),button=$('web-images-download'),cancel=$('web-images-cancel');
 const read=step=>askWorker('web-images',{tabId:walk.tab,walkId:walk.id,step});
 button.disabled=true;status.hidden=false;cancel.hidden=false;
 const deadline=Date.now()+30000;
 let stable=0, count=0, step='start', pending=0;
 try{
  await askWorker('collector-connect',{tabId:walk.tab,framesOnly:true});
  while(!walk.cancelled&&Date.now()<deadline&&stable<3){
   const {frames}=await read(step);
   const main=frames.find(frame=>frame.frameId===0);
   if(!main||walk.page!==walk.tab+':'+main.documentToken+':'+main.url||walk.tab!==tabId)throw Error('A página mudou. Atualize a aba ativa para iniciar outra coleta.');
   const images=pageImages(frames);
   pending=0;
   for(const item of images){
    if(item.youtubePreview)continue;
    if(item.interface&&!filters.includeInterface)continue;
    if(!item.available)pending++;
    if(item.available&&imageAllowed(item,filters))found.set(item.id,item);
   }
   stable=frames.every(frame=>frame.atEnd)&&found.size===count?stable+1:0;
   count=found.size;
   status.textContent='Buscando imagens na página · '+count+' encontradas';
   step='advance';
   if(stable<3)await new Promise(resolve=>setTimeout(resolve,400));
  }
  if(walk.cancelled){status.textContent='Busca cancelada.';return;}
  const partial=stable<3||pending;
  if(!count){status.textContent='Nenhuma imagem disponível para os filtros atuais.';return;}
  const ready=[...found.values()].filter(item=>!skip||!wasDownloaded(item.id));
  const queued=ready.length?await askWorker('enqueue',{items:ready,skip}):null;
  status.textContent=ready.length?(queued?.count??ready.length)+' imagem(ns) na fila.'+(queued?.rejected?.length?` ${rejectedSummary(queued.rejected)}`:'')+(partial?' A coleta pode estar incompleta.':''):'As imagens encontradas já foram baixadas.';
 }catch(error){status.textContent=error.message;}
 finally{
  await read('restore').catch(()=>{});
  button.disabled=false;cancel.hidden=true;imageWalk=null;
  await refresh();
 }
}
async function action(fn){$('action-status').hidden=true;try{const result=await fn();await refresh();if(result?.rejected?.length)report(rejectedSummary(result.rejected));}catch(e){report(e);}}
async function profileStart(autoDownload){selected.clear();fingerprint='';await askTab('profile-start',{limit:$('profile-limit').value,kind:$('profile-kind').value,autoDownload,skip:$('skip').checked,outputFormat:$('video-format').value});}
async function discoverSocial(){
 if(!socialCollector)throw Error('Abra uma página do Facebook ou LinkedIn.');
 if(['running','paused'].includes(state.phase))throw Error('Já existe uma descoberta em andamento.');
 $('social-collector-status').textContent='Procurando outras publicações acessíveis…';
 await askTab('social-discover',{limit:200});
}
async function downloadSocialAll(){
 if(!socialCollector)throw Error('Abra uma página do Facebook ou LinkedIn.');
 await globalThis.mediaCollectorVideoMinimumReady?.();
 const candidates=items.filter(item=>item.available&&item.url&&!needsVerification(item)&&!needsImageVariant(item)&&
  (item.kind!=='video'||inspectableStream(item)||hasVerifiedVideoDimensions(item)&&videoQualityAllowed(item)));
 const unique=[...new Map(candidates.map(item=>[item.url,item])).values()];
 const skippedVideos=items.filter(item=>!item.mseCapture&&item.kind==='video'&&(item.available||item.url)&&!inspectableStream(item)&&
  (!hasVerifiedVideoDimensions(item)||!videoQualityAllowed(item))).length;
 const captures=items.filter(item=>item.mseCapture===true),pending=items.filter(item=>!item.available&&!item.mseCapture).length;
 if(!unique.length&&!captures.length){
  if(skippedVideos){$('social-collector-status').textContent=`Nenhuma mídia elegível para baixar. ${skippedVideos} vídeo(s) pulado(s): dimensões não confirmadas ou abaixo do limite atual.`;return;}
  throw Error('Não há mídias disponíveis na lista atual. Use “Descobrir mais” para procurar outras.');
 }
 let captureResult={saved:0,skipped:0,failed:[]},captureError='',enqueueError='',queued=0;
 if(captures.length){
  try{captureResult=await askTab('social-capture',{ids:captures.map(item=>item.id),skip:$('skip').checked,outputFormat:$('video-format').value});}
  catch(error){captureError=error.message||'Não foi possível processar os vídeos temporários.';}
 }
 let rejected=[];
 if(unique.length&&!captureResult.cancelled){
  try{const result=await downloadMedia(unique,true);queued=result?.count??unique.length;rejected=result?.rejected||[];}
  catch(error){enqueueError=error.message||'Não foi possível enfileirar as mídias diretas.';}
 }
 const issues=[captureError,enqueueError,...(captureResult.failed||[]).map(item=>item.error)].filter(Boolean);
 $('social-collector-status').textContent=`${captureResult.saved||0} vídeo(s) temporário(s) salvo(s), ${captureResult.skipped||0} já baixado(s), ${queued} mídia(s) direta(s) enfileirada(s).${skippedVideos?` ${skippedVideos} vídeo(s) pulado(s): dimensões não confirmadas ou abaixo do limite atual.`:''}${captureResult.cancelled?' A fila foi cancelada antes dos demais itens.':''}${issues.length?` Resultado parcial: ${issues[0]}`:''}${pending?` ${pending} outro(s) item(ns) seguem indisponíveis.`:''}`;
 if(rejected.length)$('social-collector-status').textContent+=` ${rejectedSummary(rejected)}`;
}
 $('social-discover').onclick=()=>action(discoverSocial);
$('social-download-all').onclick=()=>action(downloadSocialAll);
$('feed-download').onclick=()=>action(()=>askTab('feed-start',{skip:false,outputFormat:$('video-format').value}));$('profile-scan').onclick=()=>action(()=>profileStart(false));$('profile-download').onclick=()=>action(()=>profileStart(true));$('collect-pause').onclick=()=>action(()=>askTab('pause'));$('stop').onclick=()=>action(()=>askTab('stop'));
$('refresh').onclick=()=>action(async()=>{
 const browserWindow=await chrome.windows.getLastFocused({windowTypes:['normal']});
 const [active]=await chrome.tabs.query({active:true,windowId:browserWindow.id});
 if(!active?.id||!/^https?:/i.test(active.url||''))throw Error('Abra uma página HTTP ou HTTPS na aba ativa e tente novamente.');
 fixedTabId=null;tabId=active.id;await chrome.storage.session.set({'panel-tab':tabId});
 resetPage();lastConnectAttempt=0;syncOverlay();
});
$('video-format').addEventListener('change',renderGrid);
for(const id of ['kind','min-width','min-height'])$(id).addEventListener('input',()=>{renderGrid();syncOverlay();});
$('web-images-download').onclick=downloadPageImages;
$('web-images-cancel').onclick=()=>{if(imageWalk)imageWalk.cancelled=true;};
$('web-image-interface').addEventListener('input',renderGrid);
$('web-image-filter').addEventListener('input',()=>{updateImageSize();renderGrid();});
$('web-image-size').addEventListener('input',()=>{updateImageSize();renderGrid();});updateImageSize();
$('web-video-size').addEventListener('input',()=>{videoMinimum=normalizeVideoMinimum($('web-video-size').value);updateVideoMinimum();refreshVideoQualityLists();renderGrid();});
$('web-video-size').addEventListener('change',persistVideoMinimum);updateVideoMinimum();
 $('select-all').onclick=()=>{let vis=filtered().filter(i=>i.available&&!needsVerification(i)&&!needsImageVariant(i)),clear=vis.length&&vis.every(i=>selected.has(i.id));for(const i of vis)clear?selected.delete(i.id):selected.add(i.id);renderGrid();};
$('enable-capture').onclick=()=>action(async()=>{await askWorker('web-capture-enable',{tabId});$('capture-status').hidden=false;$('capture-status').textContent='Captura ativa. Reabra o player nesta página e inicie a reprodução.';lastPlayerScan=0;});
async function downloadMedia(chosen,quick=false,again=false,destination){
 await videoMinimumReady;
 chosen=[...chosen];
 const rejected=new Map(),reject=(item,error)=>rejected.set(item,{id:item.id,kind:item.kind,reason:error?.message||String(error)});
 const verifyEach=async(list,verify)=>Promise.all(list.map(async item=>{try{await verify(item);}catch(error){reject(item,error);}}));
 const withoutRejected=()=>{chosen=chosen.filter(item=>!rejected.has(item));};
 const captures=chosen.filter(item=>item.capture);
 await verifyEach(chosen.filter(item=>item.association==='player-source'&&!item.capture),async item=>{
  const confirmation=await askWorker('player-source-confirm',{tabId,frameId:item.frameId,documentId:item.documentId,
   player:item.player,rawSource:item.rawSource,url:item.url,sourceProof:item.sourceProof});
  if(confirmation.format!==item.format||confirmation.origin!==item.sourceProof?.sourceOrigin)
   throw Error('A fonte mudou de tipo ou origem. Atualize a lista.');
  item.expectedBytes=confirmation.expectedBytes;
  mergeExpectedAudio(item,confirmation.expectedAudio);
  if(confirmation.width>0&&confirmation.height>0){item.width=confirmation.width;item.height=confirmation.height;}
  if(requiresAudioEvidence(item)&&!audioKnown(item))
   throw Error('A captura MSE exige confirmação da presença ou ausência de áudio.');
 });
 withoutRejected();
 if(webGeneral){
  await verifyEach(chosen.filter(item=>item.association==='observed-candidate'&&!item.capture),async item=>{
   const confirmation=await askWorker('observed-source-confirm',{tabId,frameId:item.frameId,documentId:item.documentId,url:item.url});
   if(confirmation.kind!==item.kind||confirmation.format!==item.format||confirmation.origin!==item.sourceOrigin)
    throw Error('A fonte observada mudou de tipo ou origem. Atualize a lista.');
   item.mime=confirmation.mime;item.expectedBytes=confirmation.expectedBytes;
   item.mp4Direct=confirmation.kind==='video'&&confirmation.format==='direct'&&confirmation.mime==='video/mp4';
  });
  await verifyEach(chosen.filter(item=>item.association==='player'&&!item.capture),async item=>{
   const confirmation=await askWorker('player-confirm',{tabId,documentId:item.documentId,player:item.player,url:item.url});
   item.mp4Direct=confirmation.mp4===true&&item.format==='direct';
   item.expectedBytes=confirmation.expectedBytes;
  });
  withoutRejected();
  for(const item of chosen.filter(i=>i.kind==='video'&&!i.capture&&!['hls','dash'].includes(i.format))){
   try{
    const cached=verifiedVideos.get(item.id);
    const size=cached?.url===item.url?cached:await readVideoDimensions(item);
    const minimum=activeVideoMinimum();
    if(!MediaCore.webEligible({kind:'video',...size},0,minimum))throw Error(`O vídeo não está acima de ${minimum} × ${minimum} px.`);
    item.width=size.width;item.height=size.height;
    mergeExpectedAudio(item,size.expectedAudio);
   }catch(error){reject(item,error);}
  }
  withoutRejected();
 }
 for(const item of chosen.filter(i=>i.kind==='video'&&['hls','dash'].includes(i.format))){
  try{
   const source=await StreamTools.inspect(item.url,item.format);qualitySources.set(item.id,source);
   mergeExpectedAudio(item,source.expectedAudio);
   refreshVideoQualityLists();
   const eligible=qualityLists.get(item.id)||[];
   if(!eligible.length)throw Error(videoOptionsError(source));
   selectVideoQuality(item,eligible);
  }catch(error){reject(item,error);}
 }
 withoutRejected();
 if(!webGeneral)for(const item of chosen.filter(i=>i.kind==='video'&&!i.capture&&!['hls','dash'].includes(i.format))){
  try{
   const size={width:Number(item.width),height:Number(item.height)},minimum=activeVideoMinimum();
   if(!hasVerifiedVideoDimensions(size))throw Error(videoDimensionsUnavailableError());
   if(!MediaCore.webEligible({kind:'video',...size},0,minimum))throw Error(`O vídeo não está acima de ${minimum} × ${minimum} px.`);
  }catch(error){reject(item,error);}
 }
 for(const item of chosen.filter(item=>requiresAudioEvidence(item)&&!audioKnown(item)))
  reject(item,Error('A captura MSE exige confirmação da presença ou ausência de áudio.'));
 withoutRejected();
 if(!chosen.length&&!captures.length)throw Error(rejectedSummary([...rejected.values()])||'Não há mídias disponíveis com as opções selecionadas.');
 let captureStarted=0,queueResult=null,captureCancelled=false;
 if(captures.length){
  for(const capture of captures){
   try{
   await askWorker('web-capture-run',{tabId,frameId:capture.frameId,documentId:capture.documentId,player:capture.player,source:capture.source,
    context:{page:capture.contextPage||capture.frameUrl||'',postUrl:capture.postUrl||'',postIdentity:capture.postIdentity||'',slideIdentity:capture.slideIdentity||''},
    outputFormat:$('video-format').value,destination});
    captureStarted++;
   }catch(error){
    reject(capture,error);
    if(/cancel(?:led|ado)|interrompid[ao] pelo usu.rio/i.test(error?.message||'')){captureCancelled=true;break;}
   }
  }
 }
 const directItems=chosen.filter(item=>!item.capture&&!rejected.has(item));
 if(captureCancelled)for(const item of directItems)reject(item,Error('Lote cancelado pelo usuário antes de enfileirar as outras mídias.'));
 if(directItems.length&&!captureCancelled){
  try{
   const queueAction=captures.length||quick?'enqueue':'download';
   queueResult=await askWorker(queueAction,{tabId,items:directItems,skip:again?false:$('skip').checked,
    outputFormat:$('video-format').value,useNative:!quick&&$('use-native').checked,destination});
  }catch(error){for(const item of directItems)reject(item,error);}
 }
 const rejectedItems=[...rejected.values(),...(queueResult?.rejected||[])],count=captureStarted+(queueResult?.count||0);
 if(!count&&rejectedItems.length)throw Error(rejectedSummary(rejectedItems));
 if(!count)throw Error('Não há mídias disponíveis com as opções selecionadas.');
 return {...queueResult,ok:true,count,rejected:rejectedItems};
}
$('download').onclick=()=>action(()=>downloadMedia(selectedItems()));
$('download-as').onclick=()=>action(async()=>{
 const chosen=selectedItems();
 if(!chosen.length)throw Error('Selecione as mídias antes de escolher a pasta.');
 await refreshDestination();
 const destination=await chooseSaveDestination();
 if(destination)return downloadMedia(chosen,false,false,destination);
});
$('retry-publication').onclick=()=>action(()=>askWorker('destination-retry',{id:job?.lastPublicationId}));
$('fallback-browser').onclick=()=>action(()=>askWorker('browser-fallback-confirm'));
$('fallback-saveas').onclick=()=>action(()=>askWorker('browser-save-as-confirm'));
$('ignore-fallback').onclick=()=>action(()=>askWorker('ignore-fallback-item'));
$('download-pause').onclick=()=>action(()=>askWorker('pause'));$('cancel-download').onclick=()=>action(()=>askWorker('cancel'));$('clear-history').onclick=()=>action(async()=>{await askWorker('history-clear');fingerprint='';});
let canOpenFile=false;
chrome.permissions.contains({permissions:['downloads.open']}).then(value=>{canOpenFile=value;}).catch(()=>{});
$('show-download').onclick=()=>action(()=>showFile(job.lastDownloadId,job.lastSavedPath));
$('open-download').onclick=()=>{
 if(canOpenFile){
  action(()=>chrome.downloads.open(job.lastDownloadId));
  return;
 }
 chrome.permissions.request({permissions:['downloads.open']}).then(granted=>{
  canOpenFile=granted;
  report(granted?'Acesso liberado. Clique em Abrir arquivo.':'O acesso para abrir arquivos não foi concedido.');
 }).catch(report);
};
chrome.storage.local.get('downloadNotifications').then(settings=>{
 $('download-notifications').checked=settings.downloadNotifications===true;
});
$('download-notifications').onchange=event=>{
 const control=event.target;
 if(!control.checked){chrome.storage.local.set({downloadNotifications:false}).catch(report);return;}
 chrome.permissions.request({permissions:['notifications']}).then(granted=>{
  control.checked=granted;
  return chrome.storage.local.set({downloadNotifications:granted});
 }).catch(error=>{control.checked=false;report(error);});
};
for(const id of ['web-image-interface','web-image-filter','web-image-size','min-width','min-height'])
 $(id).addEventListener('change',persistImageFilters);
chrome.storage.local.get(['webHoverOptions']).then(settings=>{
 const filters=settings.webHoverOptions;
 if(filters){
  $('web-image-filter').checked=!!filters.minimum;
  $('web-image-size').value=imageSizeIndex(filters.minimum);
  $('min-width').value=filters.minWidth||'';
  $('min-height').value=filters.minHeight||'';
  $('web-image-interface').checked=filters.includeInterface===true;
 }
 updateImageSize();
 renderGrid();
}).catch(report);
videoMinimumReady=chrome.storage.local.get(videoMinimumStorageKey).then(async settings=>{
 const saved=settings[videoMinimumStorageKey],normalized=normalizeVideoMinimum(saved);videoMinimum=normalized;
 if(saved!==undefined&&saved!==normalized)await chrome.storage.local.set({[videoMinimumStorageKey]:normalized});
 updateVideoMinimum();renderGrid();return normalized;
}).catch(error=>{report(error);return videoMinimum;});
refreshDestination().catch(report);refreshTransfers();refresh();setInterval(()=>{refreshTransfers();refresh();},1500);
