const { describe, it } = require('node:test');
const assert = require('node:assert');
const { binarizeIr, normalizeForEchoServer, isResponseIr } = require('../index.js');

describe('Test Utilities', () => {
  it('binarizeIr text conversion', () => {
    const inputIR = {
      method: 'POST',
      body: { text: 'hello' }
    };

    const expectedIR = {
      method: 'POST',
      body: { base64: Buffer.from('hello', 'utf8').toString('base64') } // 'aGVsbG8='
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
      body: { text: 'should-be-deleted' }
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
    const result = binarizeIr({ method: 'PUT', body: { provided: 0 } }, bytes);
    assert.deepEqual(result.body, { base64: bytes.toString('base64') });
  });

  it('isResponseIr tells a response from a request by its status', () => {
    assert.strictEqual(isResponseIr({ status: 200, headers: [] }), true);
    assert.strictEqual(isResponseIr({ method: 'GET', host: '', uri: '/', headers: [] }), false);
    assert.strictEqual(isResponseIr(null), false);
  });
});
