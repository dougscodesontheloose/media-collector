const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const content=fs.readFileSync(path.join(root,'content.js'),'utf8');
const definition=/async function captureSocialCandidates\(message\)\{[\s\S]*?\n  \}/.exec(content)?.[0];
assert.ok(definition,'captureSocialCandidates should remain independently testable');

async function captureBatch(userCancelled){
 const captureTargets=new Map(),items=new Map(),calls=[],state={};
 for(const id of ['first','second']){
  const source=`blob:${id}`,info={postUrl:'https://www.facebook.com/douglas/posts/12345/',post:'12345',mediaPosition:id==='first'?1:2};
  const element={isConnected:true,currentSrc:source,getAttribute(name){return name==='src'?source:null;},querySelector(){return null;}};
  captureTargets.set(id,{source,info,element});items.set(id,{id,mseCapture:true});
 }
 let statusCount=0,downloadCount=0;
 const deps={socialPage:true,running:false,stopped:false,captureTargets,items,state,
  socialCaptureInfo(video){return video===captureTargets.get('first').element?captureTargets.get('first').info:captureTargets.get('second').info;},
  MediaCapture:{async download(){downloadCount++;if(downloadCount===1)throw Error('falha interna de captura');return{ok:true};}},
  MediaInline:{retry:'Mídia mudou.',errorMessage(error){return error?.message||'Falha';}},
  chrome:{runtime:{async sendMessage(message){calls.push(message);if(message.action==='status'){statusCount++;return statusCount===1?{job:null}:{job:{status:'cancelled',cancelledByUser:userCancelled}};}return{ok:true};}}}
 };
 deps.globalThis={MediaCapture:deps.MediaCapture};
 const capture=new Function('scope',`with(scope){return (${definition});}`)(deps);
 const result=await capture({ids:['first','second'],outputFormat:'mp4'});
 return {result,downloadCount,calls};
}

test('mse-abort interno sem cancelamento explícito continua com as próximas capturas',async()=>{
 const {result,downloadCount}=await captureBatch(false);
 assert.equal(downloadCount,2);
 assert.equal(result.cancelled,false);
 assert.equal(result.saved,1);
 assert.equal(result.failed.length,1);
});

test('cancelamento explícito interrompe a fila de capturas restante',async()=>{
 const {result,downloadCount}=await captureBatch(true);
 assert.equal(downloadCount,1);
 assert.equal(result.cancelled,true);
 assert.equal(result.failed.length,1);
});
