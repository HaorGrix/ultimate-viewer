// Test double: a worker that accepts requests and never answers.
const { parentPort } = require('node:worker_threads');
parentPort.on('message', () => undefined);
