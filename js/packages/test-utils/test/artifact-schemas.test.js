const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Ajv2020 = require('ajv/dist/2020');
const { E2E_DIR } = require('../index.js');

const ROOT = path.resolve(__dirname, '../../../..');
const load = name => JSON.parse(fs.readFileSync(path.join(ROOT, name), 'utf8'));

// The data schema refers to definitions in the IR schema, so one validator holds all three.
const ajv = new Ajv2020({ allErrors: true });
const irSchema = load('httpt-ir.schema.json');
ajv.addSchema(irSchema);
const validateMap = ajv.compile(load('httpt-map.schema.json'));
const validateData = ajv.compile(load('httpt-data.schema.json'));

const fixtureFiles = ext => fs.readdirSync(E2E_DIR).filter(f => f.endsWith(ext));
const readFixture = file => JSON.parse(fs.readFileSync(path.join(E2E_DIR, file), 'utf8'));

describe('httpt-map.schema.json', () => {
  it('accepts every fixture map', () => {
    const files = fixtureFiles('.httpt-map');
    assert.ok(files.length > 0, 'no fixture maps found');
    for (const file of files) {
      assert.ok(validateMap(readFixture(file)), `${file}: ${JSON.stringify(validateMap.errors)}`);
    }
  });

  const entry = () => ({ 'hydrated-start': 5, 'original-start': 5, 'hydrated-length': 3, 'original-length': 14 });
  const refused = {
    'a map that is an object': () => ({}),
    'an entry without a field': () => { const e = entry(); delete e['original-length']; return [e]; },
    'a negative start': () => [{ ...entry(), 'hydrated-start': -1 }],
    'a length that is a string': () => [{ ...entry(), 'hydrated-length': '3' }],
    'a start that is not a whole number': () => [{ ...entry(), 'original-start': 1.5 }],
  };
  for (const [name, make] of Object.entries(refused)) {
    it(`refuses ${name}`, () => assert.strictEqual(validateMap(make()), false));
  }

  it('accepts an empty map and an entry for injected text', () => {
    assert.ok(validateMap([]));
    assert.ok(validateMap([{ ...entry(), 'original-length': 0 }]), JSON.stringify(validateMap.errors));
  });
});

describe('httpt-data.schema.json', () => {
  it('accepts every fixture data file', () => {
    const files = fixtureFiles('.data.json');
    assert.ok(files.length > 0, 'no fixture data files found');
    for (const file of files) {
      assert.ok(validateData(readFixture(file)), `${file}: ${JSON.stringify(validateData.errors)}`);
    }
  });

  it('accepts any JSON value for a parameter, and a reference to a provided value', () => {
    const data = { name: 'Ann', count: 3, flag: false, nothing: null, prefs: { theme: 'dark' }, list: [1, 2], avatar: { provided: 0 } };
    assert.ok(validateData(data), JSON.stringify(validateData.errors));
    assert.ok(validateData({}));
  });

  const refused = {
    'data that is an array': () => [],
    'headers as an object': () => ({ headers: { Accept: '*/*' } }),
    'a header without a value': () => ({ headers: [{ name: 'Accept' }] }),
    'a body that is a string': () => ({ body: 'hello' }),
    'a body with the old type and content': () => ({ body: { type: 'text', content: 'hello' } }),
    'a body with two of the four keys': () => ({ body: { text: 'x', provided: 0 } }),
  };
  for (const [name, make] of Object.entries(refused)) {
    it(`refuses ${name}`, () => assert.strictEqual(validateData(make()), false));
  }

  it('accepts each kind of body', () => {
    for (const body of [{ text: '' }, { json: null }, { base64: 'SGVsbG8=' }, { provided: 0 }]) {
      assert.ok(validateData({ body }), `${JSON.stringify(body)}: ${JSON.stringify(validateData.errors)}`);
    }
  });
});
