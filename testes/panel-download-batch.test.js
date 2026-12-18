const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const panel=fs.readFileSync(path.join(root,'panel.js'),'utf8');
const definition=/async function downloadMedia\(chosen,quick=false,again=false,destination\)\{[\s\S]*?\n\}/.exec(panel)?.[0];
assert.ok(definition,'downloadMedia should remain independently testable');

function capture(id){return {id,kind:'video',capture:true,frameId:1,documentId:`document-${id}`,player:`player-${id}`,source:`blob:${id}`};}
function image(id){return {id,kind:'image',url:`https://cdn.example/${id}.jpg`,available:true};}
function unknownVideo(id){return {id,kind:'video',url:`https://cdn.example/${id}.mp4`,available:true,format:'direct',mp4Direct:true,width:1280,height:720};}

async function run(chosen,{cancelAt='',failAt=''}={}){
 const calls=[];let capturing=false;
 const dependencies={
  webGeneral:false,tabId:17,currentPageKey:'current',report(){},
  requiresAudioEvidence(option){return option?.kind==='video'&&option?.format==='mse';},
  activeVideoMinimum(){return 500;},
  hasVerifiedVideoDimensions(option){return Number(option?.width)>0&&Number(option?.height)>0;},
  MediaCore:{webEligible(option,_floor,minimum){return Number(option?.width)>minimum&&Number(option?.height)>minimum;}},
  async askWorker(action,payload){
   calls.push({action,id:payload.player||payload.items?.map(item=>item.id).join(',')||''});
   if(action==='web-capture-run'){
    assert.equal(capturing,false,'captures must run sequentially');capturing=true;
    await Promise.resolve();capturing=false;
    if(payload.player===cancelAt)throw Error('Download de vídeo cancelado.');
    if(payload.player===failAt)throw Error('Falha temporária no player.');
    return {ok:true};
   }
   assert.equal(capturing,false,'direct files wait until captures finish');
   return {ok:true,count:payload.items.length,rejected:[]};
  },
  $(id){return id==='video-format'?{value:'compatible'}:id==='skip'||id==='use-native'?{checked:false}:null;},
  rejectedSummary(items){return items.map(item=>item.reason).join(' ');}
 };
 const downloadMedia=new Function('scope',`with(scope){return (${definition});}`)(dependencies);
 const result=await downloadMedia(chosen,false,false);
 return {calls,result};
}

test('múltiplas capturas MSE são processadas sequencialmente e convivem com imagem direta',async()=>{
 const outcome=await run([capture('one'),image('photo'),capture('two')]);
 assert.deepEqual(outcome.calls,[
  {action:'web-capture-run',id:'player-one'},
  {action:'web-capture-run',id:'player-two'},
  {action:'enqueue',id:'photo'}
 ],JSON.stringify(outcome));
 assert.equal(outcome.result.count,3);
 assert.deepEqual(outcome.result.rejected,[]);
});

test('vídeo direto com áudio desconhecido chega ao worker sem exigir dimensões mínimas',async()=>{
 const outcome=await run([unknownVideo('mp4')]);
 assert.deepEqual(outcome.calls,[{action:'download',id:'mp4'}]);
 assert.equal(outcome.result.count,1);
 assert.deepEqual(outcome.result.rejected,[]);
});

test('falha de uma captura MSE não descarta as outras mídias válidas',async()=>{
 const outcome=await run([capture('failed'),image('photo'),capture('valid')],{failAt:'player-failed'});
 assert.deepEqual(outcome.calls,[
  {action:'web-capture-run',id:'player-failed'},
  {action:'web-capture-run',id:'player-valid'},
  {action:'enqueue',id:'photo'}
 ]);
 assert.equal(outcome.result.count,2);
 assert.equal(outcome.result.rejected.length,1);
 assert.match(outcome.result.rejected[0].reason,/Falha temporária/);
});

test('cancelamento explícito para as próximas capturas e impede enfileirar o restante',async()=>{
 const outcome=await run([capture('saved'),capture('cancel'),image('photo'),capture('later')],{cancelAt:'player-cancel'});
 assert.deepEqual(outcome.calls,[
  {action:'web-capture-run',id:'player-saved'},
  {action:'web-capture-run',id:'player-cancel'}
 ]);
 assert.equal(outcome.result.count,1);
 assert.equal(outcome.result.rejected.length,2);
 assert.match(outcome.result.rejected[1].reason,/Lote cancelado pelo usuário/);
});
