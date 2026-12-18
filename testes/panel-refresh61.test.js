const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const panel=require('node:fs').readFileSync(require.resolve('../panel.js'),'utf8');
function fixture(){
 const active={id:1,windowId:4,incognito:false,url:'https://example.org/'};
 const elements={}, merged=[],state={active,merged,elements};
 const context=vm.createContext({
  URL, fixedTabId:null,tabId:1,busy:false,lastPlayerScan:0,currentPageKey:'',playerRevision:0,
  chrome:{extension:{inIncognitoContext:false},tabs:{
   query:async options=>{assert.equal(options.currentWindow,true);return [active];},
   get:async id=>({...active,id}),onActivated:{addListener(){}},onUpdated:{addListener(){}}
  }},
  $:id=>elements[id]??={replaceChildren(){}},
  MediaAdapters:{select:()=>({id:'generic'})},ObservedMedia:{filterActive:items=>items},
  syncOverlay(){},resetPage(){context.lastPlayerScan=0;},renderGrid(){},renderState(){},disableLegacyHover(){},
  report(error){throw error;},refreshTransfers(){},pageImages:()=>[],mergeMedia:s=>merged.push(s.documentToken),
  askWorker:async action=>action==='player-scan'?state.scan||{}:{},
  attachedSnapshot:async()=>({documentToken:'new',url:active.url}),history:{},transfers:{},fingerprint:''
 });
 vm.runInContext(panel.slice(panel.indexOf('let playerDocuments='),panel.indexOf('function mergeMedia(')),context);
 return Object.assign(state,{context});
}
test('panel tracks its own window, keeps a fixed target and rejects cross-session access',async()=>{
 const {context:c,active}=fixture();
 assert.equal((await c.panelTarget()).id,1);
 c.fixedTabId=2;
 assert.equal((await c.panelTarget()).id,2);
 active.incognito=true;
 await assert.rejects(c.panelTarget(),/mesma janela/);
});
test('manual update during snapshot discards stale result and runs a fresh scan',async()=>{
 const {context:c,active,merged}=fixture();
 const normal=c.attachedSnapshot;
 let resolve;
 c.attachedSnapshot=()=>new Promise(r=>resolve=r);
 const first=c.refresh();
 await new Promise(setImmediate);
 c.attachedSnapshot=normal;
 c.invalidatePanel();
 resolve({documentToken:'old',url:active.url});
 await first;
 await new Promise(setImmediate);
 assert.deepEqual(merged,['new']);
});
test('denied frame is reported separately from an empty page and retried',async()=>{
 const state=fixture();
 state.scan={detectionError:'Cannot access contents'};
 await state.context.refresh();
 assert.match(state.elements['connection-status'].textContent,/Sem permissão/);
 assert.equal(state.context.lastPlayerScan,0);
 state.scan={items:[{association:'player',available:false,reason:'Inicie a reprodução'}]};
 await state.context.refresh();
 assert.match(state.elements['connection-status'].textContent,/reprodução/);
});
test('a pending item without URL does not erase a valid player or inherit unverified dimensions',()=>{
 const c=vm.createContext({URL,items:[{kind:'image',id:'pending'}],playerItems:[{association:'player',kind:'video',id:'v',url:'https://example.org/a.mp4',available:true,width:1280}],verifiedVideos:new Map(),webGeneral:true,tabId:1,ObservedMedia:{candidates:()=>[]}});
 vm.runInContext(panel.slice(panel.indexOf('function mergeMedia('),panel.indexOf('function pageImages(')),c);
 c.mergeMedia({url:'https://example.org/'},[]);
 assert.equal(c.items.length,2);
 assert.equal(c.items.find(i=>i.id==='v').width,1280);
 assert.equal(c.items.find(i=>i.id==='pending').width,undefined);
});
