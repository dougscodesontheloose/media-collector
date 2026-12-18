/* Updates the toolbar without opening the panel. Only element and source counts leave the frame. */
(() => {
 if(globalThis.__mcMediaIndicator)return;
 globalThis.__mcMediaIndicator=true;
 const encrypted=globalThis.__mcEncryptedPlayers=new WeakSet();
 let scheduled=false,last=-1,sourceChanged=false;
 const events=new AbortController();
 function publish(){
  scheduled=false;
  if(!chrome.runtime?.id){observer.disconnect();events.abort();return;}
  const count=[...document.querySelectorAll('video,audio')].filter(media=>
   !media.mediaKeys&&!encrypted.has(media)&&(media.currentSrc||media.getAttribute('src')||media.querySelector('source[src]'))).length;
  if(count===last&&!sourceChanged)return;
  sourceChanged=false;
  last=count;
  chrome.runtime.sendMessage({target:'worker',action:'media-indicator',count}).catch(()=>{});
 }
 function schedule(){
  if(scheduled)return;
  scheduled=true;
  setTimeout(publish,180);
 }
 function hasMedia(node){return node.nodeType===1&&(node.matches('video,audio')||node.querySelector('video,audio'));}
 const observer=new MutationObserver(records=>{
  if(records.some(record=>record.type==='attributes'?record.target.matches('audio,video,audio > source,video > source'):
   record.target.matches?.('audio,video')||
   [...record.addedNodes,...record.removedNodes].some(hasMedia))){sourceChanged=true;schedule();}
 });
 observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['src','data-src','type','media','poster']});
 for(const event of ['loadedmetadata','emptied','encrypted']){
  document.addEventListener(event,e=>{
   if(event==='encrypted')encrypted.add(e.target);
   sourceChanged=true;schedule();
  },{capture:true,signal:events.signal});
 }
 addEventListener('pageshow',()=>{last=-1;schedule();},{signal:events.signal});
 publish();
})();
