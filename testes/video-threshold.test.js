const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');

test('slider de vídeo é persistido separado do filtro de imagens e mantém o default de 500 px',()=>{
 const html=read('panel.html'),panel=read('panel.js');
 assert.match(html,/<input id="web-video-size" type="range" min="0" max="1000" step="100" value="500"/);
 assert.match(html,/Limite global dos vídeos/);
 assert.match(panel,/const videoMinimumStorageKey='webVideoMinimum'/);
 assert.match(panel,/chrome\.storage\.local\.get\(videoMinimumStorageKey\)/);
 assert.match(panel,/chrome\.storage\.local\.set\(\{\[videoMinimumStorageKey\]:videoMinimum\}\)/);
 assert.match(panel,/webVideoMinimum/);
 assert.match(panel,/webHoverOptions/);
});

test('limite selecionado governa lista, verificação direta e opções HLS/DASH no download',()=>{
 const panel=read('panel.js');
 assert.match(panel,/MediaCore\.webEligible\(effective,0,activeVideoMinimum\(\)\)/);
 assert.match(panel,/function videoQualityAllowed\(option\)\{const minimum=activeVideoMinimum\(\);return Number\(option\.width\)>minimum&&Number\(option\.height\)>minimum;\}/);
 assert.match(panel,/MediaCore\.webEligible\(\{kind:'video',\.\.\.size\},0,minimum\)/);
 assert.match(panel,/source\.filter\(videoQualityAllowed\)/);
 assert.doesNotMatch(panel,/q\.width>500&&q\.height>500|size\.width<=500\|\|size\.height<=500/);
});

test('o limite global ajustável também se aplica às redes sociais e à análise local',()=>{
 const panel=read('panel.js');
 assert.match(panel,/function activeVideoMinimum\(\)\{return videoMinimum;\}/);
 assert.match(read('panel.html'),/Vale para Web, redes sociais, menu de contexto e análise local/);
 assert.match(panel,/function videoThresholdError\(\)\{const minimum=activeVideoMinimum\(\);return `Nenhuma qualidade confirmada atende ao limite acima de \$\{minimum\} × \$\{minimum\} px\.`;\}/);
});

test('download Web bloqueia HLS/DASH sem opções dimensionadas verificáveis',()=>{
 const panel=read('panel.js');
 assert.match(panel,/function videoDimensionsUnavailableError\(\)\{return 'Dimensões indisponíveis; não foi possível aplicar o filtro de vídeo\./);
 assert.match(panel,/function videoOptionsError\(options\)\{return \(options\|\|\[\]\)\.some\(hasVerifiedVideoDimensions\)\?videoThresholdError\(\):videoDimensionsUnavailableError\(\);\}/);
 assert.match(panel,/if\(!options\.length\)throw Error\(videoOptionsError\(source\)\)/);
 assert.doesNotMatch(panel,/if\(!options\.length&&item\.format==='hls'&&item\.quality===undefined\)continue/);
 assert.match(panel,/if\(!eligible\.length\)throw Error\(videoOptionsError\(source\)\)/);
});

test('qualidade HLS/DASH escolhida preserva dimensões verificadas no item enfileirado',()=>{
 const panel=read('panel.js'),start=panel.indexOf('function selectVideoQuality(item,eligible){');
 const end=panel.indexOf('\n}',start);
 assert.ok(start>=0&&end>start,'a seleção de qualidade deve compartilhar um helper testável');
 const source=panel.slice(start,end+2);
 const select=new Function('hasVerifiedVideoDimensions','videoDimensionsUnavailableError',`${source};return selectVideoQuality;`)(
  option=>Number.isFinite(Number(option?.width))&&Number.isFinite(Number(option?.height))&&Number(option.width)>0&&Number(option.height)>0,
  ()=>'Dimensões indisponíveis; não foi possível aplicar o filtro de vídeo.');
 const selected={id:'hls-post',url:'https://cdn.test/video.m3u8',quality:'hd'};
 const options=[{id:'hd',width:720,height:1280},{id:'sd',width:640,height:360}];
 const result=select(selected,options);
 assert.equal(result.id,'hd');assert.equal(selected.quality,'hd');
 assert.equal(selected.width,720);assert.equal(selected.height,1280);
 const automatic={id:'dash-post',url:'https://cdn.test/video.mpd'};
 select(automatic,[{id:'720p',width:1280,height:720}]);
 assert.equal(automatic.quality,'720p');assert.equal(automatic.width,1280);assert.equal(automatic.height,720);
 assert.throws(()=>select({id:'missing-dims'},[{id:'unknown',width:0,height:0}]),/Dimensões indisponíveis/);
 assert.match(panel,/selectVideoQuality\(item,eligible\)/,'downloadMedia precisa copiar a variante resolvida antes do enqueue');
});

test('qualidades HLS/DASH em cache são reavaliadas ao mover o slider e seleção inválida é limpa',()=>{
 const panel=read('panel.js'),start=panel.indexOf('function refreshVideoQualityLists(){'),end=panel.indexOf('\n}\n',start);
 assert.ok(start>=0&&end>start,'função de atualização do cache de qualidades precisa existir');
 const refreshSource=panel.slice(start,end+2);
 const qualitySources=new Map([['manifest',[{id:'sd',width:640,height:360},{id:'hd',width:720,height:720},{id:'uhd',width:1440,height:1080}]]]);
 const qualityLists=new Map(),quality=new Map([['manifest','hd']]),items=[{id:'manifest',kind:'video',format:'hls'}];
 let webGeneral=true,videoMinimum=700;
 const refresh=new Function('qualitySources','qualityLists','quality','items','videoQualityAllowed',`${refreshSource};return refreshVideoQualityLists();`);
 const allowed=option=>Number(option.width)>videoMinimum&&Number(option.height)>videoMinimum;
 refresh(qualitySources,qualityLists,quality,items,allowed);
 assert.deepEqual(qualityLists.get('manifest').map(option=>option.id),['hd','uhd']);
 videoMinimum=1200;refresh(qualitySources,qualityLists,quality,items,allowed);
 assert.deepEqual(qualityLists.get('manifest'),[]);assert.equal(quality.has('manifest'),false);
 videoMinimum=300;refresh(qualitySources,qualityLists,quality,items,allowed);
 assert.deepEqual(qualityLists.get('manifest').map(option=>option.id),['sd','hd','uhd']);
 assert.match(panel,/web-video-size'\)\.addEventListener\('input',[\s\S]*?refreshVideoQualityLists\(\)/);
});

test('menu contextual de vídeo valida dimensões no frame de origem e usa limite persistido',()=>{
 const background=read('background.js'),panel=read('panel.js');
 assert.match(background,/async function contextVideoDimensions\(tabId,frameId,url\)/);
 assert.match(background,/target:\{tabId,frameIds:\[frameId\]\}/);
 assert.match(background,/Number\(video\.videoWidth\),height:Number\(video\.videoHeight\)/);
 assert.match(background,/MediaCore\.normalizeVideoMinimum\(stored\.webVideoMinimum\)/);
 assert.match(background,/dimensions\.width<=minimum\|\|dimensions\.height<=minimum/);
 assert.match(background,/context-video-notice/);
 assert.match(panel,/async function consumeContextVideoNotice\(\)/);
});

test('análise local recebe e valida o mesmo limite também ao baixar e conferir o arquivo',()=>{
 const panel=read('page-extraction.js'),host=read('native/host.py');
 assert.match(panel,/action: 'page-analyze'[\s\S]*?videoMinimum:globalThis\.mediaCollectorVideoMinimum\?\.\(\)\?\?500/);
 assert.match(panel,/action:'page-download'[\s\S]*?videoMinimum:globalThis\.mediaCollectorVideoMinimum\?\.\(\)\?\?500/);
 const analyzeHandler=panel.slice(panel.indexOf('analyze.onclick'),panel.indexOf('download.onclick'));
 assert.ok(analyzeHandler.indexOf('await globalThis.mediaCollectorVideoMinimumReady?.()')<analyzeHandler.indexOf("action: 'page-analyze'"),
  'análise local espera a preferência persistida antes de enviar o limite ao auxiliar');
 assert.match(host,/eligible_video_size\(width, height, minimum=500\)/);
 assert.match(host,/eligible_video_size\(width, height, minimum\)/);
 assert.match(host,/eligible_video_size\(stream\.get\("width"\), stream\.get\("height"\), minimum\)/);
});
