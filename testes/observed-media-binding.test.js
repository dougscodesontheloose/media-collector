const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const context=vm.createContext({URL,Set,Map,BigInt,Number,String,JSON,RegExp});
context.globalThis=context;
vm.runInContext(fs.readFileSync(path.join(__dirname,'..','observed-media.js'),'utf8'),context);
const {bindUniqueTemporaryPlayer}=context.ObservedMedia;

function response(overrides={}){
 return {url:'https://cdn.example/media.mp4?token=private-signature',status:200,mime:'video/mp4',
  frameId:4,documentId:'doc-current',...overrides};
}

function player(overrides={}){
 return {association:'player',player:'player-ephemeral-1',kind:'video',active:true,
  rawSource:'blob:https://social.example/ephemeral-source',frameId:4,documentId:'doc-current',
  protected:false,...overrides};
}

function bind(record=response(),responses=[record],players=[player()]){
 return bindUniqueTemporaryPlayer(record,responses,players);
}

test('vincula um único player temporário ao único candidato de vídeo do mesmo contexto',()=>{
 for(const source of [
  response(),
  response({url:'https://cdn.example/playlist.m3u8',mime:'application/vnd.apple.mpegurl'}),
  response({url:'https://cdn.example/manifest.mpd',mime:'application/dash+xml'})
 ]){
  const proof=bind(source,[source],[player()]);
  assert.ok(proof);
  assert.equal(proof.association,'player-source');
  assert.equal(proof.playerId,'player-ephemeral-1');
  assert.equal(proof.documentId,source.documentId);
  assert.equal(proof.frameId,source.frameId);
  assert.equal(proof.sourceOrigin,'https://cdn.example');
  assert.equal(proof.kind,'video');
  assert.equal(proof.format,source.url.endsWith('.m3u8')?'hls':source.url.endsWith('.mpd')?'dash':'direct');
  assert.equal(typeof proof.playerSourceId,'string');
  assert.equal(typeof proof.sourceId,'string');
  assert.equal(Object.hasOwn(proof,'url'),false);
  assert.doesNotMatch(JSON.stringify(proof),/private-signature|ephemeral-source/);
 }
});

test('não vincula quando há dois players de vídeo ativos no documento e quadro',()=>{
 assert.equal(bind(undefined,undefined,[player(),player({player:'player-ephemeral-2',rawSource:'blob:https://social.example/other'})]),null);
});

test('linhas repetidas do mesmo player e da mesma fonte temporária continuam sendo um único player',()=>{
 const source=response(),samePlayer=player();
 assert.ok(bind(source,[source],[samePlayer,{...samePlayer}]));
});

test('a prova social inclui a identidade do slide e recusa carrossel sem identidade observável',()=>{
 const source=response(),social=player({site:'x.com',postUrl:'https://x.com/alice/status/123',postIdentity:'x:123',slideIdentity:'slide:2/4'});
 const proof=bind(source,[source],[social]);
 assert.equal(proof.slideIdentity,'slide:2/4');
 assert.equal(bind(source,[source],[{...social,slideIdentity:''}]),null);
});

test('não vincula quando há dois candidatos de vídeo no documento e quadro',()=>{
 const first=response(),second=response({url:'https://cdn.example/other.mp4?token=another'});
 assert.equal(bind(first,[first,second],[player()]),null);
});

test('não vincula quando player e resposta pertencem a quadros diferentes',()=>{
 const source=response();
 assert.equal(bind(source,[source],[player({frameId:5})]),null);
});

test('não vincula quando player e resposta pertencem a documentos diferentes',()=>{
 const source=response();
 assert.equal(bind(source,[source],[player({documentId:'doc-old'})]),null);
});

test('não vincula player inativo, mesmo que sua fonte temporária ainda exista',()=>{
 assert.equal(bind(undefined,undefined,[player({active:false})]),null);
});

test('não vincula player ativo cuja fonte não é temporária',()=>{
 assert.equal(bind(undefined,undefined,[player({rawSource:'https://cdn.example/media.mp4'})]),null);
});

test('não vincula player protegido',()=>{
 assert.equal(bind(undefined,undefined,[player({protected:true})]),null);
});

test('não vincula resposta protegida ou que não seja candidato de vídeo compatível',()=>{
 const protectedSource=response({protected:true});
 assert.equal(bind(protectedSource,[protectedSource],[player()]),null);
 const audio=response({url:'https://cdn.example/audio.m4a?token=private-signature',mime:'audio/mp4'});
 assert.equal(bind(audio,[audio],[player()]),null);
});
