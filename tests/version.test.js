const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');

test('la version affichée correspond au cache du service worker (à changer ensemble)', () => {
  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const shown = app.match(/const APP_VERSION = '(\d+)'/);
  const cache = sw.match(/const CACHE_NAME = 'gtd-v(\d+)'/);
  assert.ok(shown, 'APP_VERSION introuvable dans app.js');
  assert.ok(cache, 'CACHE_NAME introuvable dans sw.js');
  assert.equal(shown[1], cache[1], 'APP_VERSION et CACHE_NAME doivent avoir le même numéro');
});
