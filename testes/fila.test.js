const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const transferKey=(url,output='mp4')=>'sha256:'+crypto.createHash('sha256').update(url+'\n'+output).digest('hex');
const dir = path.join(__dirname,'..');
function harness() {
  const db = {downloadDestination:{mode:'browser',explicit:true}}; const session = {}; const handlers = {}; const entries = new Map(); const notifications=[]; const panelOpens=[],contextVideoCalls=[];let contextVideoResult={width:1280,height:720,expectedAudio:true},id=0;
  const event = name => ({addListener: fn => {handlers[name]=fn;}});
  const chrome = {
    webRequest:{onBeforeRequest:event('before'),onHeadersReceived:event('headers')},tabs:{onRemoved:event('removed'),onUpdated:event('updated'),async get(){return{url:'https://news.example/story'};}},
    storage:{session:{async get(key){return {[key]:structuredClone(session[key])};},async set(value){Object.assign(session,structuredClone(value));},async remove(keys){for(const key of (typeof keys==='string'?[keys]:keys))delete session[key];}},local:{async get(keys){return Object.fromEntries((typeof keys==='string'?[keys]:keys).filter(k=>k in db).map(k=>[k,structuredClone(db[k])]));},async set(value){Object.assign(db,structuredClone(value));},async remove(keys){for(const key of (typeof keys==='string'?[keys]:keys))delete db[key];}}},
    downloads:{onChanged:event('changed'),async download(opt){if(opt.url.includes('/falha')) throw Error('falha simulada'); const n=++id;entries.set(n,{id:n,state:'in_progress',opt});return n;},async search({id}){return entries.has(id)?[entries.get(id)]:[];},async pause(id){entries.get(id).paused=true;},async resume(id){entries.get(id).paused=false;},async cancel(id){entries.get(id).state='interrupted';}},
    action:{onClicked:event('click')},runtime:{onMessage:event('message'),onStartup:event('startup'),onInstalled:event('installed'),id:'teste',getURL:path=>'chrome-extension://teste/'+path,async sendMessage(message){if(message.action==='inspect-stream')return{qualities:[{id:'0',width:1280,height:720,expectedAudio:true}],expectedAudio:true};return{ok:true};}},offscreen:{async hasDocument(){return true;},async createDocument(){}},scripting:{async executeScript(options){contextVideoCalls.push(options);return [{frameId:options.target.frameIds[0],result:contextVideoResult?{url:options.args[0],...contextVideoResult}:null}];}},windows:{},sidePanel:{async open(options){panelOpens.push(options);}},
    contextMenus:{onClicked:event('contextImage'),create(){}},
    notifications:{async create(options){notifications.push(options);}}
  };
  const context=vm.createContext({chrome,URL,console,structuredClone,crypto,setTimeout,clearTimeout,AbortController,Uint8Array,btoa});
  context.importScripts = (...filenames) => filenames.map(filename=>vm.runInContext(fs.readFileSync(path.join(dir,filename),'utf8'),context,{filename}));
  vm.runInContext(fs.readFileSync(path.join(dir,'background.js'),'utf8'),context,{filename:'background.js'});
  const request = (action, extra={}, sender={}) => new Promise(resolve=>handlers.message({target:'worker',action,...extra},sender,resolve));
  const changed = async (number,status) => { entries.get(number).state=status; handlers.changed({id:number,state:{current:status}}); await request('status'); };
  return {context,request,changed,entries,db,session,notifications,panelOpens,contextVideoCalls,setContextVideoResult(value){contextVideoResult=value;},chrome,headers:handlers.headers,startup:handlers.startup,contextImage:handlers.contextImage};
}
const item = (n, url=`https://cdn.test/${n}.jpg`) => ({id:`id${n}`,url,available:true,kind:'image',site:'teste',page:'perfil'});
test('confirma fonte de rede somente no documento e quadro observados',async()=>{
 const h=harness(),url='https://cdn.example/stream?id=3';
 h.session['detect:7']=[{url,status:200,mime:'video/mp4',format:'direct',expectedBytes:456,
  page:'https://news.example/story',documentId:'doc-7',frameId:2}];
 h.chrome.scripting.executeScript=async({target})=>[{frameId:2,documentId:target.documentIds[0],
  result:{url:'https://news.example/story',origin:'https://news.example'}}];
 const result=await h.request('observed-source-confirm',{tabId:7,frameId:2,documentId:'doc-7',url},
  {url:'chrome-extension://teste/panel.html'});
 assert.equal(result.kind,'video');assert.equal(result.format,'direct');
 assert.equal(result.origin,'https://cdn.example');assert.equal(result.expectedBytes,456);
 assert.equal(result.frameId,2);assert.equal(result.documentId,'doc-7');
});
test('rejeita fonte sem resposta confirmada, de outro documento ou página antiga',async()=>{
 const h=harness(),url='https://cdn.example/stream.mp4',sender={url:'chrome-extension://teste/panel.html'};
 const record={url,status:200,mime:'video/mp4',page:'https://news.example/story',documentId:'doc-7',frameId:0};
 h.session['detect:7']=[record];
 h.chrome.scripting.executeScript=async({target})=>[{frameId:0,documentId:target.documentIds[0],result:{url:'https://news.example/story',origin:'https://news.example'}}];
 let result=await h.request('observed-source-confirm',{tabId:7,frameId:1,documentId:'doc-7',url},sender);
 assert.match(result.error,/não confirmou/);
 result=await h.request('observed-source-confirm',{tabId:7,frameId:0,documentId:'doc-old',url},sender);
 assert.match(result.error,/não confirmou/);
 h.chrome.scripting.executeScript=async({target})=>[{frameId:0,documentId:target.documentIds[0],result:{url:'https://news.example/other',origin:'https://news.example'}}];
 result=await h.request('observed-source-confirm',{tabId:7,frameId:0,documentId:'doc-7',url},sender);
 assert.match(result.error,/página de origem mudou/);
});
test('rejeita fonte observada com autenticação embutida',async()=>{
 const h=harness(),url='https://user:password@cdn.example/video.mp4';
 h.session['detect:7']=[{url,status:200,mime:'video/mp4',page:'https://news.example/story',documentId:'doc-7',frameId:0}];
 const result=await h.request('observed-source-confirm',{tabId:7,frameId:0,documentId:'doc-7',url},
  {url:'chrome-extension://teste/panel.html'});
 assert.match(result.error,/não confirmou/);
});
test('candidatos avulsos ficam restritos à web geral',async()=>{
 const h=harness(),url='https://cdn.example/video.mp4';
 h.chrome.tabs.get=async()=>({url:'https://www.reddit.com/r/example'});
 h.session['detect:7']=[{url,status:200,mime:'video/mp4',page:'https://news.example/story',documentId:'doc-7',frameId:0}];
 const result=await h.request('observed-source-confirm',{tabId:7,frameId:0,documentId:'doc-7',url},
  {url:'chrome-extension://teste/panel.html'});
 assert.match(result.error,/somente na web geral/);
});
test('histórico de transferências migra URLs assinadas sem alterar a fila', async () => {
  const h=harness();
  const url='https://cdn.test/vídeo.mp4?signature=segredo';
  h.db.transfers={[url+'\nmp4']:{url,itemId:url,output:'mp4',state:'saved',downloadId:42,updatedAt:1}};
  const state=await h.request('status');
  assert.equal(state.transfers[transferKey(url)].downloadId,42);
  assert(!JSON.stringify(h.db.transfers).includes('segredo'));
  assert(!JSON.stringify(h.db.transfers).includes('vídeo.mp4'));
  assert.equal(Object.keys(h.db.transfers).length,1);
});
test('migração e erro concorrentes preservam ambos os registros sem URLs em erros', async () => {
  const h=harness();
  const oldUrl='https://cdn.test/old.mp4?signature=segredo';
  const newUrl='https://cdn.test/new.mp4?token=privado';
  h.db.transfers={[oldUrl+'\nmp4']:{url:oldUrl,output:'mp4',state:'saved',downloadId:42,updatedAt:1}};
  await Promise.all([
    h.request('status',{}, {url:'chrome-extension://teste/panel.html'}),
    h.request('transfer-error',{item:{url:newUrl,kind:'video',output:'mp4'},error:'Falhou '+newUrl},{url:'chrome-extension://teste/panel.html'})
  ]);
  assert.equal(h.db.transfers[transferKey(oldUrl)].state,'saved');
  assert.equal(h.db.transfers[transferKey(newUrl)].state,'failed');
  assert(!JSON.stringify(h.db.transfers).includes('segredo'));
  assert(!JSON.stringify(h.db.transfers).includes('privado'));
});
test('limpar histórico após migração concorrente não recria transferências antigas', async () => {
  const h=harness();
  const url='https://cdn.test/video.mp4?token=privado';
  h.db.transfers={[url+'\nmp4']:{url,output:'mp4',state:'saved',updatedAt:1}};
  await Promise.all([
    h.request('status',{}, {url:'chrome-extension://teste/panel.html'}),
    h.request('history-clear')
  ]);
  assert.equal(h.db.transfers,undefined);
  assert.equal(Object.keys((await h.request('status')).transfers).length,0);
});
test('fila pausa, retoma, registra conclusão e ignora duplicatas salvas', async () => {
  const h=harness(); await h.request('download',{items:[item(1),item(1),item(2)],skip:true,folder:'Fotos'});
  let s=await h.request('status'); assert.equal(s.job.total,2); assert.equal(s.job.current.id,1);
  await h.request('pause'); s=await h.request('status'); assert.equal(s.job.status,'paused'); assert.equal(h.entries.get(1).paused,true);
  await h.changed(1,'complete'); s=await h.request('status'); assert.equal(s.job.done,1); assert.equal(s.job.current,null);
  await h.request('pause'); s=await h.request('status'); assert.equal(s.job.current.id,2);
  await h.changed(2,'complete'); s=await h.request('status'); assert.equal(s.job.status,'finished'); assert.equal(s.job.done,2); assert.equal(s.job.items.length,0); assert.ok(s.history[transferKey('id1','history')]);
  assert(!Object.hasOwn(h.db.history,'id1'));
  const empty=await h.request('download',{items:[item(1)],skip:true}); assert.match(empty.error,/Não há mídias/);
});
test('histórico legado com URL assinada migra para chave opaca e continua ignorando duplicata',async()=>{
 const h=harness(),url='https://cdn.test/private.mp4?signature=segredo';
 const media={...item(1,url),id:url,kind:'video',width:720,height:720,expectedAudio:true};h.db.history={[url]:123};
 const state=await h.request('status',{},panelSender);
 assert.equal(state.history[transferKey(url,'history')],123);
 assert(!JSON.stringify(h.db.history).includes('signature'));
 const response=await h.request('download',{items:[media],skip:true});
 assert.match(response.error,/Não há mídias/);
 assert(!JSON.stringify(h.db.history).includes('segredo'));
});
test('menu contextual enfileira a URL exata e notifica uma vez quando autorizado', async () => {
  const h=harness();
  h.db.downloadNotifications=true;
  const srcUrl='https://midia.test/servida?imagem=fox&signature=abc%2Bdef';
  h.contextImage({menuItemId:'media-collector-download-image',srcUrl,frameId:4},{url:'https://pagina.test/artigo'});
  let response=await h.request('status');
  assert.equal(response.job.items[0].url,srcUrl);
  assert.equal(response.job.items[0].site,'pagina.test');
  await h.changed(1,'complete');
  response=await h.request('status');
  assert.equal(response.job.lastDownloadId,1);
  assert.equal(h.notifications.length,1);
  await h.changed(1,'complete');
  assert.equal(h.notifications.length,1);
});
test('menu de vídeo processa MP4 para validar a saída compatível', async () => {
  const h=harness(),messages=[];h.chrome.runtime.sendMessage=async message=>{messages.push(message);return{ok:true};};
  const srcUrl='https://cdn.test/movie.mp4?token=abc%2Bdef';
  h.contextImage({menuItemId:'media-collector-download-video',srcUrl,frameId:3},{id:7,url:'https://pagina.test/galeria'});
  let state=await h.request('status');
  assert.equal(state.job.current.direct,undefined);
  assert.equal(messages.some(message=>message.action==='start'),true);
  assert.equal(h.entries.size,0);
  assert.equal(state.job.items[0].width,1280);assert.equal(state.job.items[0].height,720);
  assert.equal(h.contextVideoCalls[0].target.frameIds[0],3);
  assert.equal(state.job.current.item.output,'compatible');
});
test('menu de vídeo respeita limite Web salvo e falha com aviso na lateral quando as dimensões faltam',async()=>{
 const h=harness(),srcUrl='https://cdn.test/small.mp4';h.db.webVideoMinimum=800;h.setContextVideoResult({width:640,height:480,expectedAudio:true});
 h.contextImage({menuItemId:'media-collector-download-video',srcUrl,frameId:2},{id:12,url:'https://news.example/story'});
 let state=await h.request('status');
 assert.equal(state.job,null);assert.equal(h.entries.size,0);
 assert.match(h.session['context-video-notice:12'].message,/não atende ao limite atual de 800 × 800 px/);
 assert.equal(h.session['panel-tab'],12);assert.equal(h.panelOpens.length,1);assert.equal(h.panelOpens[0].tabId,12);
 h.setContextVideoResult(null);
 h.contextImage({menuItemId:'media-collector-download-video',srcUrl,frameId:4},{id:13,url:'https://news.example/story'});
 state=await h.request('status');
 assert.equal(state.job,null);assert.equal(h.entries.size,0);
 assert.match(h.session['context-video-notice:13'].message,/Não foi possível confirmar as dimensões/);
 assert.match(h.session['context-video-notice:13'].message,/use “Verificar fonte”/);
});
test('menu de vídeo em rede social aplica o limite global selecionado',async()=>{
 const h=harness(),srcUrl='https://cdn.test/social.mp4';h.db.webVideoMinimum=100;h.setContextVideoResult({width:420,height:420,expectedAudio:true});
 h.contextImage({menuItemId:'media-collector-download-video',srcUrl,frameId:0},{id:14,url:'https://www.reddit.com/r/example'});
 const state=await h.request('status');
 assert.equal(state.job.current.item.width,420);assert.equal(state.job.current.item.height,420);
 assert.equal(h.entries.size,0);assert.equal(state.job.current.direct,undefined);assert.equal(h.session['context-video-notice:14'],undefined);
});
test('menu de contexto processa vídeo sem metadados audioTracks quando as dimensões são confirmadas',async()=>{
 const h=harness(),srcUrl='https://cdn.test/context.mp4';h.setContextVideoResult({width:1280,height:720,expectedAudio:null});
 h.contextImage({menuItemId:'media-collector-download-video',srcUrl,frameId:0},{id:15,url:'https://news.example/story'});
 const state=await h.request('status');
 assert.equal(state.job.items[0].expectedAudio,null);
 assert.equal(state.job.items[0].width,1280);assert.equal(state.job.items[0].height,720);
 assert.equal(state.job.current.item.output,'compatible');
 assert.equal(h.session['context-video-notice:15'],undefined);
});
test('manifesto Reddit MSE conserva dimensões verificadas e respeita o limite global estrito',async()=>{
 const h=harness(),sender={url:'https://www.reddit.com/r/test/comments/abc123/title/',tab:{id:21},frameId:0,documentId:'reddit-doc'};
 h.db.webVideoMinimum=500;
 await h.request('download',{items:[item(90)]});
 const media={id:'reddit-mse-manifest',url:'https://v.redd.it/redditasset/DASHPlaylist.mpd',kind:'video',format:'dash',site:'reddit.com',post:'abc123',postUrl:sender.url,width:1280,height:720,expectedAudio:true,available:true,observed:true,quality:'good'};
 h.chrome.runtime.sendMessage=async message=>message.action==='inspect-stream'
  ?{qualities:[{id:'good',width:1280,height:720,expectedAudio:true}],expectedAudio:true}:{ok:true};
 let reply=await h.request('enqueue',{items:[media]},sender);
 assert.equal(reply.ok,true);let state=await h.request('status');
 const queued=state.job.items.find(entry=>entry.id===media.id);
 assert.ok(queued,'o manifesto confirmado deve permanecer na fila ativa');
 assert.equal(queued.width,1280);assert.equal(queued.height,720);assert.equal(queued.videoMinimum,500);
 for(const [id,width,height] of [['reddit-width-at-limit',500,720],['reddit-height-at-limit',1280,500]]){
  const quality=id;
  h.chrome.runtime.sendMessage=async message=>message.action==='inspect-stream'
   ?{qualities:[{id:quality,width,height,expectedAudio:true}],expectedAudio:true}:{ok:true};
  reply=await h.request('enqueue',{items:[{...media,id,url:media.url+'?variant='+id,width,height,quality}]},sender);
  assert.match(reply.error,/abaixo do limite global de 500 × 500 px/);
  state=await h.request('status');assert.equal(state.job.items.some(entry=>entry.id===id),false);
 }
});
test('manifesto HLS do X chega à fila com dimensões do player blob sem lookup por URL exata',async()=>{
 const h=harness(),sender={url:'https://x.com/alice/status/123',tab:{id:22},frameId:0,documentId:'x-doc'};
 h.db.webVideoMinimum=500;
 await h.request('download',{items:[item(90)]});
 const media={id:'x-hls-blob',url:'https://video.twimg.com/ext_tw_video/123/pl/master.m3u8',kind:'video',format:'hls',site:'x.com',
  post:'123',postUrl:sender.url,width:720,height:1280,expectedAudio:true,available:true,quality:'720p'};
 h.chrome.runtime.sendMessage=async message=>message.action==='inspect-stream'
  ?{qualities:[{id:'720p',width:720,height:1280,expectedAudio:true}],expectedAudio:true}:{ok:true};
 const reply=await h.request('enqueue',{items:[media]},sender);
 assert.equal(reply.ok,true);
 const state=await h.request('status'),queued=state.job.items.find(entry=>entry.id===media.id);
 assert.ok(queued);assert.equal(queued.width,720);assert.equal(queued.height,1280);assert.equal(queued.videoMinimum,500);
 assert.equal(h.contextVideoCalls.length,0,'dimensões do player devem impedir fallback para a URL HLS no DOM');
});
test('MP4 original direto não exige metadados audioTracks',async()=>{
 const h=harness(),video={id:'unknown-audio',url:'https://cdn.test/unknown.mp4',kind:'video',format:'direct',output:'original',
  available:true,mp4Direct:true,expectedBytes:4,width:1280,height:720};
 const result=await h.request('download',{items:[video],outputFormat:'original'});
 assert.equal(result.ok,true);
 const state=await h.request('status');
 assert.equal(state.job.current.direct,true);
 assert.equal(state.job.current.item.expectedAudio,undefined);
 assert.equal(h.entries.get(1).opt.url,video.url);
});
test('enfileira HLS com áudio desconhecido para processamento e preserva a foto',async()=>{
 const h=harness(),image=item(93),video={id:'unknown-hls-audio',url:'https://cdn.test/unknown.m3u8',kind:'video',format:'hls',
  available:true,width:720,height:1280,quality:'0'};
 h.chrome.runtime.sendMessage=async message=>message.action==='inspect-stream'
  ?{qualities:[{id:'0',width:720,height:1280}],expectedAudio:undefined}:{ok:true};
 const result=await h.request('enqueue',{items:[image,video],skip:false},panelSender);
 assert.equal(result.ok,true);assert.equal(result.count,2);assert.equal(result.rejected.length,0);
 const state=await h.request('status');assert.deepEqual(state.job.items.map(entry=>entry.id),[image.id,video.id]);
 assert.equal(state.job.items[1].expectedAudio,undefined,'o processador inspeciona as faixas do HLS antes de publicar');
 assert.equal(h.entries.size,1,'a foto continua sendo baixada enquanto o vídeo processado fica na fila');
});
test('revalida vínculo do player com IDs de frame/documento e página atual',async()=>{
 const h=harness(),frameId=4,documentId='player-doc',rawSource='blob:https://social.example/current-video';
 const response={url:'https://cdn.example/video.m3u8?signature=opaque',status:200,mime:'application/vnd.apple.mpegurl',
  frameId,documentId,at:Date.now(),page:'https://social.example/post/123'};
 const player={association:'player',player:'player-one',kind:'video',active:true,rawSource,frameId,documentId,protected:false};
 const sourceProof=h.context.ObservedMedia.bindUniqueTemporaryPlayer(response,[response],[player]);
 assert.ok(sourceProof);
 h.session['detect:44']=[response];h.context.location={href:response.page};
 h.context.MediaWebDetector={scan:()=>({items:[{...player}]}),metadataTemporary:()=>({width:1280,height:720,expectedAudio:true})};
 h.chrome.scripting.executeScript=async options=>{
  if(options.files)return [{frameId,documentId}];
  return [{frameId,documentId,result:options.func(...options.args)}];
 };
 const req={tabId:44,frameId,documentId,player:'player-one',rawSource,url:response.url,sourceProof};
 const confirmed=await h.request('player-source-confirm',req,panelSender);
 assert.equal(confirmed.ok,true);assert.equal(confirmed.width,1280);assert.equal(confirmed.expectedAudio,true);
 h.context.location={href:'https://social.example/post/456'};
 const stale=await h.request('player-source-confirm',req,panelSender);
 assert.match(stale.error,/vínculo entre o player e a fonte/);
 h.context.location={href:response.page};
 h.context.MediaWebDetector={scan:()=>({items:[{...player,site:'x.com',postUrl:'https://social.example/post/456',postIdentity:'x:456'}]}),
  metadataTemporary:()=>({width:1280,height:720,expectedAudio:true})};
 const swappedPost=await h.request('player-source-confirm',req,panelSender);
 assert.match(swappedPost.error,/vínculo entre o player e a fonte/);
 h.context.MediaWebDetector={scan:()=>({items:[{...player}]}),metadataTemporary:()=>({width:1280,height:720,expectedAudio:true})};
 h.chrome.runtime.sendMessage=async message=>{
  if(message.action==='inspect-stream'){
   h.context.location={href:'https://social.example/post/456'};
   return{qualities:[{id:'720p',width:1280,height:720,expectedAudio:true}],expectedAudio:true};
  }
  return{ok:true};
 };
 const mixed=await h.request('enqueue',{tabId:44,items:[item(94),{id:'stale-player-video',url:response.url,kind:'video',
  format:'hls',available:true,width:1280,height:720,expectedAudio:true,quality:'720p',association:'player-source',frameId,documentId,
  player:'player-one',rawSource,sourceProof}],skip:false},panelSender);
 assert.equal(mixed.ok,true);assert.equal(mixed.count,1);assert.equal(mixed.rejected.length,1);
 assert.match(mixed.rejected[0].reason,/vínculo entre o player e a fonte/);
 assert.deepEqual((await h.request('status')).job.items.map(entry=>entry.id),['id94']);
 h.context.location={href:response.page};h.session['detect:44']=[{...response,at:Date.now()-6*60*1000}];
 const expired=await h.request('player-source-confirm',req,panelSender);
 assert.match(expired.error,/resposta de mídia expirou/);
});
test('revalida o post depois que a leitura do destino persistente retorna',async()=>{
 const h=harness(),frameId=7,documentId='destination-race-doc',rawSource='blob:https://x.com/destination-race';
 const page='https://x.com/alice/status/123',response={url:'https://video.twimg.com/movie.mp4',status:200,mime:'video/mp4',
  frameId,documentId,at:Date.now(),page};
 const player={association:'player',player:'x-player',kind:'video',active:true,rawSource,frameId,documentId,site:'x.com',
  postUrl:page,postIdentity:'x:123',slideIdentity:'media:1',protected:false};
 const sourceProof=h.context.ObservedMedia.bindUniqueTemporaryPlayer(response,[response],[player]);assert.ok(sourceProof);
 h.session['detect:49']=[response];h.context.location={href:page};
 h.context.MediaWebDetector={scan:()=>({items:[{...player}]}),metadataTemporary:()=>({width:1280,height:720,expectedAudio:true})};
 h.chrome.scripting.executeScript=async options=>options.files?[{frameId,documentId}]:
  [{frameId,documentId,result:options.func(...options.args)}];
 h.db.downloadDestination={mode:'folder',token:'persistent-test-folder',folder:'/Users/test/Chosen'};
 const originalGet=h.chrome.storage.local.get;
 let destinationReady,releaseDestination;
 const destinationWaiting=new Promise(resolve=>{destinationReady=resolve;});
 const destinationGate=new Promise(resolve=>{releaseDestination=resolve;});
 h.chrome.storage.local.get=async keys=>{
  if(Array.isArray(keys)&&keys.includes('downloadDestination')){destinationReady();await destinationGate;}
  return originalGet(keys);
 };
 const video={id:'stale-after-destination',url:response.url,kind:'video',format:'direct',available:true,width:1280,height:720,
  expectedAudio:true,association:'player-source',frameId,documentId,player:'x-player',rawSource,sourceProof,mp4Direct:true};
 const pending=h.request('enqueue',{tabId:49,items:[item(95),video],skip:false},panelSender);
 await destinationWaiting;
 h.context.location={href:'https://x.com/alice/status/456'};
 releaseDestination();
 const result=await pending;
 assert.equal(result.ok,true);assert.equal(result.count,1);assert.equal(result.rejected.length,1);
 assert.match(result.rejected[0].reason,/vínculo entre o player e a fonte/);
 assert.deepEqual((await h.request('status')).job.items.map(entry=>entry.id),['id95']);
});
test('não associa vídeo de iframe externo a uma publicação social sem prova do vínculo pai',async()=>{
 const h=harness(),frameId=5,documentId='redgifs-frame',rawSource='blob:https://redgifs.com/player';
 const response={url:'https://redgifs.com/hls/master.m3u8',status:200,mime:'application/vnd.apple.mpegurl',
  frameId,documentId,at:Date.now(),page:'https://www.redgifs.com/ifr/example'};
 const player={association:'player',player:'redgifs-player',kind:'video',active:true,rawSource,frameId,documentId,site:'redgifs.com'};
 const sourceProof=h.context.ObservedMedia.bindUniqueTemporaryPlayer(response,[response],[player]);assert.ok(sourceProof);
 h.chrome.tabs.get=async()=>({url:'https://www.reddit.com/r/example/comments/abc123/post/'});
 h.session['detect:47']=[response];h.context.location={href:response.page};
 h.context.MediaWebDetector={scan:()=>({items:[player]}),metadataTemporary:()=>({width:854,height:480,expectedAudio:true})};
 h.chrome.scripting.executeScript=async options=>options.files?[{frameId,documentId}]:
  [{frameId,documentId,result:options.func(...options.args)}];
 const result=await h.request('player-source-confirm',{tabId:47,frameId,documentId,player:'redgifs-player',rawSource,
  url:response.url,sourceProof},panelSender);
 assert.match(result.error,/vincular este iframe à publicação social/);
});
test('associa iframe RedGIFs ao post Reddit quando o frame é filho direto e a URL é única',async()=>{
 const h=harness(),frameId=9,documentId='redgifs-direct-child',rawSource='blob:https://redgifs.com/player';
 const parentUrl='https://www.reddit.com/r/example/comments/abc123/post/',childUrl='https://www.redgifs.com/ifr/example';
 const response={url:'https://redgifs.com/hls/master.m3u8',status:200,mime:'application/vnd.apple.mpegurl',
  frameId,documentId,at:Date.now(),page:childUrl};
 const player={association:'player',player:'redgifs-player',kind:'video',active:true,rawSource,frameId,documentId,site:'redgifs.com'};
 const parentContext={parentSite:'reddit.com',parentPostUrl:parentUrl,parentPost:'abc123',parentPostIdentity:'reddit:abc123',
  parentSlideIdentity:'media:1',parentFrameId:0,parentDocumentId:'reddit-top'};
 const sourceProof=h.context.ObservedMedia.bindUniqueTemporaryPlayer(response,[response],[{...player,...parentContext}]);assert.ok(sourceProof);
 h.chrome.tabs.get=async()=>({url:parentUrl});h.session['detect:50']=[response];h.context.location={href:childUrl};
 h.context.MediaWebDetector={scan:()=>({items:[player]}),metadataTemporary:()=>({width:854,height:480,expectedAudio:true})};
 const embeds=[{src:childUrl,site:'www.reddit.com',postUrl:parentUrl,post:'abc123',postIdentity:'reddit:abc123',slideIdentity:'media:1'}];
 let child={frameUrl:childUrl,directChildOfTop:true};
 const execute=async options=>{
  if(options.target.allFrames&&options.func)return[
   {frameId:0,documentId:'reddit-top',result:{frameUrl:parentUrl,embeds}},
   {frameId,documentId,result:child}
  ];
  if(options.files)return[{frameId,documentId}];
  return[{frameId,documentId,result:options.func(...options.args)}];
 };
 h.chrome.scripting.executeScript=execute;
 const req={tabId:50,frameId,documentId,player:'redgifs-player',rawSource,url:response.url,sourceProof};
 const accepted=await h.request('player-source-confirm',req,panelSender);
 assert.equal(accepted.ok,true,accepted.error);assert.equal(accepted.width,854);
 child={...child,directChildOfTop:false};
 const nested=await h.request('player-source-confirm',req,panelSender);
 assert.match(nested.error,/vincular este iframe à publicação social/);
 child={...child,directChildOfTop:true};embeds.push({...embeds[0],postUrl:'https://www.reddit.com/r/other/comments/xyz789/other/',postIdentity:'reddit:xyz789'});
 const duplicated=await h.request('player-source-confirm',req,panelSender);
 assert.match(duplicated.error,/vincular este iframe à publicação social/);
});
test('rejeita um player reutilizado quando a identidade do slide muda no mesmo post',async()=>{
 const h=harness(),frameId=6,documentId='carousel-player-doc',rawSource='blob:https://x.com/reused-player';
 const response={url:'https://video.twimg.com/ext_tw_video/123/master.m3u8',status:200,mime:'application/vnd.apple.mpegurl',
  frameId,documentId,at:Date.now(),page:'https://x.com/alice/status/123'};
 let player={association:'player',player:'carousel-player',kind:'video',active:true,rawSource,frameId,documentId,site:'x.com',
  postUrl:'https://x.com/alice/status/123',postIdentity:'x:123',slideIdentity:'slide:1/4',protected:false};
 const sourceProof=h.context.ObservedMedia.bindUniqueTemporaryPlayer(response,[response],[player]);assert.ok(sourceProof);
 h.session['detect:48']=[response];h.context.location={href:response.page};
 h.context.MediaWebDetector={scan:()=>({items:[{...player}]}),metadataTemporary:()=>({width:1280,height:720,expectedAudio:true})};
 h.chrome.scripting.executeScript=async options=>options.files?[{frameId,documentId}]:
  [{frameId,documentId,result:options.func(...options.args)}];
 const req={tabId:48,frameId,documentId,player:'carousel-player',rawSource,url:response.url,sourceProof};
 const valid=await h.request('player-source-confirm',req,panelSender);assert.equal(valid.ok,true);
 player={...player,slideIdentity:'slide:2/4'};
 const changed=await h.request('player-source-confirm',req,panelSender);
 assert.match(changed.error,/vínculo entre o player e a fonte/);
});
test('combina a faixa de áudio do manifesto com o player sem perder certeza',async()=>{
 async function run(manifestAudio,playerAudio){
  const h=harness(),frameId=2,documentId='x-player-doc',rawSource='blob:https://x.com/player-media';
  const response={url:'https://video.twimg.com/ext_tw_video/123/master.m3u8',status:200,mime:'application/vnd.apple.mpegurl',
   frameId,documentId,at:Date.now(),page:'https://x.com/alice/status/123'};
  const player={association:'player',player:'x-player',kind:'video',active:true,rawSource,frameId,documentId,site:'x.com',
   postUrl:'https://x.com/alice/status/123',postIdentity:'x:123',slideIdentity:'slide:1/4',protected:false};
  const sourceProof=h.context.ObservedMedia.bindUniqueTemporaryPlayer(response,[response],[player]);assert.ok(sourceProof);
  h.session['detect:45']=[response];h.context.location={href:response.page};
  h.context.MediaWebDetector={scan:()=>({items:[{...player}]}),metadataTemporary:()=>({width:1280,height:720,expectedAudio:playerAudio})};
  h.chrome.scripting.executeScript=async options=>options.files?[{frameId,documentId}]:
   [{frameId,documentId,result:options.func(...options.args)}];
  h.chrome.runtime.sendMessage=async message=>message.action==='inspect-stream'
   ?{qualities:[{id:'720p',width:1280,height:720,expectedAudio:manifestAudio}],expectedAudio:manifestAudio}:{ok:true};
  const result=await h.request('enqueue',{tabId:45,items:[{id:'x-hls-player',url:response.url,kind:'video',format:'hls',
   available:true,width:1280,height:720,expectedAudio:manifestAudio,quality:'720p',association:'player-source',frameId,documentId,
   player:'x-player',rawSource,sourceProof}]},panelSender);
  return {h,result};
 }
 const accepted=await run(true,null);assert.equal(accepted.result.ok,true);assert.equal(accepted.result.count,1);
 const conflict=await run(true,false);assert.equal(conflict.result.ok,undefined);assert.match(conflict.result.error,/áudio do manifesto e do player está em conflito/);
 const unknown=await run(undefined,null);assert.equal(unknown.result.ok,true);assert.equal(unknown.result.count,1);
 const state=await unknown.h.request('status');assert.equal(state.job.current.item.expectedAudio,undefined);
});
test('usa o processador para validar a saída compatível em MP4 direto',async()=>{
 const h=harness(),messages=[];
 h.chrome.runtime.sendMessage=async message=>{messages.push(message);return{ok:true};};
 const video={id:'compatible-mp4',url:'https://cdn.test/movie.mp4',kind:'video',format:'direct',
  available:true,mp4Direct:true,expectedAudio:true,width:1280,height:720};
 const result=await h.request('download',{items:[video],outputFormat:'compatible'});
 assert.equal(result.ok,true);assert.equal(messages.some(message=>message.action==='start'),true);
 assert.equal((await h.request('status')).job.current.direct,undefined);
 assert.equal(h.entries.size,0,'não deve salvar MP4 cru antes de verificar codecs');
});
test('varredura lenta de quadros mantém a fila e o status disponíveis', async () => {
  const h=harness();
  let finishScan;
  h.chrome.scripting.executeScript=()=>new Promise(resolve=>{finishScan=resolve;});
  const sender={url:'chrome-extension://teste/panel.html'};
  h.request('player-scan',{tabId:1},sender);
  await new Promise(resolve=>setTimeout(resolve,0));
  const video={...item(1,'https://cdn.test/movie.mp4'),kind:'video',format:'direct',output:'original',mp4Direct:true,expectedAudio:true,width:1280,height:720};
  const result=await Promise.race([
    h.request('download',{items:[video]}),
    new Promise(resolve=>setTimeout(()=>resolve({error:'fila bloqueada'}),100))
  ]);
  assert.equal(result.ok,true);
  const status=await h.request('status',{},sender);
  assert.equal(status.job.current.direct,true);
  h.chrome.scripting.executeScript=async()=>[];
  finishScan([]);
});
test('falhas são registradas e cancelamento interrompe a fila', async () => {
  const h=harness(); await h.request('download',{items:[item(1,'https://cdn.test/falha'),item(2),item(3)]});
  let s=await h.request('status'); assert.equal(s.job.failed,1); assert.equal(s.job.current.id,1); assert.match(s.job.errors[0],/falha simulada/);
  await h.request('cancel',{},panelSender); s=await h.request('status'); assert.equal(s.job.status,'cancelled'); assert.equal(s.job.cancelledByUser,true); assert.equal(s.job.done,0); assert.equal(s.job.items.length,0); assert.equal(h.entries.get(1).state,'interrupted');
});
test('baixa apenas mídias, inclusive ao retomar uma fila anterior com link', async () => {
  const h=harness();
  const postUrl='https://www.instagram.com/p/ABC/';
  const image={...item(1),site:'instagram.com',page:'alice',post:'ABC',postUrl};
  const link={id:'link',url:postUrl,kind:'link',available:true};
  await h.request('download',{items:[image,link]});
  assert.equal(h.db.job.total,1);
  assert.equal(h.entries.get(1).opt.filename,'Media Collector/Instagram/alice-foto-ABC.jpg');
  await h.request('pause');
  h.db.job.items.push(link,item(2));h.db.job.total=3;
  await h.changed(1,'complete');
  await h.request('pause');
  assert.match(h.entries.get(2).opt.filename,/^Media Collector\/Web geral\/teste-foto-[a-f0-9]{8}\.jpg$/);
  await h.changed(2,'complete');
  assert.equal(h.db.job.total,2);
  assert.equal(h.db.job.done,2);
  assert.equal(h.entries.size,2);
});

test('recuperação registra a transferência perdida e continua a fila', async () => {
  const h=harness();
  const video={...item(1,'https://cdn.test/video.mp4'),kind:'video',format:'direct',output:'original',mp4Direct:true,expectedAudio:true,width:1280,height:720};
  await h.request('download',{items:[video,item(2)]});
  h.entries.delete(1);
  await h.startup();
  const state=await h.request('status');
  assert.equal(state.transfers[transferKey(video.url,'original')].state,'failed');
  assert.equal(state.job.failed,1);
  assert.equal(state.job.current.item.id,'id2');
});

test('recuperação respeita a pausa e libera o cartão de uma conversão perdida', async () => {
  const h=harness();
  const video={...item(1,'https://cdn.test/stream.m3u8'),kind:'video',output:'mp4',expectedAudio:true,width:1280,height:720};
  h.db.job={status:'paused',items:[video,item(2)],next:1,total:2,failed:0,done:0,
    errors:[],current:{item:video,token:'conversão-interrompida'}};
  await h.startup();
  const state=await h.request('status');
  assert.equal(state.transfers[transferKey(video.url)].state,'failed');
  assert.equal(state.job.status,'paused');
  assert.equal(state.job.current,null);
  assert.equal(h.entries.size,0);
});

test('somente a resposta MP4 do documento e quadro do player confirma o arquivo direto', async () => {
  const h=harness();
  const url='https://cdn.test/media';
  const sender={url:'chrome-extension://teste/panel.html'};
  const req={tabId:10,documentId:'atual',url,player:'player'};
  h.chrome.scripting.executeScript=async()=>[
    {frameId:2,documentId:'atual',result:{valid:true,mp4:false}}
  ];
  const response={url,tabId:10,frameId:2,statusCode:206,
    responseHeaders:[{name:'Content-Type',value:'video/mp4; charset=binary'}]};
  h.headers({...response,documentId:'anterior'});
  await h.request('status');
  assert.equal((await h.request('player-confirm',req,sender)).mp4,false);
  h.headers({...response,documentId:'atual'});
  await h.request('status');
  assert.equal((await h.request('player-confirm',req,sender)).mp4,true);
});

test('uma gravação pode ser retomada sem baixar novamente o vídeo', async () => {
  const h=harness();
  h.db.downloadDestination={mode:'folder',token:'documents',folder:'/Documents/Media Collector/Mídias'};
  const video={...item(1,'https://cdn.test/video.mp4'),kind:'video',format:'direct',output:'original',mp4Direct:true,expectedAudio:true,width:1280,height:720};
  let attempts=0;
  h.chrome.runtime.sendNativeMessage=async (host,message)=>{
    assert.equal(host,'com.media_collector.processor');
    if(message.action==='destination-get')
      return {event:'done',destination:'documents',folder:'/Documents/Media Collector/Mídias'};
    assert.equal(message.action,'publish-download');
    assert.equal(message.kind,'video');
    assert.equal(message.category,'Web geral');
    assert.equal(message.destination,'documents');
    assert(message.source.includes(message.id));
    attempts++;
    return attempts===1?{event:'error',error:'Falha ao publicar https://cdn.test/video.mp4?signature=segredo',retryable:true}
      :{event:'done',filename:'/Documents/Media Collector/Mídias/Web geral/'+message.filename};
  };
  await h.request('download',{items:[video]});
  const entry=h.entries.get(1);
  assert.match(entry.opt.filename,/^Media Collector Temporarios\/[a-f0-9-]+\/teste-video-/);
  Object.assign(entry,{filename:'/Downloads/'+entry.opt.filename,byExtensionId:'teste',mime:'video/mp4'});
  await h.changed(1,'complete');
  let s=await h.request('status');
  const key=transferKey(video.url,'original');
  assert.equal(s.job.done,0);
  assert.equal(s.transfers[key].state,'failed');
  assert(!JSON.stringify(h.db.pendingPublications).includes('signature=segredo'));
  assert(!JSON.stringify(h.db.job.errors).includes('signature=segredo'));
  const publicationId=s.transfers[key].publicationId;
  const legacyError='Falha ao publicar https://cdn.test/video.mp4?signature=legada';
  h.db.pendingPublications[publicationId].queueError=legacyError;
  h.db.job.errors=[legacyError];
  const sendNativeMessage=h.chrome.runtime.sendNativeMessage;
  h.chrome.runtime.sendNativeMessage=async(host,message)=>{
    if(message.action==='publish-download'&&attempts===1){
      assert(!JSON.stringify(h.db.pendingPublications).includes('signature=legada'));
      assert(!JSON.stringify(h.db.job.errors).includes('signature=legada'));
    }
    return sendNativeMessage(host,message);
  };
  const result=await h.request('destination-retry',{id:publicationId},{url:'chrome-extension://teste/panel.html'});
  assert(result.filename);
  s=await h.request('status');
  assert.equal(s.job.done,1);
  assert.equal(s.transfers[key].state,'saved');
  assert.equal(s.transfers[key].filename,result.filename);
  assert.deepEqual(s.job.errors,[]);
  assert.equal(h.entries.size,1);
});

test('download direto rejeita HTML e arquivo com tamanho diferente do confirmado', async () => {
  for(const response of [{mime:'text/html',fileSize:102},{mime:'video/mp4',fileSize:51},{mime:'video/mp4',fileSize:102}]){
    const h=harness();
    const video={...item(1,'https://cdn.test/video.mp4'),kind:'video',format:'direct',output:'original',mp4Direct:true,expectedBytes:100,expectedAudio:true,width:1280,height:720};
    await h.request('download',{items:[video],outputFormat:'original'});
    Object.assign(h.entries.get(1),response);
    await h.changed(1,'complete');
    const state=await h.request('status');
    assert.equal(state.job.done,0);
    assert.equal(state.transfers[transferKey(video.url,'original')].state,'failed');
  }
});

test('download direto de áudio aceita audio/mpeg e preserva o nome MP3',async()=>{
 const h=harness();
 const audio={...item(1,'https://cdn.test/faixa.mp3?token=temporario'),kind:'audio',format:'direct',mime:'audio/mpeg',expectedBytes:64};
 await h.request('download',{items:[audio],outputFormat:'audio-original',destination:{mode:'browser'}},panelSender);
 const entry=h.entries.get(1);
 assert.match(entry.opt.filename,/\.mp3$/);
 Object.assign(entry,{filename:'/Downloads/'+entry.opt.filename,byExtensionId:'teste',mime:'audio/mpeg',fileSize:64,bytesReceived:64});
 await h.changed(1,'complete');
 const state=await h.request('status');
 assert.equal(state.job.done,1);
 assert.equal(state.job.failed,0);
 assert.equal(state.transfers[transferKey(audio.url,'audio-original')].state,'saved');
});

function nativeStreamFixture(h,options={}){
 const sent=[], listeners=new Set(),disconnect=new Set();let count=0;
 const port={onMessage:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)},onDisconnect:{addListener:f=>disconnect.add(f),removeListener:f=>disconnect.delete(f)},disconnect(){},postMessage(m){
  sent.push(m);if(m.action==='stream-cancel')return;
  if(options.onMessage)options.onMessage(m);
  let reply;if(m.action==='stream-start')reply={event:'stream-ready',offset:0};else if(m.action==='stream-append'){count+=Buffer.from(m.data,'base64').length;reply={event:'stream-ack',offset:count};}else reply={event:'done',filename:'/Documents/Media Collector/Mídias/X.com/video.mp4'};
  if(!options.hold?.(m))queueMicrotask(()=>listeners.forEach(f=>f({id:m.id,...reply})));
 }};
 h.chrome.runtime.connectNative=()=>port;return {port,sent,reply(message){listeners.forEach(f=>f(message));}};
}
async function until(check){for(let i=0;i<100;i++){if(await check())return;await new Promise(r=>setTimeout(r,1));}throw Error('Operação não terminou');}
function xVideo(){return {...item(1,'https://video.twimg.com/x.mp4'),site:'x.com',kind:'video',format:'direct',output:'original',mp4Direct:true,expectedBytes:4,expectedAudio:true,width:1280,height:720};}
const folderRequest={destination:{mode:'folder',token:'documents'}};
const panelSender={url:'chrome-extension://teste/panel.html'};
test('stream de áudio direto envia tipo e extensão de origem ao auxiliar',async()=>{
 const h=harness(),native=nativeStreamFixture(h);
 const audio={...item(1,'https://cdn.test/faixa.mp3'),site:'news.example',kind:'audio',format:'direct',expectedBytes:4};
 h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'audio/mpeg','content-length':'4'}});
 await h.request('download',{items:[audio],outputFormat:'audio-original',...folderRequest},panelSender);
 await until(()=>native.sent.some(message=>message.action==='stream-start'));
 const start=native.sent.find(message=>message.action==='stream-start');
 assert.equal(start.kind,'audio');
 assert.match(start.filename,/\.mp3$/);
 await until(async()=>((await h.request('status')).job.status==='finished'));
 assert.equal((await h.request('status')).job.done,1);
});
function processedJob(){
 const media={...xVideo(),format:'hls',output:'mp4',destination:{mode:'folder',token:'documents'},expectedBytes:99};
 return {status:'running',items:[media],next:1,done:0,failed:0,errors:[],current:{item:media,index:0,token:'processador',stageId:'12345678-1234-1234-1234-123456789abc'},total:1};
}
test('vídeo processado é transmitido ao destino nativo e libera o blob após confirmar',async()=>{
 const h=harness(),native=nativeStreamFixture(h),messages=[];h.db.job=processedJob();h.chrome.runtime.sendMessage=async msg=>{messages.push(msg);return {ok:true};};
 h.context.fetch=async url=>{assert.equal(url,'blob:chrome-extension://teste/processado');return new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4','content-length':'4'}});};
 const inspection={duration:3,video:true,audio:true,audioExpected:'present'};
 await h.request('stream-ready',{token:'processador',blobUrl:'blob:chrome-extension://teste/processado',extension:'mp4',inspection});
 await until(async()=>((await h.request('status')).job.status==='finished'));
 const s=await h.request('status'),start=native.sent.find(m=>m.action==='stream-start');
 assert.equal(s.job.done,1);assert.equal(h.entries.size,0);assert.equal(start.expectedBytes,4);assert.equal(start.expectedAudio,true);assert.deepEqual(s.job.lastInspection,inspection);assert(messages.some(m=>m.action==='release'));
});
test('blob processado aguarda escolha explícita se fetch falhar antes do início nativo',async()=>{
 const h=harness(),native=nativeStreamFixture(h);h.db.job=processedJob();h.chrome.runtime.sendMessage=async()=>({ok:true});h.context.fetch=async()=>{throw Error('blob indisponível');};
 await h.request('stream-ready',{token:'processador',blobUrl:'blob:chrome-extension://teste/processado',extension:'mp4',inspection:{duration:3,video:true,audio:true}});
 await until(async()=>{const state=await h.request('status');return state.job?.current?.awaitingBrowserFallback===true;});
 assert.equal(h.entries.size,0);assert.equal(native.sent.length,0);
 await h.request('browser-save-as-confirm',{},panelSender);assert.equal(h.entries.size,1);assert.equal(h.entries.get(1).opt.url,'blob:chrome-extension://teste/processado');assert.equal(h.entries.get(1).opt.saveAs,true);
});
test('saída somente de áudio valida faixa de áudio no auxiliar',async()=>{
 const h=harness(),native=nativeStreamFixture(h);h.db.job=processedJob();h.chrome.runtime.sendMessage=async()=>({ok:true});h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'audio/mpeg'}});
 await h.request('stream-ready',{token:'processador',blobUrl:'blob:chrome-extension://teste/audio',extension:'mp3',inspection:{duration:3,video:false,audio:true}});
 await until(async()=>((await h.request('status')).job.status==='finished'));const start=native.sent.find(m=>m.action==='stream-start');assert.equal(start.kind,'audio');assert.equal(start.expectedAudio,true);assert.equal((await h.request('status')).job.done,1);
});
test('pausa e retoma enquanto envia blob processado',async()=>{
 const h=harness(),native=nativeStreamFixture(h,{hold:m=>m.action==='stream-append'});h.db.job=processedJob();h.chrome.runtime.sendMessage=async()=>({ok:true});h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4'}});
 await h.request('stream-ready',{token:'processador',blobUrl:'blob:chrome-extension://teste/video',extension:'mp4',inspection:{duration:3,video:true,audio:true}});
 await until(()=>native.sent.some(m=>m.action==='stream-append'));await h.request('pause');const chunk=native.sent.find(m=>m.action==='stream-append');native.reply({id:chunk.id,event:'stream-ack',offset:4});await new Promise(r=>setTimeout(r,5));assert(!native.sent.some(m=>m.action==='stream-finish'));await h.request('pause');await until(async()=>((await h.request('status')).job.status==='finished'));assert.equal((await h.request('status')).job.done,1);
});
test('cancelar envio de blob revoga o processador sem finalizar arquivo',async()=>{
 const h=harness(),native=nativeStreamFixture(h,{hold:m=>m.action==='stream-append'}),messages=[];h.db.job=processedJob();h.chrome.runtime.sendMessage=async msg=>{messages.push(msg);return {ok:true};};
 h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4'}});
 await h.request('stream-ready',{token:'processador',blobUrl:'blob:chrome-extension://teste/processado',extension:'mp4',inspection:{duration:3,video:true,audio:true}});
 await until(()=>native.sent.some(m=>m.action==='stream-append'));await h.request('cancel',{},panelSender);await until(()=>native.sent.some(m=>m.action==='stream-cancel'));
 const state=await h.request('status');assert.equal(state.job.status,'cancelled');assert.equal(state.job.cancelledByUser,true);assert(messages.some(m=>m.action==='release'));assert(!native.sent.some(m=>m.action==='stream-finish'));
});
test('mse-abort durante envio de blob cancela o auxiliar e libera o processador',async()=>{
 const h=harness(),native=nativeStreamFixture(h,{hold:m=>m.action==='stream-append'}),messages=[];h.db.job=processedJob();h.chrome.runtime.sendMessage=async msg=>{messages.push(msg);return {ok:true};};
 h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4'}});
 await h.request('stream-ready',{token:'processador',blobUrl:'blob:chrome-extension://teste/video',extension:'mp4',inspection:{duration:3,video:true,audio:true}});
 await until(()=>native.sent.some(m=>m.action==='stream-append'));await h.request('mse-abort',{token:'processador'});await until(()=>native.sent.some(m=>m.action==='stream-cancel'));
 const state=await h.request('status');assert.equal(state.job.status,'cancelled');assert.equal(state.job.cancelledByUser,undefined,'mse-abort por falha interna não deve parecer cancelamento explícito');assert(messages.some(m=>m.action==='release'));assert(!native.sent.some(m=>m.action==='stream-finish'));
});
test('mse-abort não confirma cancelamento enquanto auxiliar publica arquivo',async()=>{
 const h=harness(),native=nativeStreamFixture(h,{hold:m=>m.action==='stream-finish'});h.db.job=processedJob();h.chrome.runtime.sendMessage=async()=>({ok:true});
 h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4'}});
 await h.request('stream-ready',{token:'processador',blobUrl:'blob:chrome-extension://teste/video',extension:'mp4',inspection:{duration:3,video:true,audio:true}});
 await until(()=>native.sent.some(m=>m.action==='stream-finish'));const reply=await h.request('mse-abort',{token:'processador'});
 assert.match(reply.error,/aguarde/i);assert.equal((await h.request('status')).job.status,'running');
 const finish=native.sent.find(m=>m.action==='stream-finish');native.reply({id:finish.id,event:'done',filename:'/Documents/Media Collector/Mídias/X.com/video.mp4'});
 await until(async()=>((await h.request('status')).job.status==='finished'));assert.equal((await h.request('status')).job.done,1);
});
test('MP4 do X vai ao destino nativo sem criar arquivo em Downloads',async()=>{
 const h=harness(),native=nativeStreamFixture(h);h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4','content-length':'4'}});
 await h.request('download',{items:[xVideo()],...folderRequest},panelSender);
 await until(async()=>((await h.request('status')).job.status==='finished'));
 const s=await h.request('status');assert.equal(s.job.done,1);assert.equal(s.job.failed,0);assert.equal(h.entries.size,0);assert(native.sent.some(m=>m.action==='stream-finish'));assert.match(s.job.lastSavedPath,/X\.com/);
});
test('MP4 direto da web geral usa destino nativo sem criar download do navegador',async()=>{
 const h=harness(),native=nativeStreamFixture(h);h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4','content-length':'4'}});
 const media={...xVideo(),url:'https://media.example/video.mp4',site:'Web geral'};
 await h.request('download',{items:[media],...folderRequest},panelSender);
 await until(async()=>((await h.request('status')).job.status==='finished'));
 const start=native.sent.find(m=>m.action==='stream-start'),s=await h.request('status');
 assert.equal(s.job.done,1);assert.equal(h.entries.size,0);assert.equal(start.category,'Web geral');assert.equal(start.kind,'video');
});
test('imagem gravada no destino nativo usa extensão confirmada pelo Content-Type',async()=>{
 const h=harness(),native=nativeStreamFixture(h);
 const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00]);
 h.context.fetch=async()=>new Response(png,{headers:{'content-type':'image/png','content-length':String(png.length)}});
 await h.request('download',{items:[item(77,'https://media.example/image.jpg')],...folderRequest},panelSender);
 await until(async()=>((await h.request('status')).job.status==='finished'));
 const start=native.sent.find(m=>m.action==='stream-start');
 assert.equal(start.kind,'image');assert.equal(start.filename.endsWith('.png'),true);assert.equal(h.entries.size,0);
});
test('falha de fetch antes de iniciar auxiliar aguarda escolha explícita',async()=>{
 const h=harness(),native=nativeStreamFixture(h);h.context.fetch=async()=>{throw Error('network');};
 await h.request('download',{items:[xVideo()],...folderRequest},panelSender);
 await until(async()=>{const state=await h.request('status');return state.job?.current?.awaitingBrowserFallback===true;});
 assert.equal(native.sent.length,0);assert.equal(h.entries.size,0);
 await h.request('browser-save-as-confirm',{},panelSender);
 assert.equal(h.entries.size,1);assert.equal(h.entries.get(1).opt.saveAs,true);assert.doesNotMatch(h.entries.get(1).opt.filename,/Media Collector Temporarios/);
});
test('cancelar transmissão ao auxiliar mantém fila responsiva e não finaliza arquivo',async()=>{
 const h=harness(),native=nativeStreamFixture(h,{hold:m=>m.action==='stream-append'});h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4'}});
 await h.request('download',{items:[xVideo()],...folderRequest},panelSender);
 await until(()=>native.sent.some(m=>m.action==='stream-append'));
 await h.request('cancel',{},panelSender);await until(()=>native.sent.some(m=>m.action==='stream-cancel'));const s=await h.request('status');assert.equal(s.job.status,'cancelled');assert(!native.sent.some(m=>m.action==='stream-finish'));
});
test('pausa mantém a transferência e retomar permite gravar',async()=>{
 const h=harness(),native=nativeStreamFixture(h,{hold:m=>m.action==='stream-append'});h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4'}});
 await h.request('download',{items:[xVideo()],...folderRequest},panelSender);await until(()=>native.sent.some(m=>m.action==='stream-append'));
 await h.request('pause');const chunk=native.sent.find(m=>m.action==='stream-append');native.reply({id:chunk.id,event:'stream-ack',offset:4});await new Promise(r=>setTimeout(r,5));assert(!native.sent.some(m=>m.action==='stream-finish'));assert.equal((await h.request('status')).job.status,'paused');
 await h.request('pause');await until(async()=>((await h.request('status')).job.status==='finished'));assert.equal((await h.request('status')).job.done,1);
});
test('não confirma cancelamento quando auxiliar está finalizando e pode publicar',async()=>{
 const h=harness(),native=nativeStreamFixture(h,{hold:m=>m.action==='stream-finish'});h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4'}});
 await h.request('download',{items:[xVideo()],...folderRequest},panelSender);await until(()=>native.sent.some(m=>m.action==='stream-finish'));
 const pause=await h.request('pause');assert.match(pause.error,/finalizado e validado/);const cancel=await h.request('cancel',{},panelSender);assert.match(cancel.error,/finalizado e validado/);let s=await h.request('status');assert.equal(s.job.status,'running');assert.equal(s.job.done,0);assert(!native.sent.some(m=>m.action==='stream-cancel'));
 const finish=native.sent.find(m=>m.action==='stream-finish');native.reply({id:finish.id,event:'done',filename:'/Documents/Media Collector/Mídias/X.com/video.mp4'});await until(async()=>((await h.request('status')).job.status==='finished'));s=await h.request('status');assert.equal(s.job.done,1);assert.equal(s.job.failed,0);
});
function pendingStreamJob(){const item={...xVideo(),output:'mp4',destination:{mode:'folder',token:'documents'}};return {status:'running',items:[item],next:1,done:0,failed:0,errors:[],current:{item,index:0,stageId:'12345678-1234-1234-1234-123456789abc',stream:true,phase:'Finalizando'},total:1};}
test('ao reiniciar, transferência em processamento permanece pendente e depois confirma gravação',async()=>{
 const h=harness();h.db.job=pendingStreamJob();let state='processing';h.chrome.runtime.sendNativeMessage=async (_host,msg)=>({id:msg.id,event:'stream-status',status:state,...(state==='saved'?{filename:'/Documents/X.com/video.mp4'}:{})});
 h.startup();let s=await h.request('status');assert.equal(s.job.done,0);assert.equal(s.job.current.streamPending,true);assert.match(s.job.current.phase,/Aguardando/);assert.equal(h.entries.size,0);
 state='saved';s=await h.request('status');assert.equal(s.job.status,'finished');assert.equal(s.job.done,1);assert.equal(s.job.lastSavedPath,'/Documents/X.com/video.mp4');assert.equal(h.entries.size,0);
});
test('resultado desconhecido pausa sem iniciar os próximos itens nem oferecer repetição automática',async()=>{
 const h=harness();h.db.job=pendingStreamJob();h.db.job.items.push(item(2));h.db.job.total=2;h.chrome.runtime.sendNativeMessage=async (_host,msg)=>({id:msg.id,event:'stream-status',status:'unknown'});h.startup();let s=await h.request('status');assert.equal(s.job.status,'paused');assert.equal(s.job.current.streamPending,true);assert.equal(s.job.current.awaitingBrowserFallback,undefined);assert.match(s.job.current.phase,/Verifique o destino antes de tentar novamente/);assert.equal(s.job.next,1);assert.equal(h.entries.size,0);
 const resume=await h.request('pause');assert.match(resume.error,/Verifique a pasta de destino/);s=await h.request('status');assert.equal(s.job.status,'paused');assert.equal(s.job.next,1);
 const fallback=await h.request('browser-fallback-confirm',{},panelSender);assert.match(fallback.error,/Não há um item aguardando confirmação/);assert.equal(h.entries.size,0);
 const cancel=await h.request('cancel',{},panelSender);assert.match(cancel.warning,/não confirmado/);s=await h.request('status');assert.equal(s.job.status,'cancelled');assert.equal(s.job.done,0);assert.match(s.job.errors[0],/pode já existir/);assert.equal(s.job.unresolvedStreams.length,1);assert.equal(h.entries.size,0);
});
test('auxiliar confirma interrupção terminal sem salvar nem repetir download',async()=>{
 const h=harness();h.db.job=pendingStreamJob();h.chrome.runtime.sendNativeMessage=async (_host,msg)=>({id:msg.id,event:'stream-status',status:'interrupted'});h.startup();const s=await h.request('status');assert.equal(s.job.status,'finished');assert.equal(s.job.failed,1);assert.equal(s.job.done,0);assert.equal(h.entries.size,0);
});
test('reconcilia worker reiniciado no primeiro status mesmo sem evento onStartup',async()=>{
 const h=harness();h.db.job=pendingStreamJob();h.db.job.current.streamOwner='worker-antigo';h.chrome.runtime.sendNativeMessage=async (_host,msg)=>({id:msg.id,event:'stream-status',status:'saved',filename:'/Documents/X.com/video.mp4'});
 const s=await h.request('status',{},panelSender);assert.equal(s.job.status,'finished');assert.equal(s.job.done,1);assert.equal(h.entries.size,0);
});
test('saved sem caminho permanece pendente',async()=>{
 const h=harness();h.db.job=pendingStreamJob();h.chrome.runtime.sendNativeMessage=async (_host,msg)=>({id:msg.id,event:'stream-status',status:'saved'});
 const s=await h.request('status');assert.equal(s.job.done,0);assert.equal(s.job.current.streamPending,true);assert.equal(h.entries.size,0);
});
test('download explícito sem filtro de duplicatas aceita mídia presente no histórico',async()=>{
 const h=harness(),media={...item(1,'https://pbs.twimg.com/media/test.jpg'),site:'x.com'};h.db.history={[media.id]:Date.now()};
 const response=await h.request('enqueue',{items:[media],skip:false});assert.equal(response.ok,true);assert.equal(h.entries.size,1);const state=await h.request('status');assert.equal(state.job.items[0].id,media.id);assert.ok(h.db.history[transferKey(media.id,'history')]);assert.equal(h.db.history[media.id],undefined);
});
test('fila responde ao cancelamento enquanto fetch inicial aguarda resposta',async()=>{
 const h=harness();nativeStreamFixture(h);let fetchAborted=false;
 h.context.fetch=(_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{fetchAborted=true;reject(Error('abort'));},{once:true}));
 await h.request('download',{items:[xVideo()],...folderRequest},panelSender);await new Promise(r=>setTimeout(r,0));const result=await h.request('cancel',{},panelSender);assert.equal(result.ok,true);await until(()=>fetchAborted);const s=await h.request('status');assert.equal(s.job.status,'cancelled');assert.equal(h.entries.size,0);
});
test('fetch inicial sem resposta não inicia automaticamente o download do navegador',async()=>{
 const h=harness(),native=nativeStreamFixture(h);let aborted=false;h.context.setTimeout=(fn,ms)=>setTimeout(fn,ms===10000?1:ms);h.context.fetch=(_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(Error('abort'));},{once:true}));
 await h.request('download',{items:[xVideo()],...folderRequest},panelSender);
 await until(async()=>{const state=await h.request('status');return state.job?.current?.awaitingBrowserFallback===true;});
 assert.equal(aborted,true);assert.equal(native.sent.length,0);assert.equal(h.entries.size,0);
 await h.request('browser-save-as-confirm',{},panelSender);assert.equal(h.entries.size,1);assert.equal(h.entries.get(1).opt.saveAs,true);assert.doesNotMatch(h.entries.get(1).opt.filename,/Temporarios/);
});
test('helper indisponível pausa destino persistente e só abre Save As após escolha explícita',async()=>{
 const h=harness();
 const destination={mode:'folder',token:'downloads-token',folder:'/Users/test/Downloads',isDownloads:true};
 h.db.downloadDestination=structuredClone(destination);h.chrome.runtime.connectNative=undefined;
 await h.request('download',{items:[item(1,'https://cdn.test/photo.jpg')]},panelSender);
 let state=await h.request('status');
 assert.equal(state.job.status,'paused');assert.equal(state.job.current.awaitingBrowserFallback,true);
 assert.equal(state.job.current.fallbackCanBrowser,true);assert.equal(h.entries.size,0);
 assert.deepEqual(h.db.downloadDestination,destination);
 await h.request('browser-save-as-confirm',{},panelSender);
 assert.equal(h.entries.size,1);assert.equal(h.entries.get(1).opt.saveAs,true);
 assert.deepEqual(h.db.downloadDestination,destination);
});
test('Downloads direto fica memorizado e pode ser desmarcado sem usar Save As',async()=>{
 const h=harness();
 delete h.db.downloadDestination;
 h.chrome.runtime.sendNativeMessage=async(_host,message)=>{
  if(message.action==='destination-downloads')return {id:message.id,event:'done',destination:'downloads-token',folder:'/Users/test/Downloads'};
  if(message.action==='destination-get')return {id:message.id,event:'done',destination:'documents',folder:'/Users/test/Documents/Media Collector/Mídias'};
  throw Error('Ação nativa inesperada.');
 };
 const enabled=await h.request('destination-downloads',{enabled:true},panelSender);
 assert.equal(enabled.destination.isDownloads,true);assert.equal(h.db.downloadDestination.folder,'/Users/test/Downloads');
 assert.equal(h.db.downloadDestination.token,'downloads-token');
 await h.request('destination-downloads',{enabled:false},panelSender);
 assert.equal(Object.hasOwn(h.db,'downloadDestination'),false);
});
test('auxiliar que não responde ao consultar status não bloqueia a fila indefinidamente',async()=>{
 const h=harness();h.db.job=pendingStreamJob();h.context.setTimeout=(fn,ms)=>setTimeout(fn,ms===5000?1:ms);h.chrome.runtime.sendNativeMessage=()=>new Promise(()=>{});
 const s=await h.request('status');assert.equal(s.job.current.streamPending,true);assert.match(s.job.current.phase,/não confirmado/);const cancel=await h.request('cancel',{},panelSender);assert.match(cancel.warning,/não confirmado/);assert.equal((await h.request('status')).job.status,'cancelled');assert.equal(h.entries.size,0);
});
test('auxiliar com processamento confirmado impede encerrar pendência sem confirmação',async()=>{
 const h=harness();h.db.job=pendingStreamJob();h.chrome.runtime.sendNativeMessage=async (_host,msg)=>({id:msg.id,event:'stream-status',status:'processing'});
 let s=await h.request('status');assert.equal(s.job.current.streamStatus,'processing');const cancel=await h.request('cancel',{},panelSender);assert.match(cancel.error,/aguarde/);s=await h.request('status');assert.equal(s.job.status,'running');assert.equal(s.job.done,0);assert.equal(h.entries.size,0);
});
test('reconciliação preserva diagnóstico seguro de duração inválida',async()=>{
 const h=harness();h.db.job=pendingStreamJob();h.chrome.runtime.sendNativeMessage=async (_host,msg)=>({id:msg.id,event:'stream-status',status:'failed',diagnostic:{phase:'stream-finish',type:'InvalidMedia',message:'A duração do arquivo não corresponde à origem.'}});
 const s=await h.request('status');assert.equal(s.job.failed,1);assert.equal(s.job.errors[0],'A duração do arquivo não corresponde à origem.');assert.equal(h.entries.size,0);
});
test('reconciliação não grava mensagens arbitrárias ou URLs recebidas do auxiliar',async()=>{
 const h=harness();h.db.job=pendingStreamJob();h.db.job.current.streamError='https://exemplo.test/video?signature=secret';h.chrome.runtime.sendNativeMessage=async (_host,msg)=>({id:msg.id,event:'stream-status',status:'failed',diagnostic:{message:'https://exemplo.test/video?signature=secret'}});
 const s=await h.request('status');assert.equal(s.job.errors[0],'O auxiliar informou falha na gravação.');assert(!JSON.stringify(s.job.errors).includes('signature'));
});
test('reconciliação recupera erro seguro da transferência anterior ao status',async()=>{
 const h=harness();h.db.job=pendingStreamJob();h.db.job.current.streamError='A verificação de integridade do arquivo falhou.';h.chrome.runtime.sendNativeMessage=async (_host,msg)=>({id:msg.id,event:'stream-status',status:'failed'});
 const s=await h.request('status');assert.equal(s.job.errors[0],'A verificação de integridade do arquivo falhou.');
});
test('erro real recebido no stream é preservado ao consultar status failed sem diagnóstico',async()=>{
 const h=harness(),native=nativeStreamFixture(h,{hold:m=>m.action==='stream-finish'});h.context.fetch=async()=>new Response(Buffer.from('data'),{headers:{'content-type':'video/mp4'}});
 h.chrome.runtime.sendNativeMessage=async (_host,msg)=>({id:msg.id,event:'stream-status',status:'failed'});
 await h.request('download',{items:[xVideo()],...folderRequest},panelSender);await until(()=>native.sent.some(m=>m.action==='stream-finish'));
 const finish=native.sent.find(m=>m.action==='stream-finish');native.reply({id:finish.id,event:'error',error:'A duração do arquivo não corresponde à origem.'});
 await until(async()=>((await h.request('status')).job.status==='finished'));const s=await h.request('status');assert.equal(s.job.errors[0],'A duração do arquivo não corresponde à origem.');assert.equal(s.job.failed,1);assert.equal(h.entries.size,0);
});
