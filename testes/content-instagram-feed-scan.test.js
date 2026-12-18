const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const MediaCore=require('../core.js');

const root=path.join(__dirname,'..');

function setup({videos=[],includeImage=true}={}){
 const url='https://cdn.test/shared-photo.jpg';
 const article={querySelectorAll:()=>[]};
 const image={localName:'img',currentSrc:url,src:url,naturalWidth:800,naturalHeight:600,width:800,height:600,isConnected:true,
  getClientRects:()=>[{width:800,height:600}],closest:selector=>selector==='picture'?null:article,getAttribute:()=>null};
 const sent=[];
 const listeners=[];
 let discoveries=[];
 const document={baseURI:'https://www.instagram.com/',documentElement:{},body:{},images:includeImage?[image]:[],
  querySelector:()=>null,
  querySelectorAll:selector=>selector==='video'?videos:selector==='video source[src]'||selector==='[style*="background-image"]'?[]:[]};
 const adapter={id:'instagram',label:'Instagram',transform:value=>value};
 const context=vm.createContext({document,location:{hostname:'www.instagram.com',href:'https://www.instagram.com/',pathname:'/',origin:'https://www.instagram.com'},
  MediaCore,MediaAdapters:{select:()=>adapter},ProfileCollector:{profileUrl:()=>false},
  ColetorFeed:{async inventoryLoaded(){return {items:discoveries,pending:[]};},captureInfo:()=>null},
  crypto:{randomUUID:()=> 'doc-token'},Date,URL,MutationObserver:class{observe(){}},window:{addEventListener(){}},
  chrome:{runtime:{id:'extension-id',getURL:path=>`chrome-extension://extension-id/${path}`,
   onMessage:{addListener:listener=>listeners.push(listener)},async sendMessage(message){sent.push(message);return {ok:true};}}},
  setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},innerWidth:1200,innerHeight:800,
  getComputedStyle:()=>({visibility:'visible',opacity:'1',position:'static'})});
 vm.runInContext(fs.readFileSync(path.join(root,'content.js'),'utf8'),context);
 const listener=listeners[0];
 async function scan(){
  await new Promise((resolve,reject)=>{
   const keep=listener({target:'collector',action:'feed-scan'},{id:'extension-id',url:'chrome-extension://extension-id/panel.html'},response=>response?.error?reject(Error(response.error)):resolve(response));
   if(keep!==true)reject(Error('feed-scan listener should remain open for its async reply'));
  });
 }
 function snapshot(){let value;listener({target:'collector',action:'snapshot'},{id:'extension-id'},response=>{value=response;});return value;}
 return {url,sent,scan,snapshot,context,document,setDiscoveries(value){discoveries=value;}};
}

test('feed-scan preserves same-URL inventory entries from separate Instagram posts and removes stale rows on rescan',async()=>{
 const s=setup(),genericId=MediaCore.key(s.url);
 const first={id:`instagram:POST_A:${genericId}`,kind:'image',url:s.url,site:'instagram.com',post:'POST_A',postUrl:'https://www.instagram.com/p/POST_A/',mediaPosition:1,available:true};
 const second={id:`instagram:POST_B:${genericId}`,kind:'image',url:s.url,site:'instagram.com',post:'POST_B',postUrl:'https://www.instagram.com/p/POST_B/',mediaPosition:1,available:true};
 s.setDiscoveries([first,second]);
 await s.scan();
 const initial=s.snapshot().items;
 assert.deepEqual(Array.from(initial,item=>item.id).sort(),[first.id,second.id].sort());
 assert.equal(s.sent.some(message=>message.action==='enqueue'),false,'discovery must not enqueue media');

 s.setDiscoveries([second]);
 await s.scan();
 const rescanned=s.snapshot().items;
 assert.deepEqual(Array.from(rescanned,item=>item.id),[second.id]);
 assert.equal(rescanned.some(item=>item.id===first.id),false,'removed post rows are not restored from the previous inventory');
 assert.equal(s.sent.some(message=>message.action==='enqueue'),false);
});

test('feed-scan substitui apenas o registro indisponível exato do mesmo player MSE',async()=>{
 const video={localName:'video',currentSrc:'blob:shared-player',src:'blob:shared-player',isConnected:true,mediaKeys:null,videoWidth:720,videoHeight:1280,clientWidth:720,clientHeight:1280,
  closest:()=>null,getAttribute:name=>name==='src'?'blob:shared-player':null,querySelector:()=>null};
 const s=setup({videos:[video],includeImage:false});
 const info={post:'POST_MSE',postUrl:'https://www.instagram.com/p/POST_MSE/'};
 s.context.ColetorFeed.captureInfo=()=>info;
 const item={id:'instagram:POST_MSE:mse:1:player',kind:'video',url:info.postUrl,playerSource:video.currentSrc,site:'instagram.com',post:info.post,postUrl:info.postUrl,mediaPosition:1,available:true,mseCapture:true};
 s.setDiscoveries([item]);
 await s.scan();
 const rows=s.snapshot().items;
 assert.equal(rows.some(row=>row.id==='unavailable:video:blob:shared-player'),false);
 assert.equal(rows.some(row=>row.id===item.id),true);
});
