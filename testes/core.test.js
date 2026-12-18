const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');
test('seleciona a maior alternativa e resolve URLs relativas', () => {
  assert.equal(C.bestSource('/small.jpg','/a.jpg 320w, /b.jpg 1200w','https://site.test/path'), 'https://site.test/b.jpg');
  assert.equal(C.bestSource('/small.jpg','/a.jpg 1x, /b.jpg 2x','https://site.test/'), 'https://site.test/b.jpg');
  assert.equal(C.absolute(undefined,'https://site.test/'),null);
  assert.equal(C.absolute('blob:https://site.test/id','https://site.test/'),null);
});
test('filtros respeitam o tipo e dimensões e não inventam dimensões', () => {
  assert.equal(C.visible({kind:'image',width:1200,height:800},{kind:'image',minWidth:500,minHeight:400}),true);
  assert.equal(C.visible({kind:'image',width:200,height:800},{kind:'image',minWidth:500}),false);
  assert.equal(C.visible({kind:'video',width:0,height:0},{kind:'all',minWidth:500}),true);
  assert.equal(C.visible({kind:'video',width:0,height:0},{kind:'video'}),true);
});
test('limite inclusivo opcional só afeta imagens', () => {
  assert.equal(C.webEligible({kind:'image',width:500,height:900}),true);
  assert.equal(C.webEligible({kind:'image',width:99,height:100},100),false);
  assert.equal(C.visible({kind:'video'},{minWidth:1000,minHeight:1000}),true);
  assert.equal(C.webEligible({kind:'video',width:480,height:854},1000),true);
  assert.equal(C.webEligible({kind:'image',width:300,height:301},100),true);
  assert.equal(C.webEligible({kind:'image',width:1000,height:2000},1000),true);
  assert.equal(C.webEligible({kind:'image',width:1001,height:1001},1000),true);
  assert.equal(C.webEligible({kind:'video',width:500,height:1080},100),true);
  assert.equal(C.webEligible({kind:'video',width:1920,height:1080},1000),true);
  assert.equal(C.webEligible({kind:'video',width:0,height:0}),true);
  assert.equal(C.webEligible({kind:'audio',width:0,height:0}),true);
});
test('capas de vídeo do YouTube ficam fora do botão rápido, mas podem continuar no painel', () => {
  assert.equal(C.isYouTubePreview('news.google.com','https://i.ytimg.com/vi/abc123/hqdefault.jpg'),true);
  assert.equal(C.isYouTubePreview('news.google.com','https://images.example.test/card.jpg','https://www.youtube.com/watch?v=abc123'),true);
  assert.equal(C.isYouTubePreview('youtube.com','https://images.example.test/card.jpg','ytd-thumbnail'),true);
  assert.equal(C.isYouTubePreview('news.google.com','https://images.example.test/editorial.jpg','article figure img'),false);
});
test('nomes são confinados à pasta de downloads e não interpretam caminhos', () => {
  assert.equal(C.filename({site:'x.com',page:'../@teste',kind:'video',url:'https://cdn.test/a.mp4'},0), 'Media Collector/X.com/a.mp4');
  assert.equal(C.key('https://site.test/a.jpg#fragmento'),'https://site.test/a.jpg');
});

test('agrupa cada origem em uma única pasta e usa o perfil só no nome', () => {
  assert.equal(C.filename({site:'www.instagram.com',page:'alice',post:'ABC',kind:'image',url:'https://cdn.test/p.jpg'},0),'Media Collector/Instagram/p.jpg');
  assert.equal(C.filename({site:'instagram.com',page:'bruno',post:'DEF',kind:'video',forceExtension:'webm'},1),'Media Collector/Instagram/bruno-video-DEF.webm');
  assert.equal(C.filename({site:'mobile.twitter.com',page:'alice',post:'42',kind:'video'},0),'Media Collector/X.com/alice-video-42.mp4');
  assert.equal(C.filename({site:'www.reddit.com',page:'alice',kind:'image',url:'https://i.redd.it/a.gif'},0),'Media Collector/Reddit/a.gif');
  assert.equal(C.filename({site:'notinstagram.com',page:'outro',kind:'image',url:'https://web.test/p.webp'},0),'Media Collector/Web geral/p.webp');
});

test('nomes permanecem estáveis com URLs assinadas e identificam a posição no carrossel', () => {
  const video={site:'www.site.test',kind:'video',url:'https://cdn.site.test/v/arquivo.mp4?signature=secret'};
  const name=C.basename(video);
  assert.equal(name,'arquivo.mp4');
  assert.equal(C.basename({...video,url:'https://cdn.site.test/v/arquivo.mp4?signature=outro#fragment'}),name);
  assert.notEqual(C.basename({...video,url:'https://cdn.site.test/v/outro.mp4'}),name);
  assert.equal(C.basename({site:'instagram.com',page:'alice',post:'ABC-42',mediaPosition:2,kind:'image'}),'alice-foto-ABC-42-2.jpg');
});

test('preserva Unicode, adapta caracteres inseguros e mantém formato convertido', () => {
  assert.equal(C.basename({kind:'video',url:'https://cdn.test/Cora%C3%A7%C3%A3o.mp4',forceExtension:'webm'}),'Coração.webm');
  assert.equal(C.basename({kind:'image',sourceFilename:'../imagem: feliz.jpg',url:'https://cdn.test/media.jpg'}),'_imagem_ feliz.jpg');
  assert.equal(C.basename({kind:'video',sourceFilename:'Vídeo original.webm',url:'https://cdn.test/download'}),'Vídeo original.webm');
  assert.equal(C.basename({kind:'image',url:`https://cdn.test/${'a'.repeat(100)}.png`}),`${'a'.repeat(100)}.png`);
  assert.equal(C.basename({kind:'video',sourceFilename:'Vídeo original.webm',forceExtension:'mp4'}),'Vídeo original.mp4');
  assert.match(C.basename({kind:'video',site:'x.com',url:'https://cdn.test/video.m3u8'}),/^x\.com-video-[0-9a-f]+\.mp4$/);
});

test('áudio preserva a extensão da URL e deriva formatos comuns do MIME', () => {
  assert.equal(C.extension({kind:'audio',url:'https://cdn.test/faixa.mp3?token=temporario'}),'mp3');
  assert.equal(C.extension({kind:'audio',url:'https://cdn.test/faixa?format=m4a'}),'m4a');
  assert.equal(C.extension({kind:'audio',url:'https://cdn.test/play',mime:'audio/mpeg; charset=binary'}),'mp3');
  assert.equal(C.extension({kind:'audio',url:'https://cdn.test/play',mime:'audio/mp4'}),'m4a');
  assert.equal(C.extension({kind:'audio',url:'https://cdn.test/play'}),'bin');
  assert.match(C.filename({site:'news.example',page:'radio',kind:'audio',url:'https://cdn.test/faixa.mp3'}),/\.mp3$/);
});
test('nome de resposta respeita formato confirmado e preserva nome em conversão', () => {
 const item={site:'example.com',kind:'video',url:'https://cdn.test/download'};
 const fallback=C.filename(item);
 assert.equal(C.responseFilename(item,fallback,'café.webm','video/webm; codecs=vp9',false),'Media Collector/Web geral/café.webm');
 assert.equal(C.responseFilename(item,fallback,'café.mp4','video/webm',false),'Media Collector/Web geral/café.webm');
 assert.equal(C.responseFilename(item,fallback,'café.webm','application/octet-stream',false),'Media Collector/Web geral/café.webm');
 assert.equal(C.responseFilename(item,'Media Collector/Web geral/café.mp4','café.webm','video/webm',true),'Media Collector/Web geral/café.mp4');
});
test('qualidade preferida escolhe a maior até o limite ou a menor disponível acima dele', () => {
 const options=[{id:'1080',height:1080},{id:'720',height:720},{id:'480',height:480}];
 assert.equal(C.preferredQuality(options,'720').id,'720');
 assert.equal(C.preferredQuality(options,'500').id,'480');
 assert.equal(C.preferredQuality(options,'200').id,'480');
 assert.equal(C.preferredQuality(options,'max').id,'1080');
 assert.equal(C.preferredQuality([...options].reverse(),'max').id,'1080');
});
