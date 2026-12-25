const { describe, it } = require('node:test');
const assert = require('node:assert');
const { binarizeIr, normalizeForEchoServer, isResponseIr, bodyFileProblem } = require('../index.js');

describe('Test Utilities', () => {
  it('binarizeIr text conversion', () => {
    const inputIR = {
      method: 'POST',
      body: { type: 'text', content: 'hello' }
    };

    const expectedIR = {
      method: 'POST',
      body: { type: 'base64', content: Buffer.from('hello', 'utf8').toString('base64') } // 'aGVsbG8='
    };

    const result = binarizeIr(inputIR);
    assert.deepEqual(result, expectedIR);
  });

  it('normalizeForEchoServer lowercases headers and handles GET body for fetch', () => {
    const expectedIR = {
      method: 'GET',
      headers: [
        { name: 'X-Custom-Header', value: 'Value' },
        { name: 'Host', value: 'localhost:8080' } // Should be deleted
      ],
      body: { type: 'text', content: 'should-be-deleted' }
    };

    const serverIR = {
      method: 'GET',
      headers: [
        { name: 'X-Custom-Header', value: 'Value' }
      ]
    };

    normalizeForEchoServer(expectedIR, serverIR, 'fetch');

    assert.deepEqual(expectedIR.headers, [
      { name: 'x-custom-header', value: 'Value' }
    ]);
    assert.strictEqual(expectedIR.body, undefined);

    assert.deepEqual(serverIR.headers, [
      { name: 'x-custom-header', value: 'Value' }
    ]);
  });

  it('binarizeIr keeps the bytes of a provided body', () => {
    const bytes = Buffer.from([0x00, 0x01, 0xfe, 0xff]);
    const result = binarizeIr({ method: 'PUT', body: { type: 'provided', file: 'x.body.bin' } }, bytes);
    assert.deepEqual(result.body, { type: 'base64', content: bytes.toString('base64') });
  });

  it('isResponseIr tells a response from a request by its status', () => {
    assert.strictEqual(isResponseIr({ status: 200, version: 'HTTP/1.1', headers: [] }), true);
    assert.strictEqual(isResponseIr({ method: 'GET', host: '', uri: '/', version: 'HTTP/1.1', headers: [] }), false);
    assert.strictEqual(isResponseIr(null), false);
  });

  it('bodyFileProblem accepts paths inside the folder and refuses the rest', () => {
    assert.strictEqual(bodyFileProblem('response.body.zip'), null);
    assert.strictEqual(bodyFileProblem('bodies/response.body.zip'), null);
    for (const bad of ['', '/etc/passwd', '../secret', 'a/../../b', './x', 'a//b', 'C:/x', 'a\\b', 7]) {
      assert.notStrictEqual(bodyFileProblem(bad), null, `should refuse ${JSON.stringify(bad)}`);
    }
  });
});
