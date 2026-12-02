const test=require('node:test');
const assert=require('node:assert/strict');
const {outputSpec,validateAudioPresence}=require('../output-policy.js');

function report(format,video='h264',audio='aac',pixFmt='yuv420p'){
 const streams=[{codec_type:'video',codec_name:video,pix_fmt:pixFmt}];
 if(audio)streams.push({codec_type:'audio',codec_name:audio});
 return {format:{format_name:format},streams};
}
function spec(mode,format,video='h264',audio='aac',taskFormat='convert'){
 return outputSpec({item:{output:mode,format:taskFormat}},[report(format,video,audio)]);
}

test('formato compatível preserva MP4, WebM e Matroska que o VLC consegue reproduzir',()=>{
 assert.equal(spec('compatible','mov,mp4,m4a,3gp,3g2,mj2').extension,'mp4');
 assert.deepEqual(spec('compatible','mov,mp4,m4a,3gp,3g2,mj2').codec,['-c','copy']);
 assert.equal(spec('compatible','matroska,webm','hevc','opus').extension,'mkv');
 assert.equal(spec('compatible','webm','vp9','opus').extension,'webm');
 assert.equal(spec('compatible','matroska','h264','unknown').extension,'mp4');
});

test('HLS, DASH, MSE e entradas em faixas separadas saem em MP4',()=>{
 for(const format of ['hls','dash','mse'])assert.equal(spec('compatible','matroska','h264','aac',format).extension,'mp4');
 const joined=outputSpec({item:{output:'compatible',format:'hls'}},[
  report('matroska','h264',null),report('matroska',undefined,'aac')
 ]);
 assert.equal(joined.extension,'mp4');
});

test('formato incomum ou codec não reconhecido é convertido para MP4',()=>{
 assert.equal(spec('compatible','avi','mpeg4','mp3').extension,'mp4');
 assert.equal(spec('compatible','matroska','unknown','aac').extension,'mp4');
});

test('processamento inspeciona fontes com áudio desconhecido e mantém verificações explícitas',()=>{
 const video=[{codec_type:'video',codec_name:'h264'}];
 assert.equal(validateAudioPresence({expectedAudio:false},video),true);
 assert.equal(validateAudioPresence({format:'hls'},video),true,'o fluxo processado já inspecionou as faixas reais');
 assert.throws(()=>validateAudioPresence({format:'mse'},video),/não foi confirmada/,'MSE exige expectativa confirmada');
 assert.throws(()=>validateAudioPresence({expectedAudio:true},video),/faixa de áudio esperada/);
 assert.throws(()=>validateAudioPresence({expectedAudio:false},[...video,{codec_type:'audio'}]),/marcada sem áudio/);
 assert.equal(validateAudioPresence({},[{codec_type:'audio'}],true),true);
 assert.throws(()=>validateAudioPresence({expectedAudio:false},[{codec_type:'audio'}],true),/marcada sem áudio/);
});
