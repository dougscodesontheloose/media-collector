let fixedTabId=Number(new URL(location.href).searchParams.get('tab'))||null;let tabId=fixedTabId;
const $=id=>document.getElementById(id),selected=new Set(),quality=new Map(),qualityLists=new Map(),imageVariants=new Map(),imageVariantLists=new Map(),imageVariantPending=new Set(),imageVariantErrors=new Map(),verifiedVideos=new Map();
let transfers={},starting=new Map(),statusBusy=false;
let items=[],state={},history={},job=null,fingerprint='',busy=false,playerItems=[],lastPlayerScan=0,webGeneral=false,socialCollector=false,currentPageKey='';
async function askTab(action,extra={}){if(!tabId)throw Error('Nenhuma aba selecionada.');const r=await chrome.tabs.sendMessage(tabId,{target:'collector',action,...extra},{frameId:0});if(r?.error)throw Error(r.error);return r;}
async function askWorker(action,extra={}){const r=await chrome.runtime.sendMessage({target:'worker',action,...extra});if(r?.error)throw Error(r.error);return r;}
function report(e){const status=$('action-status');status.hidden=false;status.textContent=e?.message||String(e);}
function historyKey(id){return MediaNativeStream.transferKey(String(id),'history');}
function wasDownloaded(id){return !!(history[historyKey(id)]||history[id]);}
const imageSizes=[100,200,300,400,500,600,700,800,900,1000,1001];
let overlayPort, lastConnectAttempt=0;
const legacyHoverDisabledHosts=new Set();
let nativeDestination=false;
function persistImageFilters(){
 chrome.storage.local.set({webHoverOptions:imageFilters()}).catch(report);
}
function disableLegacyHover(host){
 if(chrome.extension.inIncognitoContext||!host||legacyHoverDisabledHosts.has(host))return;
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
 const result=await askWorker('destination-get');
 if($('native-report'))$('native-report').textContent='Execute o diagnóstico para verificar o destino atual.';
 nativeDestination=result.available;
 if($('destination-link'))$('destination-link').textContent='⚙ '+(result.destination?.folder||'Destino e formato');
 $('destination-help').hidden=result.available&&$('destination-help').dataset?.upgrade!=='true';
 $('destination-command').textContent=`python3 -B native/install_56.py --browser brave --extension-id ${chrome.runtime.id}`;
 $('destination-diagnostic').textContent=result.nativeError||'';
 $('destination-choose').disabled=false;
 $('destination-choose').textContent=result.destination?.mode==='folder'&&!result.destination.isDownloads?'Alterar pasta padrão':'Escolher pasta para os downloads';
 $('destination-downloads').checked=result.destination?.isDownloads===true;
 $('destination-status').textContent=result.destinationError||(
  result.destination?.mode==='browser'
   ?'Gerenciado pelo navegador. A preferência “perguntar onde salvar” pode abrir um diálogo a cada arquivo.'
   :result.destination?.isDownloads
    ?nativeDestination?`Gravação direta em ${result.destination.folder}`:'Downloads foi selecionada, mas o auxiliar local está indisponível.'
   :result.destination?.folder
    ?nativeDestination?`Memorizada: ${result.destination.folder}`:`Memorizada: ${result.destination.folder}. O auxiliar local está indisponível; os downloads não serão desviados para outra pasta.`
    :'Auxiliar local indisponível. Instale o auxiliar para gravar diretamente em Downloads ou selecionar outra pasta.');
}
async function chooseSaveDestination(remember=false){
 if(!nativeDestination)await refreshDestination();
 if(!nativeDestination)$('destination-help').open=true;
 if(!nativeDestination)throw Error('Auxiliar local indisponível. Instale ou reconecte o auxiliar para escolher uma pasta.');
 $('destination-choose').disabled=true;
 $('destination-status').textContent='Aguardando escolha da pasta no macOS…';
 let result;
 try{result=await askWorker('destination-choose',{remember});}
 finally{$('destination-choose').disabled=false;await refreshDestination();}
 if(result.cancelled)return null;
 return result.destination;
}
async function checkNative(write){
 const status=$('native-report'),help=$('destination-help');
 $('native-check').disabled=$('native-test').disabled=true;
 status.textContent=write?'Testando gravação…':'Consultando o auxiliar…';
 try{
  await refreshDestination();
  const info=await askWorker('destination-diagnose');
  help.dataset.upgrade=String(!info.compatible);
  help.hidden=info.compatible;
  const features=info.ffmpeg?'FFmpeg e FFprobe disponíveis.':'FFmpeg ou FFprobe indisponível. Algumas conversões exigem ambos.';
  if(!info.compatible){help.open=true;status.textContent='Auxiliar conectado. Atualize para a 6.1 usando as instruções abaixo. '+features;return;}
  const notifications=await chrome.permissions.contains({permissions:['notifications']});
  status.textContent='Auxiliar conectado (protocolo 57). '+features+' Notificações '+(notifications?'autorizadas.':'opcionais, sem autorização.');
  if(write){
   const result=await askWorker('destination-test');
   status.textContent+=' Gravação confirmada em '+result.folder+' · '+(result.freeBytes/1073741824).toFixed(2)+' GiB livres.';
  }
 }catch(error){
  if(!nativeDestination){help.hidden=false;help.open=true;}
  status.textContent='Não foi possível concluir. '+error.message;
 }finally{$('native-check').disabled=$('native-test').disabled=false;}
}
$('native-check').onclick=()=>checkNative(false);
$('native-test').onclick=()=>checkNative(true);
$('destination-choose').onclick=()=>action(async()=>{
 const chosen=await chooseSaveDestination(true);
 if(!chosen||chosen.mode!=='folder')return;
 await refreshDestination();
});
$('destination-use-browser').onclick=()=>action(async()=>{
 await askWorker('destination-browser',{enabled:true});
 await refreshDestination();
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
function canInspectVideo(item){
 // Decoded dimensions prove that a player works, not that the file can be transferred.
 return webGeneral&&item.kind==='video'&&item.url&&
  (!item.width||!item.height||(item.association==='player'&&item.format==='direct'));
}
async function directAccessNotice(item){
 if(item.format!=='direct'||item.association!=='player')return '';
 try{
  const response=await fetch(item.url,{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(6000)});
  const mime=response.headers.get('content-type')||'';
  await response.body?.cancel().catch(()=>{});
  if([401,403,404,410].includes(response.status))return 'Player identificado. Transferência direta recusada (HTTP '+response.status+').';
  if(!response.ok||!/^video\//i.test(mime))return 'Player identificado. Transferência direta não confirmada.';
  return 'O servidor respondeu com vídeo. Arquivo completo ainda não verificado.';
 }catch{return 'Player identificado. Transferência direta não confirmada.';}
}
function sourceType(item){
 if(item.format==='gif'||item.mime==='image/gif'||item.animated===true||/\.gif(?:[?#]|$)/i.test(item.url||''))return 'gif';
 return item.kind;
}
function sourceFormat(item){
 return (item.url?.split(/[?#]/)[0].match(/\.([a-z0-9]{2,5})$/i)?.[1]||item.mime?.split('/')[1]||item.format||'').toLowerCase();
}
function primarySources(list,inventory=list){
 const scoped=(i,url)=>JSON.stringify([i.documentId,i.frameId,i.postId||i.postUrl||i.post,i.slideId??i.mediaPosition,url]);
 const groups=new Map(),posters=new Set(inventory.filter(i=>i.kind==='video'&&i.poster&&i.available).map(i=>scoped(i,i.poster)));
 const score=i=>[+!!i.available,+!!(i.hasAudio||i.expectedAudio===true),(i.width||0)*(i.height||0),i.bitrate||0,i.duration||0];
 for(const i of list){
  if(i.kind==='image'&&!(i.variants?.length>1)&&posters.has(scoped(i,i.url)))continue;
  const identity=JSON.stringify([i.documentId,i.frameId,i.postId||i.postUrl||i.post,i.slideId??i.mediaPosition,i.kind,i.mediaId||i.player||i.url||i.id]);
  const prev=groups.get(identity);
  if(!prev){groups.set(identity,i);continue;}
  const a=score(i),b=score(prev);
  if(a.map((v,n)=>v-b[n]).find(Boolean)>0)groups.set(identity,i);
 }
 return [...groups.values()];
}
function filtered(){
 const type=$('kind').value;
 const formats=$('source-format').value.toLowerCase().split(/[,\s]+/).filter(Boolean);
 const eligible=items.filter(i=>{
  if(type!=='all'&&type!==sourceType(i))return false;
  if(formats.length&&!formats.includes(sourceFormat(i)))return false;
  if($('hide-saved').checked&&wasDownloaded(i.id))return false;
  if((i.expectedBytes||i.bytes||i.size||0)<Number($('min-size').value)*1e6||(i.duration||0)<Number($('min-time').value))return false;
  if(i.kind==='video'&&((i.height||0)<Number($('min-video').value)||$('with-audio').checked&&!(i.hasAudio||i.expectedAudio===true)))return false;
  if(webGeneral&&i.kind==='image'){
   if(i.interface&&!$('web-image-interface').checked)return false;
   return !i.available||needsImageVariant(i)||passesImageFilter(effectiveItem(i));
  }
  if(canInspectVideo(i)||(i.kind==='video'&&i.association==='player'&&!i.available&&!i.url)||needsImageVariant(i))return true;
  const effective=effectiveItem(i);
  return (!webGeneral||MediaCore.webEligible(effective,0))&&MediaCore.visible(effective,{kind:'all',minWidth:$('min-width').value,minHeight:$('min-height').value});
 });
 const result=$('alternatives').checked?eligible:primarySources(eligible,items);
 const metric={quality:i=>i.width*i.height||0,size:i=>i.expectedBytes||i.bytes||i.size||0,new:i=>i.timestamp||i.observedAt||0,old:i=>-(i.timestamp||i.observedAt||0),post:i=>-(i.mediaPosition??i.index??i.slideIndex??0)}[$('order').value];
 return metric?result.sort((a,b)=>metric(b)-metric(a)):result;
}
function selectedItems(){return filtered().filter(i=>i.available&&!needsImageVariant(i)&&selected.has(i.id)).map(i=>{const variant=imageVariants.get(i.id);return {...i,...(variant||{}),id:variant?(webGeneral?variant.url:MediaCore.key(variant.url)):i.id,quality:quality.get(i.id)};});}
async function loadQuality(item,button){button.disabled=true;button.textContent='Lendo…';try{const options=await StreamTools.inspect(item.url,item.format);if(!options.length)throw Error('Nenhuma qualidade disponível.');qualityLists.set(item.id,options);if(!quality.has(item.id))quality.set(item.id,MediaCore.preferredQuality(options,$('preferred-quality').value).id);renderGrid();}catch(e){button.textContent=e.message||'Qualidades indisponíveis';button.disabled=false;}}
function transferFor(item){
 const output=item.kind==='audio'&&!['mp3','m4a','audio-original'].includes($('video-format').value)?'audio-original':$('video-format').value;
 return transfers[MediaNativeStream.transferKey(item.url,output)];
}
function mediaState(item){
 if(starting.has(item.id))return {state:'starting',phase:'Iniciando…'};
 return transferFor(item);
}
async function quickDownload(item,again=false,destination){
 if(starting.has(item.id))return;
 starting.set(item.id,true);renderGrid();
 try{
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
     let size;
     if(item.association==='observed-candidate'){
      const confirmation=await askWorker('observed-source-confirm',{tabId,frameId:item.frameId,documentId:item.documentId,url:item.url});
      if(confirmation.kind!==item.kind||confirmation.format!==item.format||confirmation.origin!==item.sourceOrigin)
       throw Error('A fonte mudou de tipo ou origem. Atualize a lista.');
      item.mime=confirmation.mime;item.expectedBytes=confirmation.expectedBytes;
      item.mp4Direct=confirmation.kind==='video'&&confirmation.format==='direct'&&confirmation.mime==='video/mp4';
     }
     if(['hls','dash'].includes(item.format)){
      const options=await StreamTools.inspect(item.url,item.format);
      if(!options.length)throw Error('Nenhuma qualidade disponível.');
      const preferred=MediaCore.preferredQuality(options,$('preferred-quality').value);
      qualityLists.set(item.id,options);quality.set(item.id,preferred.id);size=preferred;
      if(item.association==='observed-candidate')await StreamTools.resolve(item.url,item.format,preferred.id);
     }else{
      size=item.width&&item.height?{width:item.width,height:item.height}:item.association==='player'?await askWorker('player-metadata',{tabId,documentId:item.documentId,player:item.player,url:item.url}).catch(()=>null):null;
      if(!size?.width)size=await new Promise((resolve,reject)=>{
       const video=document.createElement('video');let timer;
       const finish=(result,error)=>{clearTimeout(timer);video.removeAttribute('src');video.load();error?reject(Error(error)):resolve(result);};
       timer=setTimeout(()=>finish(null,'Não foi possível verificar as dimensões.'),12000);
       video.onloadedmetadata=()=>finish({width:video.videoWidth,height:video.videoHeight});
       video.onerror=()=>finish(null,'Não foi possível ler os metadados do vídeo.');video.preload='metadata';video.src=item.url;
      });

     }
     const notice=await directAccessNotice(item);
     if(tabId!==verifiedTab||!items.some(current=>current.id===item.id&&current.url===item.url))throw Error('A página mudou. Atualize a lista.');
     verifiedVideos.set(item.id,{url:item.url,width:size.width,height:size.height,notice});item.width=size.width;item.height=size.height;item.accessNotice=notice;fingerprint='';renderGrid();
}
function renderGrid(){
 for(const btn of $('types').children)btn.setAttribute('aria-pressed',btn.dataset.kind===$('kind').value);
 const list=filtered(),available=list.filter(i=>i.available&&!needsImageVariant(i));$('count').textContent=`${list.length} · ${available.filter(i=>selected.has(i.id)).length}`;$('select-all').textContent=available.length&&available.every(i=>selected.has(i.id))?'Limpar seleção':'Selecionar visíveis';$('empty').hidden=!!list.length;$('grid').replaceChildren();
 for(const item of list){const tile=document.createElement('div');tile.dataset.mediaId=item.id;tile.className=`tile${item.available?'':' disabled'}`;
  const check=document.createElement('input');check.type='checkbox';check.checked=selected.has(item.id);check.disabled=!item.available||needsImageVariant(item);check.setAttribute('aria-label',`Selecionar ${item.kind==='image'?'foto':item.kind==='audio'?'áudio':'vídeo'}`);check.onchange=()=>{check.checked?selected.add(item.id):selected.delete(item.id);renderGrid();};tile.append(check);
  if(item.kind==='image'&&item.preview){const im=document.createElement('img');im.loading='lazy';im.alt='Prévia';im.src=item.preview;im.referrerPolicy='no-referrer';tile.append(im);}else{const p=document.createElement('span');p.className='placeholder';p.textContent=item.kind==='video'?'▷':item.kind==='audio'?'♫':'◇';tile.append(p);}
  const variant=imageVariants.get(item.id);const historyIdentity=variant?(webGeneral?variant.url:MediaCore.key(variant.url)):item.id;
  const meta=document.createElement('span');meta.className='meta';meta.textContent=`${item.kind==='video'?'Vídeo':item.kind==='audio'?'Áudio':'Foto'}${item.association==='observed-candidate'?` · Candidato de rede · ${item.sourceHost||'origem desconhecida'} · quadro ${item.frameId}`:''}${item.playerLabel?` · ${item.playerLabel}`:''}${item.format==='hls'?' · HLS':item.format==='dash'?' · DASH':''}${item.width&&item.height?` · ${item.width}×${item.height}`:''}${item.duration?` · ${Math.round(item.duration)} s`:''}${item.kind==='video'?(item.hasAudio||item.expectedAudio===true?' · com áudio':' · áudio desconhecido'):item.kind==='audio'?' · faixa de áudio':''}${wasDownloaded(historyIdentity)?' · baixado':''}${item.reason?` · ${item.reason}`:''}`;if(sourceType(item)==='gif')meta.textContent='GIF · '+meta.textContent;
  else if(sourceFormat(item)&&!['direct','dash','hls'].includes(sourceFormat(item)))meta.textContent+=' · '+sourceFormat(item).toUpperCase();
  if(item.accessNotice&&item.available)meta.textContent+=' · '+item.accessNotice;tile.append(meta);
  if(canInspectVideo(item)&&item.available&&['player','observed-candidate'].includes(item.association)){
   const button=document.createElement('button');button.className='text-button quality';button.textContent='Verificar fonte';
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
  if(['hls','dash'].includes(item.format)){const options=qualityLists.get(item.id);if(options){let sel=document.createElement('select');sel.className='quality';sel.setAttribute('aria-label','Qualidade do vídeo');for(const q of options){let opt=document.createElement('option');opt.value=q.id;opt.textContent=q.label;sel.append(opt);}sel.value=quality.get(item.id)||options[0].id;sel.onchange=()=>quality.set(item.id,sel.value);tile.append(sel);}else{let b=document.createElement('button');b.className='text-button quality';b.textContent='Qualidade ▾';b.onclick=()=>loadQuality(item,b);tile.append(b);}}
  if(webGeneral&&item.available&&item.kind!=='image'&&['player','observed-candidate'].includes(item.association)){
   const quick=document.createElement('button');
   quick.className='text-button quality';
   const transfer=mediaState(item);
   if(transfer?.state==='failed'&&item.association==='player'&&item.url){
    const renew=document.createElement('button');
    renew.className='text-button quality';renew.textContent='Revalidar fonte';
    renew.onclick=()=>action(async()=>{
     const source=await askWorker('revalidate-player',{tabId,documentId:item.documentId,frameId:item.frameId,player:item.player,url:item.url});
     if(source.url!==item.url){lastPlayerScan=0;report('Fonte atualizada. Confira a nova seleção.');}
     else report('Fonte confirmada. Você pode tentar novamente.');
    });
    tile.append(renew);
   }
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
 syncOverlay();
}
function setProgress(el,percent,indeterminate){if(indeterminate)el.removeAttribute('value');else el.value=Math.max(0,Math.min(100,percent||0));}
function renderState(){
 const phases={idle:'Pronto',running:'Coletando',paused:'Pausada',cancelled:'Interrompida',finished:'Parcial possível',limited:'Limite atingido'};$('collect-state').textContent=phases[state.phase]||'Pronto';
 const collecting=['running','paused'].includes(state.phase),profile=state.mode==='profile'||state.mode==='feed';
 $('collect-count').textContent=profile?`${state.posts||0} post(s)`:`${items.length} mídia(s)`;setProgress($('collect-progress'),0,collecting);
 $('collect-detail').textContent=profile?`${state.posts||0} examinadas · ${state.mode==='feed'?(state.mediaCount||0):(items.length+(state.savedVideos||0))} mídias · ${(state.pending||[]).length} pendentes. ${state.current?'Post '+state.current+'. ':''}${state.stopReason||''} ${state.autoStatus||''}`:(state.stopReason||'Aguardando uma coleta.');
 $('profile-pending').textContent=(state.pending||[]).map(p=>`${p.id}: ${p.reason}`).join('\n')||'Nenhuma pendência.';$('errors').textContent=job?.errors?.join('\n')||'';
 $('feed-scan').disabled=collecting;$('feed-download').disabled=collecting;$('profile-scan').disabled=collecting;$('profile-download').disabled=collecting||!!(job&&['running','paused'].includes(job.status));$('collect-pause').disabled=!collecting;$('collect-pause').textContent=state.phase==='paused'?'Retomar coleta':'Pausar coleta';$('stop').disabled=!collecting;
 const socialReady=items.some(item=>item.mseCapture===true||item.available&&item.url&&!needsImageVariant(item));
 $('social-discover').disabled=!socialCollector||collecting;
 $('social-download-all').disabled=!socialCollector||collecting||!socialReady||!!(job&&['running','paused'].includes(job.status));
 $('download-file-actions').hidden=!job?.lastSavedPath&&!Number.isInteger(job?.lastDownloadId);
 $('open-download').hidden=!Number.isInteger(job?.lastDownloadId);
 $('retry-publication').hidden=!job?.lastPublicationId;
 const awaitingFallback=!!job?.current?.awaitingBrowserFallback;
 $('fallback-batch').hidden=!awaitingFallback||job.current.fallbackStatus!==403;
 $('retry-failed').hidden=!(job?.retryCount>0&&job.status==='finished');
 $('history-count').textContent=Object.keys(history).length+' registros locais · '+items.filter(i=>wasDownloaded(i.id)).length+' nesta página';
 const days=new Map();
 for(const time of Object.values(history).filter(Number.isFinite).sort((a,b)=>b-a)){
  const day=new Date(time).toLocaleDateString('pt-BR');
  days.set(day,(days.get(day)||0)+1);
 }
 $('history-days').textContent=[...days].map(([day,count])=>day+' · '+count).join('\n');
 document.querySelector('[data-view="queue"]').textContent=awaitingFallback?'Decidir ⚠':job?.status==='running'?'Fila '+job.done+'/'+job.total:'Downloads';
 $('browser-fallback-panel').hidden=!awaitingFallback;
 $('fallback-detail').textContent=awaitingFallback
  ?`${job.current.item?.label||'Esta mídia'} não pôde ser transferida diretamente para a pasta.${job.current.fallbackError?` Motivo: ${job.current.fallbackError}`:''} O navegador pode usar a sessão da página, mas poderá abrir o diálogo de destino.`
  :'';
 const active=job&&['running','paused'].includes(job.status);$('download').disabled=!!active;$('download-as').disabled=!!active;$('download-pause').disabled=!active||awaitingFallback;$('cancel-download').disabled=!active;$('download-pause').textContent=awaitingFallback?'Aguardando escolha':job?.status==='paused'?'Retomar fila':'Pausar fila';
 const processed=(job?.done||0)+(job?.failed||0),total=job?.total||0;setProgress($('download-progress'),total?100*processed/total:0,false);$('download-count').textContent=total?`${processed} / ${total}`:'—';
 const labels={running:'Baixando',paused:awaitingFallback?'Aguardando sua decisão':'Fila pausada',cancelled:'Fila cancelada',finished:'Fila finalizada'};$('download-state').textContent=job?`${labels[job.status]||job.status} · ${job.done} concluído(s), ${job.failed} falha(s).${job.lastFallback?' '+job.lastFallback:''}`:'Nenhuma fila ativa.';
 let current=job?.current;const inspection=current?.inspection||job?.lastInspection;
 $('file-state').textContent=current?(current.total>0?`${current.phase}: ${current.completed||0} / ${current.total}`:(current.totalBytes>0?`${current.phase}: ${Math.round((current.bytes||0)*100/current.totalBytes)}%`:`${current.phase||'Processando'}…`)) : inspection?`Último arquivo: ${inspection.video?'vídeo · ':''}${inspection.audio?'áudio presente':inspection.audioExpected==='unknown'?'áudio não identificado na origem':'sem áudio'}${Number.isFinite(inspection.duration)?` · ${Math.round(inspection.duration)} s`:''}`:'';
}
function resetPage(){
 selected.clear();quality.clear();qualityLists.clear();verifiedVideos.clear();imageVariants.clear();
 imageVariantLists.clear();imageVariantPending.clear();imageVariantErrors.clear();
 items=[];state={};playerItems=[];playerDocuments=[];waitingForPlayer=false;lastPlayerScan=0;fingerprint='';currentPageKey='';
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
// Content scripts already notify the worker. Invalidate only the open tab's
// cache and let the next panel tick coalesce rapid player changes.
let playerRevision=0;
chrome.runtime.onMessage.addListener((message,sender)=>{
 if(message?.target==='worker'&&message.action==='media-indicator'&&sender.tab?.id===tabId&&sender.id===chrome.runtime.id){
  playerRevision++;
  lastPlayerScan=0;
 }
});
let playerDocuments=[], refreshEpoch=0, pendingRefresh=false, ownerWindowId, waitingForPlayer=false;
async function panelTarget(){
 const target=fixedTabId?await chrome.tabs.get(fixedTabId):
  (await chrome.tabs.query({active:true,currentWindow:true}))[0];
 if(!target?.id||target.incognito!==chrome.extension.inIncognitoContext)
  throw Error('Abra o painel na mesma janela da página.');
 if(!fixedTabId)ownerWindowId=target.windowId;
 return target;
}
function invalidatePanel(){
 refreshEpoch++;
 pendingRefresh=true;
 resetPage();lastConnectAttempt=0;waitingForPlayer=false;
 $('grid').replaceChildren();$('count').textContent='…';$('site').textContent='Atualizando…';
 syncOverlay();
 if(!busy)return refresh();
}
chrome.tabs.onActivated.addListener(info=>{
 if(!fixedTabId&&info.windowId===ownerWindowId&&info.tabId!==tabId)invalidatePanel();
});
chrome.tabs.onUpdated.addListener((id,change)=>{
 if(id===tabId&&(change.status==='loading'||change.url))invalidatePanel();
});
function scanNotice(error){
 return /permission|cannot access|host permission|not allowed/i.test(error)?
  'Sem permissão para ler a página ou um quadro. Libere o acesso ao site e atualize.':
  'Leitura incompleta. Atualize a aba ativa para tentar novamente.';
}
async function refresh(){
 if(busy)return;
 busy=true;pendingRefresh=false;
 const epoch=refreshEpoch;
 try{
  const active=await panelTarget();
  if(epoch!==refreshEpoch)return;
  if(active.id!==tabId){tabId=active.id;resetPage();lastConnectAttempt=0;waitingForPlayer=false;}
  if(!/^https?:/i.test(active.url||''))throw Error('Abra uma página HTTP ou HTTPS com acesso permitido e atualize.');
  let snapshot, scannedItems=[], connectionError='', scanError='';
  const failed=error=>{const msg=error?.message||String(error);if(!scanError||/permission|cannot access/i.test(msg))scanError=msg;};
  try{snapshot=await attachedSnapshot();}catch(error){connectionError=error.message||'erro';}
  if(epoch!==refreshEpoch)return;
  const connection=$('connection-status');
  connection.hidden=!!snapshot;
  connection.textContent=snapshot?'':connectionError?scanNotice(connectionError):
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
    const revision=playerRevision;
    if(webGeneral)await askWorker('collector-connect',{tabId,framesOnly:true}).catch(failed);
    const scan=await askWorker('player-scan',{tabId}).catch(error=>{failed(error);return {items:[]};});
    if(epoch!==refreshEpoch)return;
    if(scan.detectionError)failed(scan.detectionError);
    waitingForPlayer=!!scan.items?.some(item=>item.association==='player'&&!item.available&&!item.url&&!item.protected&&item.reason?.startsWith('Inicie a reprodução'));
    playerItems=scan.items||[];playerDocuments=scan.documents||[];
    lastPlayerScan=!scanError&&revision===playerRevision?Date.now():0;
   }
   if(webGeneral){const result=await askWorker('web-images',{tabId,step:'read'}).catch(error=>{failed(error);return {frames:[]};});scannedItems=pageImages(result.frames);}
  }else{
   if(currentPageKey)resetPage();
   $('instagram-tools').hidden=true;
   $('social-tools').hidden=true;
   $('web-filter-info').hidden=true;
   $('site').textContent='Aguardando a página';
  }
  const [,detect]=await Promise.all([refreshTransfers(),snapshot?askWorker('detected',{tabId}).catch(error=>{failed(error);return {items:[]};}):{items:[]}]);
  if(epoch!==refreshEpoch)return;
  const current=await panelTarget();
  if(epoch!==refreshEpoch)return;
  if(current.id!==active.id||current.url!==active.url){invalidatePanel();return;}
  if(snapshot&&snapshot.url!==current.url){resetPage();renderGrid();connection.hidden=false;connection.textContent='A página mudou. Atualize a aba ativa.';return;}
  if(snapshot&&(scanError||waitingForPlayer)){
   connection.hidden=false;
   connection.textContent=scanError?scanNotice(scanError):'Player aguardando reprodução. Inicie o vídeo e atualize a aba ativa.';
  }
  items=scannedItems;
  mergeMedia(snapshot,webGeneral?ObservedMedia.filterActive(detect.items||[],playerDocuments):detect.items||[]);
  const next=JSON.stringify([items,history,transfers]);
  if(next!==fingerprint){fingerprint=next;renderGrid();}
  else syncOverlay();
  renderState();
  $('empty').textContent=!snapshot||scanError?'':items.length?'Nenhuma mídia corresponde aos filtros.':waitingForPlayer?'Aguardando o player.':'Nenhuma mídia encontrada nesta página.';
 }catch(e){
  if(epoch===refreshEpoch){resetPage();renderGrid();$('site').textContent='Página indisponível';report(e);}
 }finally{
  busy=false;
  if(pendingRefresh)void refresh();
 }
}
function mergeMedia(snapshot,observed){
 const site=snapshot?new URL(snapshot.url).hostname:null;
 const network=new Map();
 const key=item=>JSON.stringify([item.documentId,item.frameId,item.url]);
 for(const item of observed)if(item.documentId)network.set(key(item),item);
 const urls=new Set(items.map(item=>item.url).filter(Boolean));
 const playerKeys=new Set();
 const players=playerItems.filter(item=>item.kind);
 // Prefer the rendered instance when a site duplicates a player for another layout.
 if(webGeneral)players.sort((a,b)=>(b.renderedArea||0)-(a.renderedArea||0));
 for(const item of players){
  const identity=item.url?key(item):item.id;
  if(webGeneral&&playerKeys.has(identity)||!webGeneral&&item.url&&urls.has(item.url))continue;
  playerKeys.add(identity);
  const matched=item.documentId&&item.url&&network.get(key(item));
  const confirmed={...item,tabId,site:site||item.site};
  if(matched&&confirmed.available){
   if(matched.format!=='direct'||!['hls','dash'].includes(item.format))confirmed.format=matched.format;
   confirmed.expectedBytes=matched.expectedBytes??confirmed.expectedBytes;
   confirmed.mime=matched.mime||confirmed.mime;
   confirmed.observedAt=matched.at||confirmed.observedAt;
   const issue=ObservedMedia.playerIssue(matched);
   if(issue){confirmed.available=false;confirmed.reason=issue;}
  }
  items.push(confirmed);
  if(item.url)urls.add(item.url);
 }
 if(webGeneral){
  for(const item of ObservedMedia.candidates(observed,playerItems,site)){items.push(item);urls.add(item.url);}
 }
 const remaining=webGeneral?playerItems.filter(item=>!item.kind):[...observed,...playerItems.filter(item=>!item.kind)];
 for(const item of remaining){
  if(!item.url||urls.has(item.url))continue;
  if(webGeneral&&item.documentId&&playerKeys.has(key(item)))continue;
  items.push({id:MediaCore.key(item.url),kind:item.mediaKind||'video',url:item.url,format:item.format,width:0,height:0,
   site:site||'pagina',page:'',available:!webGeneral,reason:'Fonte observada na aba; associação ao player não confirmada.'});
  urls.add(item.url);
 }
 if(webGeneral){
  // Prioritize large main-frame players without dropping hidden alternatives or applying a resolution cutoff.
  const rank=i=>i.available&&i.kind==='video'&&i.association==='player'&&i.frameId===0&&i.renderedArea>0?i.renderedArea:0;
  items.sort((a,b)=>rank(b)-rank(a));
 }
 for(const item of items){
  const verification=verifiedVideos.get(item.id);
  if(verification && item.url && verification.url===item.url){item.width=verification.width;item.height=verification.height;item.accessNotice=verification.notice;}
 }
}
function pageImages(frames){
 const result=new Map();
 for(const frame of frames)for(const row of frame.items){
  const item={...row,frameId:frame.frameId,documentId:frame.documentId};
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
  if(ready.length)await askWorker('enqueue',{items:ready,skip});
  status.textContent=ready.length?ready.length+' imagem(ns) na fila.'+(partial?' A coleta pode estar incompleta.':''):'As imagens encontradas já foram baixadas.';
 }catch(error){status.textContent=error.message;}
 finally{
  await read('restore').catch(()=>{});
  button.disabled=false;cancel.hidden=true;imageWalk=null;
  await refresh();
 }
}
async function action(fn){$('action-status').hidden=true;try{await fn();await refresh();}catch(e){report(e);}}
async function profileStart(autoDownload){selected.clear();fingerprint='';await askTab('profile-start',{limit:$('profile-limit').value,kind:$('profile-kind').value,autoDownload,skip:$('skip').checked,outputFormat:$('video-format').value});}
async function discoverSocial(){
 if(!socialCollector)throw Error('Abra uma página do Facebook ou LinkedIn.');
 if(['running','paused'].includes(state.phase))throw Error('Já existe uma descoberta em andamento.');
 $('social-collector-status').textContent='Procurando outras publicações acessíveis…';
 await askTab('social-discover',{limit:200});
}
async function downloadSocialAll(){
 if(!socialCollector)throw Error('Abra uma página do Facebook ou LinkedIn.');
 const candidates=items.filter(item=>item.available&&item.url&&!needsImageVariant(item));
 const unique=[...new Map(candidates.map(item=>[item.url,item])).values()];
 const captures=items.filter(item=>item.mseCapture===true),pending=items.filter(item=>!item.available&&!item.mseCapture).length;
 if(!unique.length&&!captures.length)throw Error('Não há mídias disponíveis na lista atual. Use “Descobrir mais” para procurar outras.');
 let captureResult={saved:0,skipped:0,failed:[]},captureError='',enqueueError='',queued=0;
 if(captures.length){
  try{captureResult=await askTab('social-capture',{ids:captures.map(item=>item.id),skip:$('skip').checked,outputFormat:$('video-format').value});}
  catch(error){captureError=error.message||'Não foi possível processar os vídeos temporários.';}
 }
 if(unique.length&&!captureResult.cancelled){
  try{await downloadMedia(unique,true);queued=unique.length;}
  catch(error){enqueueError=error.message||'Não foi possível enfileirar as mídias diretas.';}
 }
 const issues=[captureError,enqueueError,...(captureResult.failed||[]).map(item=>item.error)].filter(Boolean);
 $('social-collector-status').textContent=`${captureResult.saved||0} vídeo(s) temporário(s) salvo(s), ${captureResult.skipped||0} já baixado(s), ${queued} mídia(s) direta(s) enfileirada(s).${captureResult.cancelled?' A fila foi cancelada antes dos demais itens.':''}${issues.length?` Resultado parcial: ${issues[0]}`:''}${pending?` ${pending} outro(s) item(ns) seguem indisponíveis.`:''}`;
}
$('social-discover').onclick=()=>action(discoverSocial);
$('social-download-all').onclick=()=>action(downloadSocialAll);
$('feed-scan').onclick=()=>action(()=>askTab('feed-scan'));$('feed-download').onclick=()=>action(()=>askTab('feed-start',{skip:false,outputFormat:$('video-format').value}));$('profile-scan').onclick=()=>action(()=>profileStart(false));$('profile-download').onclick=()=>action(()=>profileStart(true));$('collect-pause').onclick=()=>action(()=>askTab('pause'));$('stop').onclick=()=>action(()=>askTab('stop'));
$('refresh').onclick=()=>invalidatePanel();
$('video-format').addEventListener('change',()=>{chrome.storage.local.set({preferredVideoFormat:$('video-format').value}).catch(report);renderGrid();});
$('preferred-quality').addEventListener('change',()=>{
 const preference=$('preferred-quality').value;
 chrome.storage.local.set({preferredVideoQuality:preference}).catch(report);
 for(const [id,options] of qualityLists){const choice=MediaCore.preferredQuality(options,preference);if(choice)quality.set(id,choice.id);}
 renderGrid();
});
chrome.storage.local.get(['preferredVideoFormat','preferredVideoQuality']).then(settings=>{for(const [id,value] of [['video-format',settings.preferredVideoFormat],['preferred-quality',settings.preferredVideoQuality]])if([...$(id).options].some(option=>option.value===value))$(id).value=value;renderGrid();}).catch(report);
function switchView(view){
 for(const pane of document.querySelectorAll('[data-pane]'))pane.hidden=pane.dataset.pane!==view;
 for(const btn of $('views').children)btn.setAttribute('aria-pressed',btn.dataset.view===view);
 $('dock').hidden=view!=='media';
 document.querySelector('main').scrollTop=0;
}
for(const btn of $('views').children)btn.onclick=()=>switchView(btn.dataset.view);
$('destination-link').onclick=()=>switchView('settings');
for(const id of ['all','image','video','gif','audio']){
 const btn=document.createElement('button');btn.dataset.kind=id;
 btn.textContent=$('kind').querySelector('[value="'+id+'"]').textContent;
 btn.onclick=()=>{$('kind').value=id;renderGrid();};
 $('types').append(btn);
}
for(const id of ['kind','min-width','min-height','source-format','min-size','min-time','min-video','with-audio','hide-saved','alternatives','order'])$(id).addEventListener('input',()=>{renderGrid();syncOverlay();});
$('web-images-download').onclick=downloadPageImages;
$('web-images-cancel').onclick=()=>{if(imageWalk)imageWalk.cancelled=true;};
$('web-image-interface').addEventListener('input',renderGrid);
$('web-image-filter').addEventListener('input',()=>{updateImageSize();renderGrid();});
$('web-image-size').addEventListener('input',()=>{updateImageSize();renderGrid();});updateImageSize();
$('select-all').onclick=()=>{let vis=filtered().filter(i=>i.available&&!needsImageVariant(i)),clear=vis.length&&vis.every(i=>selected.has(i.id));for(const i of vis)clear?selected.delete(i.id):selected.add(i.id);renderGrid();};
$('enable-capture').onclick=()=>action(async()=>{await askWorker('web-capture-enable',{tabId});$('capture-status').hidden=false;$('capture-status').textContent='Captura ativa. Reabra o player nesta página e inicie a reprodução.';lastPlayerScan=0;});
async function downloadMedia(chosen,quick=false,again=false,destination){
 const batchTab=tabId,batchPage=currentPageKey;
 const verifyPage=()=>{
  if(tabId!==batchTab||currentPageKey!==batchPage)throw Error('A página mudou. Atualize a lista e selecione as mídias novamente.');
 };
 const instagramCaptures=chosen.filter(item=>item.mseCapture===true&&/instagram\.com$/i.test(item.site||''));
 chosen=chosen.filter(item=>!instagramCaptures.includes(item));
 if(instagramCaptures.length){
  const grant=destination?crypto.randomUUID():null;
  const key='ig-destination:'+grant;
  const grants=chrome.extension.inIncognitoContext?privateStore():chrome.storage.session;
  if(grant)await grants.set({[key]:{tabId,destination,expires:Date.now()+3600000}});
  let result;
  try{
   result=await askTab('instagram-capture',{grant,ids:instagramCaptures.map(item=>item.id),skip:again?false:$('skip').checked,outputFormat:$('video-format').value});
  }finally{if(grant)await grants.remove(key);}
  if(result.failed?.length){
   const message=result.failed.map(item=>item.error).join(' ');
   if(!chosen.length)throw Error(result.saved?`${result.saved} vídeo(s) salvo(s); ${message}`:message);
   report(new Error(`Captura parcial: ${message}`));
  }
  if(result.cancelled||!chosen.length)return result;
  verifyPage();
 }
 const captures=chosen.filter(item=>item.capture);
 const directItems=chosen.filter(item=>!item.capture);
 const rejected=[];
 let count=0,cancelled=false;
 for(const capture of captures){
  try{
   verifyPage();
   await askWorker('web-capture-run',{tabId:batchTab,frameId:capture.frameId,documentId:capture.documentId,
    player:capture.player,source:capture.source,context:{page:capture.contextPage||capture.frameUrl||'',postUrl:capture.postUrl||'',
     postIdentity:capture.postIdentity||'',slideIdentity:capture.slideIdentity||''},outputFormat:$('video-format').value,destination});
   count++;
  }catch(error){
   rejected.push({id:capture.id,reason:error.message});
   if(/cancel(?:led|ado)|interrompid[ao] pelo usu.rio/i.test(error.message||'')){cancelled=true;break;}
  }
 }
 if(cancelled){
  for(const item of directItems)rejected.push({id:item.id,reason:'Lote cancelado pelo usuário antes de enfileirar as outras mídias.'});
 }else if(directItems.length){
  try{
   verifyPage();
   chosen=directItems;
   if(webGeneral){
  await Promise.all(chosen.filter(item=>item.association==='observed-candidate'&&!item.capture).map(async item=>{
   const confirmation=await askWorker('observed-source-confirm',{tabId,frameId:item.frameId,documentId:item.documentId,url:item.url});
   if(confirmation.kind!==item.kind||confirmation.format!==item.format||confirmation.origin!==item.sourceOrigin)
    throw Error('A fonte observada mudou de tipo ou origem. Atualize a lista.');
   item.mime=confirmation.mime;item.expectedBytes=confirmation.expectedBytes;
   item.mp4Direct=confirmation.kind==='video'&&confirmation.format==='direct'&&confirmation.mime==='video/mp4';
  }));
  await Promise.all(chosen.filter(item=>item.association==='player'&&!item.capture).map(async item=>{
   const confirmation=await askWorker('player-confirm',{tabId,documentId:item.documentId,frameId:item.frameId,player:item.player,url:item.url});
   item.mp4Direct=confirmation.mp4===true&&item.format==='direct';
   item.expectedBytes=confirmation.expectedBytes;
  }));
  for(const item of chosen.filter(i=>i.kind==='video'&&['hls','dash'].includes(i.format))){
   const options=await StreamTools.inspect(item.url,item.format);
   if(!options.length&&item.format==='hls'&&item.quality===undefined)continue;
   if(!options.length)throw Error('Nenhuma qualidade disponível.');
   if(item.quality!==undefined&&!options.some(q=>q.id===item.quality))throw Error('A qualidade selecionada saiu do manifesto. Atualize a lista.');
   item.quality??=MediaCore.preferredQuality(options,$('preferred-quality').value).id;
  }
   }
   verifyPage();
   const result=await askWorker(captures.length||quick?'enqueue':'download',{items:directItems,tabId:batchTab,skip:again?false:$('skip').checked,outputFormat:$('video-format').value,useNative:!quick&&$('use-native').checked,destination});
   count+=result?.count??directItems.length;
  }catch(error){for(const item of directItems)rejected.push({id:item.id,reason:error.message});}
 }
 if(!count&&rejected.length)throw Error(rejected.map(item=>item.reason).join(' '));
 if(rejected.length)report(new Error('Resultado parcial. '+rejected.map(item=>item.reason).join(' ')));
 return {ok:count>0,count,rejected,cancelled};
}
$('download').onclick=()=>action(()=>downloadMedia(selectedItems()));
$('download-as').onclick=()=>action(async()=>{
 const chosen=selectedItems();
 if(!chosen.length)throw Error('Selecione as mídias antes de escolher a pasta.');
 await refreshDestination();
 const destination=await chooseSaveDestination();
 if(destination)await downloadMedia(chosen,false,false,destination);
});
$('retry-publication').onclick=()=>action(()=>askWorker('destination-retry',{id:job?.lastPublicationId}));
$('retry-current').onclick=()=>action(()=>askWorker('retry-current'));
$('retry-failed').onclick=()=>action(()=>askWorker('retry-failed'));
$('fallback-batch').onclick=()=>action(()=>askWorker('browser-fallback-confirm',{batch:true}));
$('fallback-browser').onclick=()=>action(()=>askWorker('browser-fallback-confirm'));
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
  const sizeIndex=imageSizes.indexOf(filters.minimum);
  if(sizeIndex>=0)$('web-image-size').value=sizeIndex;
  $('min-width').value=filters.minWidth||'';
  $('min-height').value=filters.minHeight||'';
  $('web-image-interface').checked=filters.includeInterface===true;
 }
 updateImageSize();
 renderGrid();
}).catch(report);
refreshDestination().catch(report);refreshTransfers();refresh();setInterval(()=>{refreshTransfers();refresh();},1500);
