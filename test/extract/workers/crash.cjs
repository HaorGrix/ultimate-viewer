// Test double: a worker that throws on the first request.
const { parentPort } = require('node:worker_threads');
parentPort.on('message', () => {
    throw new Error('simulated crash');
});
