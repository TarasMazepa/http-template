const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert');
const { E2E_DIR, getFixtureBaseNames, mapProblem, resolvedProblem, templateTags } = require('../js/packages/test-utils/index.js');

describe('E2E Matrix Validation', () => {
  it('should verify all required files exist and are well-formed', () => {
    const allFiles = fs.readdirSync(E2E_DIR).filter(f => f !== 'readme.md' && f !== 'test-matrix.md');
    const claimedFiles = new Set();

    // 1. Identify all suites by their .httpt template
    const baseNames = getFixtureBaseNames();

  // 2. Verify each suite
  for (const base of baseNames) {
    const isErrorFixture = fs.existsSync(path.join(E2E_DIR, `${base}.error.json`));
    let requiredFiles = ['.httpt', '.data.json', '.httpt-r', '.httpt-ir', '.httpt-map'];
    if (isErrorFixture) {
      // An error of the parse stage happens after hydration, so its fixture has the hydrated text and the map.
      const error = JSON.parse(fs.readFileSync(path.join(E2E_DIR, `${base}.error.json`), 'utf-8'));
      if (!['hydrate', 'parse'].includes(error.stage)) assert.fail(`${base}.error.json: "stage" must be "hydrate" or "parse"`);
      requiredFiles = error.stage === 'parse' ? ['.httpt', '.data.json', '.httpt-r', '.httpt-map', '.error.json'] : ['.httpt', '.data.json', '.error.json'];
      claimedFiles.add(`${base}.error.json`);
    }

    const jsonFiles = ['.data.json', '.httpt-ir', '.httpt-map', '.error.json'];

      for (const ext of requiredFiles) {
        const fileName = `${base}${ext}`;
        const filePath = path.join(E2E_DIR, fileName);
        claimedFiles.add(fileName);

        if (!fs.existsSync(filePath)) {
          assert.fail(`Missing required file: ${fileName}`);
        } else if (jsonFiles.includes(ext)) {
          try {
            JSON.parse(fs.readFileSync(filePath, 'utf-8'));
          } catch (e) {
            assert.fail(`Invalid JSON in ${fileName}: ${e.message}`);
          }
        }
      }

      // 3. Claim stream files for each required file (e.g., 006-post-provided.httpt-ir-provided-stream-0)
      for (const ext of requiredFiles) {
        const fileName = `${base}${ext}`;
        const streamRegex = new RegExp(`^${fileName.replace(/\./g, '\\.')}-provided-stream-\\d+$`);
        const streamFiles = allFiles.filter(f => streamRegex.test(f));
        streamFiles.forEach(f => {
          claimedFiles.add(f);
        });
      }
    }

    // 4. Check each IR's shape as a request or a response
    for (const base of baseNames) {
      const irPath = path.join(E2E_DIR, `${base}.httpt-ir`);
      if (!fs.existsSync(irPath)) continue;
      const ir = JSON.parse(fs.readFileSync(irPath, 'utf-8'));

      const isRequest = ir.method !== undefined;
      const isResponse = ir.status !== undefined;
      if (isRequest === isResponse) {
        assert.fail(`${base}.httpt-ir must have exactly one of "method" and "status"`);
      }
      if (isResponse) {
        if (!Number.isInteger(ir.status)) assert.fail(`${base}.httpt-ir: "status" must be an integer`);
        for (const field of ['uri', 'host', 'reason', 'type']) {
          if (ir[field] !== undefined) assert.fail(`${base}.httpt-ir: a response has no "${field}"`);
        }
      }
    }

    // 5. Check for orphans (files that don't belong to any suite)
    const orphans = allFiles.filter(f => !claimedFiles.has(f));
    if (orphans.length > 0) {
      assert.fail(`Found orphaned or improperly named files in e2e/: ${orphans.join(', ')}`);
    }
  });

  it('should have an Index Shift Map that fits each template and its resolved text', () => {
    for (const base of getFixtureBaseNames()) {
      const mapPath = path.join(E2E_DIR, `${base}.httpt-map`);
      if (!fs.existsSync(mapPath)) continue;
      const template = fs.readFileSync(path.join(E2E_DIR, `${base}.httpt`), 'utf-8');
      const resolved = fs.readFileSync(path.join(E2E_DIR, `${base}.httpt-r`), 'utf-8');
      const problem = mapProblem(template, resolved, JSON.parse(fs.readFileSync(mapPath, 'utf-8')));
      if (problem) assert.fail(`${base}.httpt-map: ${problem}`);
    }
  });

  it('should end each text body in .httpt-r with one newline that the IR leaves out', () => {
    for (const base of getFixtureBaseNames()) {
      const irPath = path.join(E2E_DIR, `${base}.httpt-ir`);
      if (!fs.existsSync(irPath)) continue;
      const ir = JSON.parse(fs.readFileSync(irPath, 'utf-8'));
      if (!ir.body || !Object.hasOwn(ir.body, 'text')) continue;
      const resolved = fs.readFileSync(path.join(E2E_DIR, `${base}.httpt-r`), 'utf-8');
      const boundary = resolved.indexOf('\n\n');
      assert.ok(boundary >= 0, `${base}.httpt-r: no blank line before the body`);
      assert.strictEqual(resolved.slice(boundary + 2), ir.body.text + '\n', `${base}: the body in .httpt-r is not the IR's text followed by one newline`);
    }
  });

  it('should have a .httpt-r that is well formed by the grammar in httpt-r.abnf', () => {
    for (const base of getFixtureBaseNames()) {
      const resolvedPath = path.join(E2E_DIR, `${base}.httpt-r`);
      if (!fs.existsSync(resolvedPath)) continue;
      const problem = resolvedProblem(fs.readFileSync(resolvedPath, 'utf-8'));
      // A fixture for an error of the parse stage holds a text the grammar must refuse.
      const errorPath = path.join(E2E_DIR, `${base}.error.json`);
      if (fs.existsSync(errorPath)) {
        if (!problem) assert.fail(`${base}.httpt-r: expected a text the grammar refuses, but it is well formed`);
        continue;
      }
      if (problem) assert.fail(`${base}.httpt-r: ${problem}`);
    }
  });

  it('should have a stream file for every "provided" reference in a data file or an IR', () => {
    for (const base of getFixtureBaseNames()) {
      for (const ext of ['.data.json', '.httpt-ir']) {
        const filePath = path.join(E2E_DIR, `${base}${ext}`);
        if (!fs.existsSync(filePath)) continue;
        const value = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        // A reference is a body, or a parameter of the data, that is an object with the one key "provided".
        const candidates = ext === '.data.json' ? Object.values(value) : [value.body];
        for (const candidate of candidates) {
          if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
          if (Object.keys(candidate).length !== 1 || !Number.isInteger(candidate.provided)) continue;
          const streamFile = `${base}${ext}-provided-stream-${candidate.provided}`;
          if (!fs.existsSync(path.join(E2E_DIR, streamFile))) assert.fail(`Missing stream file: ${streamFile}`);
        }
      }
    }
  });

  it('contracts.md names only fixtures that exist, and every fixture is named by a rule', () => {
    const contracts = fs.readFileSync(path.join(__dirname, '../contracts.md'), 'utf-8');
    const numbers = new Set(getFixtureBaseNames().map((base) => base.slice(0, 3)));
    const cited = new Set();
    // A rule names its cases as "*Fixtures: 001, 002 (a note).*": the numbers stand before any note in brackets.
    const lists = [...contracts.matchAll(/\*Fixtures: ([^*(]*)/g)].map((m) => m[1]);
    // A table names them in its column headed "Fixtures".
    let column = -1;
    for (const line of contracts.split('\n')) {
      const cells = line.trim().startsWith('|') ? line.trim().split('|').slice(1, -1).map((cell) => cell.trim()) : null;
      if (!cells) {
        column = -1;
      } else if (cells.includes('Fixtures')) {
        column = cells.indexOf('Fixtures');
      } else if (column !== -1 && cells[column] !== undefined) {
        lists.push(cells[column]);
      }
    }
    for (const list of lists) {
      for (const number of list.match(/\b[0-9]{3}\b/g) || []) {
        if (!numbers.has(number)) assert.fail(`contracts.md names fixture ${number}, which does not exist`);
        cited.add(number);
      }
    }
    const unnamed = [...numbers].filter((number) => !cited.has(number)).sort();
    assert.deepStrictEqual(unnamed, [], 'fixtures that no rule in contracts.md names');
  });

  it('.httpt is well formed by the grammar in httpt.abnf, and its tags are the ones the map names', () => {
    for (const base of getFixtureBaseNames()) {
      const { tags, problem } = templateTags(fs.readFileSync(path.join(E2E_DIR, `${base}.httpt`), 'utf-8'));
      // A fixture for a TemplateSyntaxError holds a template the grammar must refuse.
      const errorPath = path.join(E2E_DIR, `${base}.error.json`);
      const error = fs.existsSync(errorPath) ? JSON.parse(fs.readFileSync(errorPath, 'utf-8')) : null;
      if (error && error.name === 'TemplateSyntaxError') {
        if (!problem) assert.fail(`${base}.httpt: expected a template the grammar refuses, but it is well formed`);
        continue;
      }
      if (problem) assert.fail(`${base}.httpt: ${problem}`);

      // Every tag makes one map entry, at the tag's place and of the tag's length.
      const mapPath = path.join(E2E_DIR, `${base}.httpt-map`);
      if (!fs.existsSync(mapPath)) continue;
      // The exception is a body moved to a stream: one entry with nothing in its place takes it whole, tags included.
      const entries = JSON.parse(fs.readFileSync(mapPath, 'utf-8')).filter((entry) => entry['original-length'] > 0);
      const last = entries[entries.length - 1];
      const movedFrom = last && last['hydrated-length'] === 0 && !tags.some((tag) => tag.start === last['original-start'] && tag.length === last['original-length'])
        ? last['original-start'] : Infinity;
      const fromMap = entries.filter((entry) => entry['original-start'] < movedFrom || entry !== last).map((entry) => [entry['original-start'], entry['original-length']]);
      const outside = tags.filter((tag) => tag.start < movedFrom);
      assert.deepStrictEqual(fromMap, outside.map((tag) => [tag.start, tag.length]), `${base}: the map's entries are not the template's tags`);
      if (movedFrom !== Infinity) {
        const inside = tags.filter((tag) => tag.start >= movedFrom);
        if (!inside.some((tag) => tag.functions.some((f) => f.startsWith('stream-as-')))) assert.fail(`${base}: the map moves the body to a stream, but no tag in the body reads one`);
        const resolved = fs.readFileSync(path.join(E2E_DIR, `${base}.httpt-r`), 'utf-8');
        if (!/^:httpt-body-type:[ \t]*provided[ \t]*$/im.test(resolved)) assert.fail(`${base}.httpt-r: a body moved to a stream needs ":httpt-body-type: provided"`);
        // The expected stream holds the Base64 of each input stream that a stream-as-base64 tag reads.
        const data = JSON.parse(fs.readFileSync(path.join(E2E_DIR, `${base}.data.json`), 'utf-8'));
        const expected = fs.readFileSync(path.join(E2E_DIR, `${base}.httpt-ir-provided-stream-0`));
        for (const tag of inside.filter((t) => t.functions[0] === 'stream-as-base64')) {
          const input = fs.readFileSync(path.join(E2E_DIR, `${base}.data.json-provided-stream-${data[tag.parameter].provided}`));
          if (!expected.includes(input.toString('base64'))) assert.fail(`${base}: the expected body does not hold the Base64 of the stream "${tag.parameter}"`);
        }
      }
    }
  });
});
