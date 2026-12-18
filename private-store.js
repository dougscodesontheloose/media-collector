// Split incognito workers share chrome.storage.local with normal browsing.
// IndexedDB belongs to the private browser context and survives worker suspension.
function privateStore() {
 let opening;
 function database() {
  if (!opening) opening = new Promise((resolve,reject)=>{
   const req=indexedDB.open('media-collector-private',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('state');
   req.onerror=()=>{opening=null;reject(req.error);};
   req.onsuccess=()=>resolve(req.result);
  });
  return opening;
 }
 async function run(mode,apply){
  const db=await database();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('state',mode);
   const result={};
   tx.oncomplete=()=>resolve(result);
   tx.onabort=()=>reject(tx.error||new Error('Falha na sessão privada.'));
   try {apply(tx.objectStore('state'),result);} catch(error){tx.abort();reject(error);}
  });
 }
 return {
  get:keys=>run('readonly',(store,out)=>{
   for(const key of [keys].flat()){
    const request=store.get(key);
    request.onsuccess=()=>{if(request.result!==undefined)out[key]=request.result;};
   }
  }),
  set:values=>run('readwrite',store=>{for(const [key,value] of Object.entries(values))store.put(value,key);}),
  remove:keys=>run('readwrite',store=>{for(const key of [keys].flat())store.delete(key);})
 };
}
