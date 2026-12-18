// Run separately with Playwright on NODE_PATH, Brave and ffmpeg. No user input or external fixtures.
const {chromium}=require('playwright');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const http=require('node:http');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const files=new Map();
function add(name,type,body){files.set('/'+name,{type,body});}
function generate(name,type,...args){
 add(name,type,execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i',...args,'pipe:1']));
}
for(const w of [120,640,960])generate(w+'.png','image/png','color=s='+w+'x100','-frames:v','1','-c:v','png','-f','image2pipe');
generate('a.wav','audio/wav','sine=duration=0.5','-f','wav');
generate('v.webm','video/webm','color=s=320x180:d=0.5','-c:v','libvpx','-f','webm');
add('misleading.mp4','image/png',files.get('/120.png').body);
add('frame','text/html','<video src="/v.webm?frame" preload="auto"></video>');
add('q.m3u8','application/vnd.apple.mpegurl','#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000,RESOLUTION=160x90\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=200000,RESOLUTION=320x180\nhigh.m3u8\n');
// Generate both variants and a fragmented DASH stream locally. Only serve in-memory copies.
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mc-synthetic-'));
try{
 for(const [name,size] of [['low','160x90'],['high','320x180'],['q','320x180']]){
  const output=name==='q'?['-f','dash','q.mpd']:['-f','hls',name+'.m3u8'];
  execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=s='+size+':d=1','-c:v','libx264',...output],{cwd:temp});
 }
 const types={'.m3u8':'application/vnd.apple.mpegurl','.mpd':'application/dash+xml','.ts':'video/mp2t','.m4s':'video/mp4'};
 for(const name of fs.readdirSync(temp))add(name,types[path.extname(name)],fs.readFileSync(path.join(temp,name)));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
add('','text/html',`<!doctype html><body>
<img src="/120.png" data-original="/960.png"><img src="/640.png"><img src="/640.png">
<audio controls src="/a.wav" preload="auto"></audio>
<video style="display:none" src="/v.webm" preload="none"></video><video width="620" src="/v.webm" poster="/120.png" preload="auto"></video>
<video data-src="/q.m3u8"></video><video data-src="/q.mpd"></video>
<video src="/120.png" poster="/120.png"></video><video src="/misleading.mp4" preload="auto"></video><iframe src="/frame"></iframe>
<div id="shadow"></div><script>document.querySelector('#shadow').attachShadow({mode:'open'}).innerHTML='<audio data-src="/a.wav?shadow"></audio>'</script>`);
const server=http.createServer((req,res)=>{
 const file=files.get(req.url.split('?')[0]);
 if(!file)return res.writeHead(404).end();
 res.writeHead(200,{'Content-Type':file.type,'Content-Length':Buffer.byteLength(file.body)}).end(file.body);
});
async function run(){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const context=await chromium.launchPersistentContext('',{
  executablePath:process.env.BRAVE_BIN||'/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  headless:true,acceptDownloads:false,
  args:['--disable-extensions-except='+root,'--load-extension='+root,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
 });
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:10000});
  const page=await context.newPage();
  await page.goto(origin);
  await page.waitForFunction(()=>document.images[0].naturalWidth===120&&document.querySelector('video[width]').videoWidth===320&&document.querySelector('audio').readyState>=1,null,{timeout:6000});
  const tab=await worker.evaluate(async url=>(await chrome.tabs.query({url}))[0].id,origin+'/');
  const panel=await context.newPage();
  const start=Date.now();
  await panel.goto(new URL('panel.html?tab='+tab,worker.url()).href);
  await panel.waitForFunction(()=>typeof items!=='undefined'&&items.length&&!busy,null,{timeout:8000});
  console.log('Initial inventory (ms)',Date.now()-start);
  await panel.getByText('Ver resoluções',{exact:true}).click({timeout:3000});
  const picker=panel.getByLabel('Resolução da imagem');
  await picker.selectOption({label:'960 × 100'},{timeout:3000});
  const checks=await panel.evaluate(async origin=>{
   const find=s=>items.find(i=>i.url===origin+s&&i.available);
   const image=find('/120.png');
   const variant=image?.variants?.includes(origin+'/960.png');
   const original=imageVariants.get(image?.id);
   async function stream(path,format){
    const item=find(path);
    if(item?.format!==format)return false;
    const q=MediaCore.preferredQuality(await StreamTools.inspect(item.url,format),'max');
    const tracks=await StreamTools.resolve(item.url,format,q.id);
    if(q.height!==180||!tracks[0].length)return false;
    return tracks[0].map(segment=>segment.url);
   }
   return [
    variant&&original?.width===960&&original.url===origin+'/960.png',
    !!image&&items.filter(i=>i.url===origin+'/640.png').length===1,
    find('/a.wav')?.kind==='audio',
    find('/v.webm')?.width===320&&!find('/misleading.mp4')&&!items.some(i=>i.available&&i.kind==='video'&&i.url===origin+'/120.png'),
    await stream('/q.m3u8','hls'),
    find('/a.wav?shadow')?.kind==='audio',
    find('/v.webm?frame')?.frameId>0,
    await stream('/q.mpd','dash')
   ];
  },origin);
  for(const index of [4,7]){
   if(!checks[index])continue;
   const chunks=[];
   for(const url of checks[index]){
    if(new URL(url).origin!==origin)throw Error('Unexpected segment origin');
    const response=await fetch(url);
    if(!response.ok)throw Error('Missing segment');
    chunks.push(Buffer.from(await response.arrayBuffer()));
   }
   const probe=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-count_frames','-show_entries','stream=width,height,nb_read_frames','-of','json','pipe:0'],{input:Buffer.concat(chunks)});
   const [video]=JSON.parse(probe).streams;
   checks[index]=video?.width===320&&video.height===180&&Number(video.nb_read_frames)>0;
  }
  await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<img src="/640.png?new">'));
  await page.waitForFunction(()=>document.images[3].naturalWidth===640);
  checks.push(...await panel.evaluate(async origin=>{
   const scan=async()=>{await refresh();return items.filter(i=>i.available&&i.url).map(i=>i.url).sort();};
   const first=await scan(),second=await scan();
   return [first.includes(origin+'/640.png?new'),JSON.stringify(first)===JSON.stringify(second)&&new Set(second).size===second.length];
  },origin));
  // A lazy source avoids network hints. Replace it without changing the player count.
  for(const tag of ['first','second']){
   await page.evaluate(tag=>{
    let player=document.getElementById('late');
    if(!player){player=document.createElement('audio');player.id='late';document.body.append(player);}
    player.dataset.src='/a.wav?'+tag;
   },tag);
   const updated=await panel.waitForFunction(tag=>{
    const late=items.filter(i=>i.kind==='audio'&&i.available&&/a[.]wav[?](first|second)$/.test(i.url));
    return late.length===1&&late[0].url.endsWith('?'+tag);
   },tag,{timeout:3500}).then(()=>true,()=>false);
   checks.push(updated);
   if(!updated)break;
  }
  checks.push(await panel.evaluate(origin=>items[0]?.url===origin+'/v.webm'&&items[0]?.renderedArea>0,origin));
  const second=await context.newPage();
  await second.goto(origin+'/frame');
  checks.push(await panel.evaluate(tab=>tabId===tab,tab));
  // Simulate the unpinned sidebar with a stale session preference from 5.7.
  await panel.evaluate(async tab=>{
   await chrome.storage.session.set({'panel-tab':tab});
   selected.add(items[0].id);
   fixedTabId=null;
   await refresh();
  },tab);
  checks.push(await panel.waitForFunction(tab=>!busy&&tabId!==tab&&selected.size===0&&items.some(i=>i.frameId===0&&i.url?.endsWith('?frame')),tab,{timeout:5000}).then(()=>true,()=>false));
  checks.push(await panel.evaluate(async origin=>{
   const notice=await directAccessNotice({url:origin+'/missing',format:'direct',association:'player'});
   return notice.includes('404')&&!notice.includes(origin);
  },origin));
  const visiblePlayer=panel.locator('#grid .tile').filter({hasText:'320×180'}).first();
  const verify=visiblePlayer.getByRole('button',{name:'Verificar fonte'});
  if(await verify.count())await verify.click({timeout:2000});
  checks.push(await visiblePlayer.getByText(/servidor respondeu com vídeo/).waitFor({timeout:2500}).then(()=>true,()=>false));
  checks.forEach((v,i)=>console.log('S'+String(i+1).padStart(2,'0'),v?'PASS':'FAIL'));
  if(!checks.every(Boolean))process.exitCode=1;
 }finally{await context.close();}
}
run().catch(e=>{console.error(e.message.slice(0,200));process.exitCode=1;}).finally(()=>server.close());
