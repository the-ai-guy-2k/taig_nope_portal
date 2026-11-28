'use strict';

/* PLACEHOLDER — real database (engine-match, Nov 28).
   DORMANT by design: this module migrates no data and connects to
   nothing. The live store is the JSON file (nebula_local/giggit.json)
   — load()/save() on every call — and it stays live through the
   January pretend-money test.
   This is the swap point for later: the interface a MySQL or
   Postgres layer must satisfy before the store can move off the
   file. The real adapters are stubs that refuse until a migration
   is planned, run, and verified — live data is never moved by
   accident. */

const DATA_LAYER_KINDS = ['json-file', 'mysql', 'postgres'];

function getDataLayerInfo() {
  return {
    live: 'json-file',
    livePath: 'nebula_local/giggit.json',
    note: 'The live store is the JSON file. MySQL / Postgres are placeholder adapters — no migration has run.',
    adapters: [
      { kind: 'json-file', status: 'live' },
      { kind: 'mysql', status: 'placeholder — not implemented' },
      { kind: 'postgres', status: 'placeholder — not implemented' },
    ],
  };
}

/* The factory. 'json-file' returns a descriptor of the live behaviour
   (it does NOT rewire the store — giggitStore.js owns load/save).
   Anything else refuses: no silent migration, no half-moved data. */
function createDataLayer(kind) {
  const name = String(kind || '').toLowerCase();
  if (name === 'json-file') {
    return {
      kind: 'json-file',
      status: 'live',
      loadSave: 'load()/save() on every call (giggitStore.js)',
      note: 'Descriptor only — the store is not rewired by this module.',
    };
  }
  if (DATA_LAYER_KINDS.includes(name)) {
    throw new Error(`Data layer "${name}" is a placeholder — no migration has run. Live data stays in the JSON file.`);
  }
  throw new Error(`Unknown data layer "${kind}" — kinds are: ${DATA_LAYER_KINDS.join(', ')}.`);
}

module.exports = {
  DATA_LAYER_KINDS,
  getDataLayerInfo,
  createDataLayer,
};
