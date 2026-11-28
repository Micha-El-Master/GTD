// Charge les scripts de l'application dans un contexte isolé (sans navigateur) avec un faux LocalStorage
// et une date « maintenant » fixe, pour tester la logique métier de façon déterministe.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const FILES = ['js/storage.js', 'js/gtd.js'];

function createApp({ now = new Date(2026, 10, 18, 12, 0, 0), store = {} } = {}) {
  const fixed = now.getTime();
  class FakeDate extends Date {
    constructor(...args) {
      if (args.length) super(...args);
      else super(fixed);
    }
    static now() {
      return fixed;
    }
  }

  const sandbox = {
    console,
    Date: FakeDate,
    window: {},
    document: { addEventListener: () => {} },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => {
        if (store.__failWrites === true) throw new Error('Quota de stockage dépassé');
        store[k] = String(v);
      },
      removeItem: (k) => {
        delete store[k];
      },
      get length() {
        return Object.keys(store).length;
      },
      key: (i) => Object.keys(store)[i] ?? null,
    },
    Blob,
    File,
    Response,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    CompressionStream,
    DecompressionStream,
    URL,
    navigator: {},
  };
  const context = vm.createContext(sandbox);
  FILES.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), context, { filename: f }));

  return {
    store,
    sandbox, // pour injecter des fonctions (faux fetch) dans le contexte isolé
    // Les valeurs retournées sont clonées : les tableaux/objets d'un autre contexte ne se comparent pas en mode strict.
    run: (code) => {
      const clone = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
      const result = vm.runInContext(code, context);
      return result && typeof result.then === 'function' ? result.then(clone) : clone(result);
    },
    set(key, value) {
      store[key] = typeof value === 'string' ? value : JSON.stringify(value);
    },
  };
}

// Élément de test complet (valide pour l'import) avec surcharges.
let seq = 0;
function item(patch = {}) {
  seq += 1;
  return {
    id: `i${seq}`,
    title: `Élément ${seq}`,
    notes: '',
    status: 'next',
    context: null,
    timeMin: null,
    energy: null,
    projectId: null,
    waitingFor: null,
    waitingSince: null,
    dueDate: null,
    reviewAt: null,
    createdAt: `2026-11-0${(seq % 9) + 1}T10:00:00.000Z`,
    doneAt: null,
    ...patch,
  };
}

function project(patch = {}) {
  seq += 1;
  return { id: `p${seq}`, title: `Projet ${seq}`, outcome: '', status: 'active', areaId: null, goalId: null, createdAt: '2026-11-01T10:00:00.000Z', doneAt: null, ...patch };
}

module.exports = { createApp, item, project, ROOT };
