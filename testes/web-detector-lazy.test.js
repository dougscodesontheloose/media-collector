const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const code = require('node:fs').readFileSync(require.resolve('../web-detector.js'), 'utf8');
function fixture(attributes, child = {}, tagName = 'VIDEO', performance) {
 const node = data => ({getAttribute: key => data[key] ?? null});
 const media = {...node(attributes), tagName, isConnected:true, querySelectorAll: selector =>
  selector.includes('data-src') || child.src ? [node(child)] : []};
 const location = new URL('https://fixture.invalid/');
 const context = {URL, location, performance, crypto:require('node:crypto'), document:{
  baseURI:location.href, querySelectorAll: selector => selector === '*' ? [] : [media]
 }};
 vm.runInNewContext(code, context);
 return context.MediaWebDetector;
}
test('lazy video replaces a poster placeholder and remains bound to its player', () => {
 const attrs = {poster:'cover.jpg',src:'cover.jpg','data-src':'movie.mp4?token=1'};
 const detector = fixture(attrs);
 const {items} = detector.scan();
 assert.equal(items.length,1);
 const [item] = items;
 assert.equal(item.url,'https://fixture.invalid/movie.mp4?token=1');
 assert.equal(detector.confirm(item.player,item.url),true);
 attrs['data-src']='other.mp4';
 assert.equal(detector.confirm(item.player,item.url),false);
});
test('lazy nested sources identify audio and adaptive video', () => {
 for (const [tag,path,format] of [['AUDIO','a.m4a','direct'],['VIDEO','a.m3u8','hls'],['VIDEO','a.mpd','dash']]){
  const [item]=fixture({}, {'data-src':path},tag).scan().items;
  assert.equal(item.format,format);
  assert.equal(item.available,true);
 }
});
test('image, blank, image MIME and ambiguous lazy sources do not count as media', () => {
 for(const detector of [fixture({src:'   '}),fixture({src:'p.webp?size=10'}),fixture({}, {src:'cover',type:'image/jpeg'}),fixture({'data-src':'unknown'})]){
  assert.equal(detector.scan().items[0].available,false);
 }
});
test('existing playable source takes precedence over stale lazy attributes', () => {
 const {items}=fixture({src:'play','data-src':'stale.mp4'}).scan();
 assert.equal(items.length,1);
 assert.equal(items[0].url,'https://fixture.invalid/play');
});
test('a resposta mais recente controla a disponibilidade e a confirmação do player',()=>{
 const responses=[{contentType:'image/png'}];
 const detector=fixture({src:'media.mp4'}, {}, 'VIDEO', {
  getEntriesByName:(url,type)=>url==='https://fixture.invalid/media.mp4'&&type==='resource'?responses:[]
 });
 const [item]=detector.scan().items;
 assert.equal(item.available,false);
 assert.equal(detector.confirm(item.player,item.url),false);
 responses.push({contentType:'video/mp4'});
 assert.equal(detector.scan().items[0].available,true);
 assert.equal(detector.confirm(item.player,item.url),true);
});
test('blank and extensionless image placeholders yield to lazy media, blobs do not',()=>{
 for(const src of ['about:blank','preview','blob:https://fixture.invalid/1']){
  const detector=fixture({src,'data-src':'film.mp4'}, {}, 'VIDEO', {
   getEntriesByName:url=>url.endsWith('/preview')?[{contentType:'image/png'}]:[]
  });
  const [item]=detector.scan().items;
  assert.equal(item.url,src.startsWith('blob:')?'':'https://fixture.invalid/film.mp4');
 }
});
test('extensionless streams retain type at scan, revalidation and player change',()=>{
 for(const [type,format] of [['application/vnd.apple.mpegurl','hls'],['application/dash+xml','dash'],['video/mp4; codecs="avc1"','direct']]){
  for(const attr of ['src','data-src']){
   const child={[attr]:'stream',type};
   const detector=fixture({},child);
   const [item]=detector.scan().items;
   assert.equal(item.format,format);
   assert.equal(detector.revalidate(item.player,item.url).format,format);
   assert.equal(detector.directMP4(item.player,item.url),format==='direct');
   child[attr]='next';
   assert.equal(detector.confirm(item.player,item.url),false);
   assert.equal(detector.scan().items[0].url,'https://fixture.invalid/next');
  }
 }
});
test('incompatible lazy MIME and response images cannot become video',()=>{
 assert.equal(fixture({}, {'data-src':'stream.mp4',type:'audio/mpeg'}).scan().items[0].available,false);
 const response={contentType:'video/mp4'};
 const detector=fixture({'data-src':'stream'}, {}, 'VIDEO', {getEntriesByName:()=>[response]});
 const [item]=detector.scan().items;
 assert.equal(item.available,true);
 response.contentType='application/dash+xml';
 assert.equal(detector.scan().items[0].format,'dash');
 response.contentType='image/jpeg';
 assert.equal(detector.confirm(item.player,item.url),false);
 assert.equal(detector.scan().items[0].available,false);
});
