const { describe, it } = require('node:test');
const assert = require('node:assert');
const { binarizeIr, normalizeForEchoServer, isResponseIr, mapProblem } = require('../index.js');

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

  it('mapProblem accepts a map that fits and says what is wrong with one that does not', () => {
    const template = 'GET /{{ id | url }}\nHost: {{ host | raw }}\n';
    const resolved = 'GET /a%20b\nHost: example.com\nX-Added: 1\n';
    const map = [
      { 'hydrated-start': 5, 'original-start': 5, 'hydrated-length': 5, 'original-length': 14 },
      { 'hydrated-start': 17, 'original-start': 26, 'hydrated-length': 11, 'original-length': 16 },
      { 'hydrated-start': 29, 'original-start': 43, 'hydrated-length': 11, 'original-length': 0 }
    ];
    assert.strictEqual(mapProblem(template, resolved, map), null);
    assert.strictEqual(mapProblem('plain\n', 'plain\n', []), null);

    const shifted = map.map((e, i) => (i === 0 ? { ...e, 'original-start': 4, 'hydrated-start': 4 } : e));
    assert.match(mapProblem(template, resolved, shifted), /not exactly one tag/);
    assert.match(mapProblem(template, resolved, map.slice(0, 2)), /after the last entry differs/);
    assert.match(mapProblem(template, resolved, map.slice(1)), /a tag before it has no entry/);
    assert.match(mapProblem(template, resolved, []), /a tag after the last entry has no entry/);
    assert.match(mapProblem('plain\n', 'other\n', []), /differs/);
  });
});
