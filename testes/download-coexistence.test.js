const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('o service worker não registra interceptador global de nomes de downloads', () => {
  const background = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
  assert.doesNotMatch(background, /onDeterminingFilename\s*(?:\?\.)?\s*(?:\.\s*)?addListener/);
});
