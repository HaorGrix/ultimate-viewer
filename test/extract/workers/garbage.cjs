// Test double: a worker that answers with malformed outcomes.
const { parentPort } = require('node:worker_threads');
parentPort.on('message', (m) => parentPort.postMessage({ id: m.id, outcome: { ok: 'yes' } }));
