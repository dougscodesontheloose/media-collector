const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
require('../native-stream.js');
const {transfer,SHA256}=globalThis.MediaNativeStream;
function port(fail){const handlers=new Set(),disconnect=new Set(),messages=[];let offset=0;return {messages,onMessage:{addListener:f=>handlers.add(f),removeListener:f=>handlers.delete(f)},onDisconnect:{addListener:f=>disconnect.add(f),removeListener:f=>disconnect.delete(f)},postMessage(m){messages.push(m);if(m.action==='stream-cancel')return;let event;if(m.action==='stream-start')event={event:'stream-ready',offset:0};else if(m.action==='stream-append'){offset+=Buffer.from(m.data,'base64').length;event={event:'stream-ack',offset:fail==='bad-ack'?offset+1:offset};}else event={event:'done',filename:'/out/video.mp4'};queueMicrotask(()=>handlers.forEach(f=>f({id:m.id,...event})));}};}
const config={id:'x',filename:'x.mp4',category:'Web geral',destination:'chosen',kind:'video'};
test('SHA-256 incremental corresponde ao Node para dados fragmentados',()=>{const data=crypto.randomBytes(1000057),h=new SHA256();for(let i=0;i<data.length;i+=313)h.update(data.subarray(i,i+313));assert.equal(h.digest(),crypto.createHash('sha256').update(data).digest('hex'));});
test('envia com confirmação, checksum e blocos limitados',async()=>{let data=crypto.randomBytes(600000);const p=port();const response=new Response(data,{headers:{'content-type':'video/mp4','content-length':String(data.length)}});const result=await transfer(p,response,config);assert.equal(result.filename,'/out/video.mp4');const chunks=p.messages.filter(x=>x.action==='stream-append');assert(chunks.length>=3);assert(chunks.every(x=>Buffer.from(x.data,'base64').length<=262144));assert.equal(p.messages.at(-1).sha256,crypto.createHash('sha256').update(data).digest('hex'));});
test('rejeita retorno HTML e intervalos sem iniciar auxiliar',async()=>{const p=port();await assert.rejects(transfer(p,new Response('erro',{headers:{'content-type':'text/html'}}),config),/página/);await assert.rejects(transfer(p,new Response('x',{status:206,headers:{'content-range':'bytes 0-0/10'}}),config),/completo/);assert.equal(p.messages.length,0);});
test('interrompe quando a confirmação tem offset errado',async()=>{const p=port('bad-ack');await assert.rejects(transfer(p,new Response(Buffer.from('abcd')),config),/Confirmação/);assert.equal(p.messages.at(-1).action,'stream-cancel');});
test('cancelamento interrompe leitura e envia cancelamento ao auxiliar',async()=>{const p=port(),ctl=new AbortController();const data=crypto.randomBytes(300000);await assert.rejects(transfer(p,new Response(data),{...config,signal:ctl.signal,onProgress(){ctl.abort()}}),/cancelada/);assert(p.messages.some(m=>m.action==='stream-cancel'));assert(!p.messages.some(m=>m.action==='stream-finish'));});
test('fonte que para de enviar fragmentos é interrompida e não finaliza',async()=>{
 const p=port(),original=setTimeout;let cancelled=false;
 globalThis.setTimeout=(fn,ms,...args)=>original(fn,ms===15000?1:ms,...args);
 try{const response={status:200,headers:new Headers({'content-type':'video/mp4'}),body:{getReader(){return {read:()=>new Promise(()=>{}),cancel:async()=>{cancelled=true}}}}};await assert.rejects(transfer(p,response,config),/parou de enviar/);assert(cancelled);assert(p.messages.some(m=>m.action==='stream-cancel'));assert(!p.messages.some(m=>m.action==='stream-finish'));}finally{globalThis.setTimeout=original;}
});
test('206 só confirma o arquivo inteiro, incluindo o último byte',async()=>{
 const response=data=>new Response(data,{status:206,headers:{'content-type':'video/mp4','content-range':'bytes 0-2/3'}});
 const p=port();
 await transfer(p,response('abc'),config);
 assert.equal(p.messages.at(-1).expectedBytes,3);
 await assert.rejects(transfer(port(),response('ab'),config),/incompleta/);
});
