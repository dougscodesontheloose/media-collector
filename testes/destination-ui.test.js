const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');

test('Downloads toggle cannot remain visually checked after an unavailable-helper failure',()=>{
 const panel=fs.readFileSync(path.join(root,'panel.js'),'utf8');
 assert.match(panel,/\$\('destination-downloads'\)\.disabled=!nativeDestination/);
 assert.match(panel,/\$\('destination-downloads'\)\.checked=result\.destination\?\.isDownloads===true/);
 assert.match(panel,/try\{await askWorker\('destination-downloads',[\s\S]*?finally\{await refreshDestination\(\);\}/);
});

test('recuperação do Native Messaging continua acionável sem auxiliar e mostra diagnóstico do host e da ID',()=>{
 const panel=fs.readFileSync(path.join(root,'panel.js'),'utf8');
 const html=fs.readFileSync(path.join(root,'panel.html'),'utf8');
 const worker=fs.readFileSync(path.join(root,'background.js'),'utf8');
 assert.match(panel,/\$\('destination-choose'\)\.disabled=false/);
 assert.match(panel,/if\(!nativeDestination\)\{\$\('destination-recovery'\)\.hidden=false;\$\('destination-recovery'\)\.open=true/);
 assert.match(panel,/result\.nativeError\|\|result\.error/);
 assert.match(panel,/destination-install-command'\)\.textContent=`python3 -B native\/install\.py --browser \$\{browser\} --extension-id \$\{extensionId\}`/);
 assert.match(html,/id="destination-recheck"/);
 assert.match(html,/id="destination-copy-command"/);
 assert.match(worker,/nativeError=safeNativeDiagnostic\(error\)/);
 assert.match(worker,/const safeNativeDiagnostic=value=>/);
});

test('fallback offers distinct saved-destination and one-item browser actions',()=>{
 const html=fs.readFileSync(path.join(root,'panel.html'),'utf8');
 const panel=fs.readFileSync(path.join(root,'panel.js'),'utf8');
 const worker=fs.readFileSync(path.join(root,'background.js'),'utf8');
 assert.match(html,/id="fallback-browser"[^>]*>Tentar publicar no destino salvo/);
 assert.match(html,/id="fallback-saveas"[^>]*>Escolher destino no navegador/);
 assert.match(panel,/askWorker\('browser-fallback-confirm'\)/);
 assert.match(panel,/askWorker\('browser-save-as-confirm'\)/);
 assert.match(worker,/current\.item\.destination=\{mode:'ask',explicit:true\}/);
 assert.match(worker,/current\.stageId=null/);
 assert.match(worker,/fallbackCanStage/);
});

test('resultado nativo desconhecido fica visivelmente pausado sem opção de repetir',()=>{
 const html=fs.readFileSync(path.join(root,'panel.html'),'utf8');
 const panel=fs.readFileSync(path.join(root,'panel.js'),'utf8');
 const worker=fs.readFileSync(path.join(root,'background.js'),'utf8');
 assert.match(html,/id="stream-uncertain-panel"[\s\S]*?Verifique a pasta de destino antes de iniciar outra tentativa/);
 assert.match(panel,/const unknownStream=job\?\.current\?\.streamPending===true&&job\?\.current\?\.streamStatus==='unknown'/);
 assert.match(panel,/disabled=!active\|\|awaitingFallback\|\|unknownStream/);
 assert.match(worker,/if\(result\.status==='unknown'\)\{\s*job\.status='paused'/);
 assert.match(worker,/if\(job\.current\?\.streamPending&&job\.current\.streamStatus==='unknown'\)throw Error/);
});
