const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Ajv2020 = require('ajv/dist/2020');
const { E2E_DIR } = require('../index.js');

const SCHEMA_PATH = path.resolve(__dirname, '../../../../httpt-ir.schema.json');
const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
const validate = new Ajv2020({ allErrors: true, allowUnionTypes: true }).compile(schema);

const request = () => ({ 'schema-version': '1.0', method: 'GET', host: 'api.example.com', uri: '/', headers: [] });
const response = () => ({ 'schema-version': '1.0', status: 200, headers: [] });

describe('httpt-ir.schema.json', () => {
  it('accepts every fixture IR', () => {
    const files = fs.readdirSync(E2E_DIR).filter(f => f.endsWith('.httpt-ir'));
    assert.ok(files.length > 0, 'no fixture IR files found');
    for (const file of files) {
      const ir = JSON.parse(fs.readFileSync(path.join(E2E_DIR, file), 'utf8'));
      assert.ok(validate(ir), `${file}: ${JSON.stringify(validate.errors)}`);
    }
  });

  it('accepts fields it does not name, at the root, in a body and in a header', () => {
    const ir = request();
    ir.version = 'HTTP/1.1';
    ir['recorder-note'] = { any: 'thing' };
    ir.headers.push({ name: 'Authorization', value: 'Bearer ', 'recorder-redacted': 'api-token' });
    ir.body = { type: 'provided', 'recorder-file': 'request.body.bin' };
    assert.ok(validate(ir), JSON.stringify(validate.errors));
  });

  const refused = {
    'neither a method nor a status': () => { const ir = request(); delete ir.method; return ir; },
    'both a method and a status': () => ({ ...request(), status: 200 }),
    'a response with a uri': () => ({ ...response(), uri: '/' }),
    'a response with a host': () => ({ ...response(), host: 'api.example.com' }),
    'a request without a host': () => { const ir = request(); delete ir.host; return ir; },
    'a request without a uri': () => { const ir = request(); delete ir.uri; return ir; },
    'a status that is a string': () => ({ ...response(), status: '200' }),
    'a status that is not a whole number': () => ({ ...response(), status: 200.5 }),
    'a status of two digits': () => ({ ...response(), status: 99 }),
    'no headers': () => { const ir = request(); delete ir.headers; return ir; },
    'headers as an object': () => ({ ...request(), headers: { Accept: '*/*' } }),
    'a header without a value': () => ({ ...request(), headers: [{ name: 'Accept' }] }),
    'a header with an empty name': () => ({ ...request(), headers: [{ name: '', value: 'x' }] }),
    'no schema-version': () => { const ir = request(); delete ir['schema-version']; return ir; },
    'another schema-version': () => ({ ...request(), 'schema-version': '2.0' }),
    'a body without a type': () => ({ ...request(), body: { content: 'x' } }),
    'an unknown body type': () => ({ ...request(), body: { type: 'xml', content: '<a/>' } }),
    'a text body without content': () => ({ ...request(), body: { type: 'text' } }),
    'a text body whose content is an object': () => ({ ...request(), body: { type: 'text', content: {} } }),
    'a json body whose content is a string': () => ({ ...request(), body: { type: 'json', content: '{}' } }),
    'a base64 body that is not Base64': () => ({ ...request(), body: { type: 'base64', content: 'not base64!' } }),
    'a provided body whose content is a string': () => ({ ...request(), body: { type: 'provided', content: '0' } }),
    'a provided body with a negative index': () => ({ ...request(), body: { type: 'provided', content: -1 } }),
  };

  for (const [name, make] of Object.entries(refused)) {
    it(`refuses ${name}`, () => {
      assert.strictEqual(validate(make()), false);
    });
  }

  it('accepts a provided body with no content and a bodyless response', () => {
    assert.ok(validate({ ...request(), body: { type: 'provided' } }), JSON.stringify(validate.errors));
    assert.ok(validate(response()), JSON.stringify(validate.errors));
  });
});
