const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('slider de imagens oferece 100–1000 e acima de 1000; nova instalação mantém filtro desligado', () => {
  const html = fs.readFileSync(path.join(root, 'panel.html'), 'utf8');
  const panel = fs.readFileSync(path.join(root, 'panel.js'), 'utf8');
  assert.match(html, /id="web-image-size" type="range" min="0" max="10" step="1" value="0"/);
  assert.match(html, /100 · 200 · 300 · 400 · 500 · 600 · 700 · 800 · 900 · 1000 · acima de 1000/);
  assert.match(html, /id="web-image-filter" type="checkbox"(?! checked)/);
  assert.match(panel, /const imageSizes=\[100,200,300,400,500,600,700,800,900,1000,1001\]/);
  assert.match(panel, /chrome\.storage\.local\.get\(\['webHoverOptions'\]\)/);
});

test('preferências antigas de imagem são mapeadas sem perder 1000 e acima de 1000', () => {
  const panel = fs.readFileSync(path.join(root, 'panel.js'), 'utf8');
  const fn = panel.match(/function imageSizeIndex\(minimum\)\{[^}]+\}/)?.[0];
  assert.ok(fn, 'o mapeamento de limites persistidos precisa existir');
  const indexFor = new Function('minimum', `const imageSizes=[100,200,300,400,500,600,700,800,900,1000,1001];${fn};return imageSizeIndex(minimum);`);
  assert.equal(indexFor(0), 0);
  assert.equal(indexFor(100), 0);
  assert.equal(indexFor(540), 4);
  assert.equal(indexFor(1000), 9);
  assert.equal(indexFor(1200), 10);
});
