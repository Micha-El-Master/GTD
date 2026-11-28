const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');

test('le service worker ne met en cache que des fichiers qui existent', () => {
  const src = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const assets = [...src.matchAll(/^\s+'([^']+)',?$/gm)].map((m) => m[1]).filter((a) => !a.startsWith('gtd-'));
  assert.ok(assets.length > 10);
  for (const a of assets) assert.ok(fs.existsSync(path.join(ROOT, a)), `${a} est dans le cache mais n'existe pas`);
});

test('toutes les pages HTML et tous les scripts JS sont dans le cache hors-ligne', () => {
  const src = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const files = [...fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')), ...fs.readdirSync(path.join(ROOT, 'js')).map((f) => `js/${f}`), 'css/style.css', 'manifest.json'];
  for (const f of files) assert.ok(src.includes(`'${f}'`), `${f} manque dans sw.js`);
});
