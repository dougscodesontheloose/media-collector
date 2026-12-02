const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const panel=fs.readFileSync(path.join(root,'panel.js'),'utf8');
const definition=/async function downloadSocialAll\(\)\{[\s\S]*?\n\}/.exec(panel)?.[0];
assert.ok(definition,'downloadSocialAll should remain independently testable');

function item(id,kind,dimensions={}){
 return {id,kind,url:`https://cdn.example/${id}.${kind==='video'?'mp4':'jpg'}`,available:true,
  ...(kind==='video'?{expectedAudio:true}:{}),...dimensions};
}

async function run(site,items,captureResult={saved:0,skipped:0,failed:[]}){
 const queued=[],tabActions=[],dom={
  skip:{checked:true},'video-format':{value:'mp4'},'social-collector-status':{textContent:''}
 };
 let thresholdReady=0;
 const dependencies={
  items,socialCollector:true,
  hasVerifiedVideoDimensions(option){return Number(option?.width)>0&&Number(option?.height)>0;},
  videoQualityAllowed(option){return Number(option.width)>500&&Number(option.height)>500;},
  audioKnown(option){return option?.expectedAudio===true||option?.expectedAudio===false;},
  inspectableStream(option){return option?.kind==='video'&&['hls','dash'].includes(option.format)&&!!option.url;},
  needsVerification(option){return option?.kind==='video'&&option?.format==='mse'&&option?.expectedAudio!==true&&option?.expectedAudio!==false;},needsImageVariant(){return false;},
  $(id){return dom[id];},
  async askTab(action){tabActions.push(action);return captureResult;},
  async downloadMedia(chosen,quick){queued.push({items:chosen.map(entry=>entry.id),quick});}
 };
 const previousReady=globalThis.mediaCollectorVideoMinimumReady;
 globalThis.mediaCollectorVideoMinimumReady=async()=>{thresholdReady++;};
 try{await new Function('scope',`with(scope){return (${definition})();}`)(dependencies);}
 finally{if(previousReady===undefined)delete globalThis.mediaCollectorVideoMinimumReady;else globalThis.mediaCollectorVideoMinimumReady=previousReady;}
 return {queued,tabActions,status:dom['social-collector-status'].textContent,thresholdReady,site};
}

for(const site of ['facebook.com','linkedin.com']){
 test(`${site}: Baixar tudo enfileira itens elegíveis e relata vídeos pequenos ou sem dimensão`,async()=>{
  const result=await run(site,[
   item('photo','image'),item('small-width','video',{width:500,height:720}),
   item('small-height','video',{width:1280,height:500}),item('unknown','video'),
   item('eligible','video',{width:1280,height:720})
  ]);
  assert.deepEqual(result.queued,[{items:['photo','eligible'],quick:true}]);
  assert.deepEqual(result.tabActions,[],'Baixar tudo não deve iniciar descoberta nem captura neste cenário');
  assert.equal(result.thresholdReady,1,'o limite persistido deve estar pronto antes da filtragem');
  assert.match(result.status,/3 vídeo\(s\) pulado\(s\)/);
  assert.match(result.status,/dimensões não confirmadas ou abaixo do limite atual/);
 });

 test(`${site}: vídeo direto com áudio desconhecido pode ser inspecionado no processamento`,async()=>{
  const result=await run(site,[item('unknown-direct','video',{width:1280,height:720,expectedAudio:null,format:'direct',mp4Direct:true})]);
  assert.deepEqual(result.queued,[{items:['unknown-direct'],quick:true}]);
  assert.deepEqual(result.tabActions,[]);
  assert.match(result.status,/1 mídia\(s\) direta\(s\) enfileirada\(s\)/);
 });

 test(`${site}: Baixar tudo deixa a validação do HLS/DASH ao leitor de manifestos`,async()=>{
  const result=await run(site,[item('photo','image'),item('hls','video',{format:'hls',width:0,height:0,expectedAudio:null})]);
  assert.deepEqual(result.queued,[{items:['photo','hls'],quick:true}]);
  assert.deepEqual(result.tabActions,[]);
  assert.doesNotMatch(result.status,/vídeo\(s\) pulado\(s\)/);
 });

 test(`${site}: somente vídeos inelegíveis não rejeitam o clique nem enfileiram`,async()=>{
  const result=await run(site,[item('low','video',{width:500,height:900})]);
  assert.deepEqual(result.queued,[]);
  assert.deepEqual(result.tabActions,[]);
  assert.match(result.status,/Nenhuma mídia elegível para baixar/);
  assert.match(result.status,/1 vídeo\(s\) pulado\(s\)/);
 });

 test(`${site}: falha de captura MSE permite mídias diretas; cancelamento explícito as interrompe`,async()=>{
  const items=[item('photo','image'),item('eligible','video',{width:1280,height:720}),
   {id:'capture',kind:'video',available:true,mseCapture:true,width:1280,height:720}];
  const failed=await run(site,items,{saved:0,skipped:0,failed:[{id:'capture',error:'falha interna'}],cancelled:false});
  assert.deepEqual(failed.queued,[{items:['photo','eligible'],quick:true}]);
  assert.deepEqual(failed.tabActions,['social-capture']);
  const cancelled=await run(site,items,{saved:0,skipped:0,failed:[{id:'capture',error:'cancelado pelo usuário'}],cancelled:true});
  assert.deepEqual(cancelled.queued,[]);
  assert.deepEqual(cancelled.tabActions,['social-capture']);
 });
}
