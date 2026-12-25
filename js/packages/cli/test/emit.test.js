const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { dispatchCurl } = require('../src/commands/emit.js');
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

      ir.host = `localhost:${port}`;

      let bodyStream = null;

      if (streamFilePath) {
        bodyStream = fs.createReadStream(streamFilePath);
      }

      const requestPromise = serverObj.nextRequest();

      const p = dispatchCurl(ir, 'http', bodyStream);

      const serverIR = await requestPromise;
      await p;

      const expectedIR = binarizeIr(ir, streamContent);

      normalizeForEchoServer(expectedIR, serverIR, 'curl');

      assert.deepEqual(serverIR, expectedIR, `E2E fixture execution failed for: ${irFile}`);
    });
  }

  it('should refuse to dispatch a response IR', async () => {
    const responseIr = { 'schema-version': '1.0', status: 200, version: 'HTTP/1.1', headers: [] };
    await assert.rejects(() => dispatchCurl(responseIr, 'http'), TypeError);
  });
});
