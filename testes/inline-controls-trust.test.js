const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const source=name=>fs.readFileSync(path.join(root,name),'utf8');

test('botões de publicação aceitam somente cliques confiáveis',()=>{
 assert.match(source('instagram-inline.js'),/if\(!e\.isTrusted\|\|collecting\|\|b\.disabled\)return/);
 assert.match(source('reddit-inline.js'),/if\(!event\.isTrusted\)return;download\(button,post\)/);
 assert.match(source('x-inline.js'),/if\(!event\.isTrusted\)return;\s*download\(button,article\)/);
 assert.match(source('social-inline.js'),/if\(!event\.isTrusted\|\|b\.disabled\)return;download\(b,scope\)/);
});

test('a web geral não injeta atalho flutuante e mantém a lista lateral',()=>{
 const content=source('content.js');
 assert.doesNotMatch(content,/document\.addEventListener\(['"]pointer(?:move|over|out)['"]/);
 assert.doesNotMatch(content,/function\s+create(?:Web)?Overlay|className\s*=\s*['"]mc-web-image-download/);
 assert.match(content,/const webGeneral = adapter\.id === 'generic'/);
 assert.match(content,/function webImageInventory\(\)/);
 assert.match(content,/globalThis\.ColetorWebImages=/);
 assert.match(source('panel.js'),/if\(webGeneral\)\{const result=await askWorker\('web-images'/);
});

test('Facebook e LinkedIn têm ações sociais e mantêm descoberta e fila separadas',()=>{
 const manifest=JSON.parse(source('manifest.json'));
 const social=manifest.content_scripts.find(script=>script.js?.includes('social-inline.js'));
 assert.ok(social);
 assert.ok(social.matches.some(pattern=>pattern.includes('facebook.com')));
 assert.ok(social.matches.some(pattern=>pattern.includes('linkedin.com')));
 assert.match(source('adapters.js'),/id:'facebook'/);
 assert.match(source('adapters.js'),/id:'linkedin'/);
 const html=source('panel.html');
 assert.match(html,/id="social-discover"[^>]*>Descobrir mais/);
 assert.match(html,/id="social-download-all"[^>]*>Baixar tudo/);
 const panel=source('panel.js');
 const discover=/async function discoverSocial\(\)\{([\s\S]*?)\n\}/.exec(panel)?.[1]||'';
 const download=/async function downloadSocialAll\(\)\{([\s\S]*?)\n\}/.exec(panel)?.[1]||'';
 assert.match(discover,/askTab\('social-discover'/);
 assert.doesNotMatch(discover,/enqueue|downloadMedia/);
 assert.match(download,/askTab\('social-capture'/);
 assert.match(download,/if\(unique\.length&&!captureResult\.cancelled\)[\s\S]*?downloadMedia\(unique,true\)/);
 assert.doesNotMatch(download,/social-discover/);
 assert.match(source('content.js'),/async function captureSocialCandidates\(message\)/);
 assert.match(source('background.js'),/const captureId=legacyCaptureId\+\(hasPosition/);
 const socialSource=source('social-inline.js');
 assert.match(socialSource,/return !!initial\.info\.identity&&current\.identity===initial\.info\.identity/);
 assert.match(socialSource,/if\(postInfo\(owner\)\.identity&&media\(owner\)\.items\.length\)/);
});
