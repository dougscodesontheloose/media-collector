const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=fs.readFileSync(require.resolve('../panel.js'),'utf8');
const {sourceType,primarySources}=vm.runInNewContext(src.slice(src.indexOf('function sourceType'),src.indexOf('function filtered()'))+';({sourceType,primarySources})');
test('primary by player, post, slide and document, preserve distinct query URLs',()=>{
 const base={player:'a',kind:'video',available:true,url:'a?1',height:80,width:80};
 const better={...base,height:120,url:'a?2'};
 const others=[{...base,documentId:'b'},{...base,postId:1},{...base,slideId:1},{...base,frameId:2}];
 const rows=primarySources([base,better,...others,{...base,available:false,height:4000}]);
 assert.equal(rows.length,5);assert.equal(rows[0],better);
 assert.equal(primarySources([{...base,player:null},{...better,player:null}]).length,2);
});
test('poster suppression is scoped and requires available video',()=>{
 const video={kind:'video',poster:'p',available:true},image={kind:'image',url:'p'};
 assert.equal(primarySources([video,image,{...image,documentId:'b'}]).length,2);
 assert.equal(primarySources([{...video,available:false},image]).length,2);
 assert.equal(sourceType({kind:'image',url:'photo.GIF?q=1'}),'gif');
 assert.equal(sourceType({kind:'audio',url:'file.mp4'}),'audio');
});
test('Instagram preserva posições do carrossel e publicações com o mesmo player',()=>{
 const base={player:'a',post:'p',mediaPosition:1,kind:'video',available:true,url:'a'};
 assert.equal(primarySources([base,{...base,mediaPosition:2},{...base,post:'q'}]).length,3);
 const image={kind:'image',url:'p',documentId:'a',frameId:0};
 const video={kind:'video',poster:'p',documentId:'a',frameId:0,available:true};
 assert.equal(primarySources([image],[image,video]).length,0);
});
test('imagem com original próprio sobrevive mesmo se a miniatura servir de capa',()=>{
 const video={kind:'video',poster:'p',available:true},image={kind:'image',url:'p',variants:['p','original']};
 assert.equal(primarySources([video,image]).length,2);
});
