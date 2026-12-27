const { describe, it } = require('node:test');
const assert = require('node:assert');
const { binarizeIr, normalizeForEchoServer, isResponseIr, mapProblem, resolvedProblem, templateTags } = require('../index.js');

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

  it('mapProblem accepts a body moved to a stream, and only from the end of the head', () => {
    const template = 'POST /\nHost: h\n\n{"photo":"{{ photo | stream-as-base64 }}"}\n';
    const resolved = 'POST /\nHost: h\n:httpt-body-type: provided\n';
    const moved = (start) => [
      { 'hydrated-start': 15, 'original-start': 15, 'hydrated-length': 27, 'original-length': 0 },
      { 'hydrated-start': 42, 'original-start': start, 'hydrated-length': 0, 'original-length': template.length - start },
    ];
    assert.strictEqual(mapProblem(template, resolved, moved(15)), null);
    assert.match(mapProblem(template, resolved, moved(16)), /differs|not exactly one tag|hydrated-start/);
  });

  it('templateTags finds the tags of a well-formed template', () => {
    const text = 'GET /users/{{ user-id | url }}\nHost: {{host|raw}}\n\n{"a":{"b":"{{ name | json-string | raw }}"}}\n';
    const { tags, problem } = templateTags(text);
    assert.strictEqual(problem, null);
    assert.deepStrictEqual(tags.map((t) => [text.substr(t.start, t.length), t.parameter, t.functions]), [
      ['{{ user-id | url }}', 'user-id', ['url']],
      ['{{host|raw}}', 'host', ['raw']],
      ['{{ name | json-string | raw }}', 'name', ['json-string', 'raw']],
    ]);
  });

  it('templateTags reads paths into nested values', () => {
    const { tags, problem } = templateTags('{{ user.address.city | raw }} {{ user.tags.0 | url }} {{ headers-count | raw }}');
    assert.strictEqual(problem, null);
    assert.deepStrictEqual(tags.map((t) => t.parameter), ['user.address.city', 'user.tags.0', 'headers-count']);
  });

  it('templateTags reads string literals', () => {
    const literal = templateTags(`{{ '{{' | raw }} and {{ "it's }}" | raw }}`);
    assert.strictEqual(literal.problem, null);
    assert.deepStrictEqual(literal.tags.map((t) => [t.parameter, t.literal]), [['{{', true], ["it's }}", true]]);
  });

  it('templateTags refuses malformed templates', () => {
    const bad = {
      'GET /{{ user-id | raw': /not a tag/,
      'GET /{{ user-id }}': /not a tag/,
      'GET /{{ user-id | shout }}': /not a tag/,
      'GET /{{ user-id | rawish }}': /not a tag/,
      'GET /{{ user-id | RAW }}': /not a tag/,
      'GET /{{ 1st | raw }}': /not a tag/,
      'GET /{{ 0.id | raw }}': /not a tag/,
      'GET /{{ user..id | raw }}': /not a tag/,
      'GET /{{ user. | raw }}': /not a tag/,
      'GET /{{ .user | raw }}': /not a tag/,
      'X: {{ headers | raw }}': /cannot read "headers"/,
      'X: {{ headers.0.value | raw }}': /cannot read "headers"/,
      'X: {{ body.json.id | raw }}': /cannot read "body"/,
      'GET /{{ user id | raw }}': /not a tag/,
      'GET /{{ user-id\n| raw }}': /not a tag/,
      'GET /{{ {{ a | raw }} | raw }}': /not a tag/,
      'GET /{{ a | url(1) }}': /not a tag/,
      'x {{- raw -}} y {{- endraw -}}': /not a tag/,
      'a\nb {{ }}': /^line 2, index 4/,
    };
    for (const [text, expected] of Object.entries(bad)) assert.match(templateTags(text).problem ?? 'no problem found', expected, JSON.stringify(text));
  });

  it('resolvedProblem accepts well-formed resolved templates', () => {
    const good = [
      'GET /\n',
      'GET /',
      'GET / HTTP/1.1\n\n',
      'GET /api/items?page=2 HTTP/2\nHost: api.example.com\nX-Empty:\nAccept:  */*  \n',
      'POST /a HTTP/1.1\r\nHost: h\r\n\r\nbody with\n\nits own blank line\n',
      'POST /a\nHost: h\n:HTTPT-Body-Type: json\n\n{"a": 1}\n',
      'OPTIONS * HTTP/1.1\nHost: h\n',
      '200\n',
      'HTTP/1.1 204\nETag: "v42"\n',
      'HTTP/2 200 \ncontent-type: text/plain\n\nok\n',
      'HTTP/1.1 404 Not Found\n\nnothing: here is not a header\n',
    ];
    for (const text of good) assert.strictEqual(resolvedProblem(text), null, JSON.stringify(text));
  });

  it('resolvedProblem says what is wrong with a malformed one', () => {
    assert.match(resolvedProblem('GET /my path\nHost: h\n'), /third token on a Request-Line must be an HTTP version/);
    assert.match(resolvedProblem('GET /path HTTPS/1.1\n'), /must be an HTTP version/);
    assert.match(resolvedProblem('GET /path HTTP/1.1 extra\n'), /a method, a target and an optional version/);
    assert.match(resolvedProblem('GET\nHost: h\n'), /a method, a target and an optional version/);
    assert.match(resolvedProblem('G(ET /\n'), /not a method/);
    assert.match(resolvedProblem('GET https://api.example.com/v1 HTTP/1.1\nHost: api.example.com\n'), /not an absolute URI/);
    assert.match(resolvedProblem('GET api/items\n'), /starts with "\/"/);
    assert.match(resolvedProblem(' GET /\n'), /no space at its start or end/);
    assert.match(resolvedProblem('HTTP/1.1 20\n'), /not a Status-Line/);
    assert.match(resolvedProblem('HTTP/1.1\n'), /not a Status-Line/);
    assert.match(resolvedProblem('GET /\nno colon here\n'), /line 2: not a header line/);
    assert.match(resolvedProblem('GET /\nBad Name: x\n'), /line 2: not a header line/);
    assert.match(resolvedProblem('GET /\nHost : h\n'), /line 2: not a header line/);
    assert.match(resolvedProblem('GET /\nHost: h\n:httpt-body-type: xml\n'), /line 3: not a body type/);
    assert.match(resolvedProblem('GET /\n:httpt-body-type: json\n:httpt-body-type: json\n\n{}\n'), /more than once/);
  });
});
