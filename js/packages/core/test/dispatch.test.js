const fs = require('node:fs');
const { Readable } = require('node:stream');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const { dispatchFetch } = require('../src/dispatch.js');
const { bodyKind } = require('../src/body-kind.js');
const { createEchoServer, binarizeIr, loadE2eFixtures, normalizeForEchoServer, isResponseIr } = require('@httpt/test-utils');

describe('E2E fixtures execution against echo server', () => {
  let serverObj;
  let port;

  before(async () => {
    serverObj = await createEchoServer();
    port = serverObj.port;
  });

  after(async () => {
    if (serverObj) {
      await serverObj.close();
    }
  });

  const fixtures = loadE2eFixtures();

  for (const fixture of fixtures) {
    if (fixture.error) continue;
    if (isResponseIr(fixture.ir)) continue; // a response is not dispatched
    const nameToLog = fixture.irFile || fixture.baseName;
    it(`should execute ${nameToLog} correctly`, async () => {
      const { irFile, ir, streamContent, streamFilePath } = fixture;

      // Override host to point to our local echo server
      ir.host = `localhost:${port}`;

      let bodyStream = null;

      if (streamFilePath) {
        // Provide a live Web Stream to dispatchFetch (Node fetch requires Web Streams)
        bodyStream = Readable.toWeb(fs.createReadStream(streamFilePath));
      }

      const requestPromise = serverObj.nextRequest();

      // Execute the IR payload
      const res = await dispatchFetch(ir, 'http', bodyStream);
      const serverIR = await res.json();

      // The echo server transforms the payload into a base64 IR format.
      // We use binarizeIr to transform our source IR into that same expected format.
      const expectedIR = binarizeIr(ir, streamContent);

      normalizeForEchoServer(expectedIR, serverIR, 'fetch');

      assert.deepEqual(serverIR, expectedIR, `E2E fixture execution failed for: ${irFile}`);
    });
  }

  it('should refuse to dispatch a response IR', async () => {
    const responseIr = { 'schema-version': '1.0', status: 200, version: 'HTTP/1.1', headers: [] };
    await assert.rejects(() => dispatchFetch(responseIr, 'http'), TypeError);
  });

  it('bodyKind goes by the key that is present, not by its value', () => {
    assert.strictEqual(bodyKind({ text: '' }), 'text');
    assert.strictEqual(bodyKind({ json: null }), 'json');
    assert.strictEqual(bodyKind({ base64: '' }), 'base64');
    assert.strictEqual(bodyKind({ provided: 0, 'recorder-file': 'x.bin' }), 'provided');
    assert.throws(() => bodyKind({}), TypeError);
    assert.throws(() => bodyKind({ type: 'text', content: 'x' }), TypeError);
    assert.throws(() => bodyKind({ text: 'x', json: null }), TypeError);
  });
});
