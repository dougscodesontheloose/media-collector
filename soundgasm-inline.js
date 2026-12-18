(() => {
 if (globalThis.mcAudioControl) return;
 globalThis.mcAudioControl = true;
 const controls = new Map();
 function source(audio) {
  if (!audio.isConnected || audio.mediaKeys) return null;
  const raw = MediaInline.sourceOf(audio);
  return raw ? MediaCore.absolute(raw, location.href) : null;
 }
 function mount(audio, anchor) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'mc-audio-download';
  button.style.cssText = 'display:inline-flex;align-items:center;gap:5px;padding:6px 10px;margin:6px;border:1px solid #bd9292;border-radius:7px;background:#fff8f6;color:#750819;font:500 13px system-ui;cursor:pointer';
  const state = {button, anchor, url:null, busy:false};
  controls.set(audio,state);
  anchor.append(button);
  button.addEventListener('click',async event=>{
   if (!event.isTrusted || state.busy || button.disabled) return;
   event.preventDefault();
   event.stopPropagation();
   const url = state.url, page = location.href;
   const current = () => !!url && page===location.href && button.isConnected && source(audio)===url;
   state.busy = button.disabled = true;
   try {
    const item = await MediaInline.confirm({id:'audio:'+url,url,kind:'audio',format:'direct',
     site:location.hostname,available:true,expectedAudio:true,
     duration:Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:null},current);
    if (!current()) throw Error(MediaInline.retry);
    const result = await chrome.runtime.sendMessage({target:'worker',action:'enqueue',items:[item]});
    if (!result?.ok) throw Error(result?.error || 'Não foi possível iniciar a fila.');
    button.textContent='Na fila ✓';
   } catch (error) {
    button.textContent='Tentar novamente';
    button.title=MediaInline.errorMessage(error,'Abra o painel para conferir a fila.');
   } finally {state.busy=false;button.disabled=!source(audio);}
  });
  return state;
 }
 function sync() {
  for (const [audio,state] of controls) {
   if (!audio.isConnected || !state.button.isConnected) {
    state.button.remove(); controls.delete(audio);
   }
  }
  const players = document.querySelectorAll('audio');
  for (const audio of players) {
   const anchor=audio.closest('.jp-type-single,.jp-audio') || (players.length===1 && document.querySelector('.jp-type-single,.jp-audio')) || audio.parentElement;
   if (!anchor) continue;
   const state=controls.get(audio)||mount(audio,anchor);
   const url=source(audio);
   if (url===state.url && state.button.textContent) continue;
   state.url=url;
   state.button.disabled=!url||state.busy;
   state.button.textContent=url?'↓ Baixar áudio':'Aguardando áudio';
   state.button.title=url?'Media Collector · Baixar áudio':'Inicie a reprodução para identificar a fonte';
  }
 }
 new MutationObserver(sync).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['src']});
 for(const name of ['loadedmetadata','emptied','play','loadstart'])document.addEventListener(name,sync,true);
 sync();
})();
