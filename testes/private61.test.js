const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const load=name=>fs.readFileSync(require.resolve('../'+name),'utf8');
test('private worker selects isolated stores for queue and observations',()=>{
 assert.equal(JSON.parse(load('manifest.json')).incognito,'split');
 const src=load('background.js').split('let chain=')[0];
 for (const privateMode of [true,false]){
  const local={},session={},privateArea={};
  const c=vm.createContext({chrome:{extension:{inIncognitoContext:privateMode},storage:{local,session}},importScripts(){},privateStore:()=>privateArea});
  vm.runInContext(src,c);
  assert.equal(vm.runInContext('queueStore',c),privateMode?privateArea:local);
  assert.equal(vm.runInContext('volatileStore',c),privateMode?privateArea:session);
 }
});
