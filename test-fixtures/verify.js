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
      const fromMap = JSON.parse(fs.readFileSync(mapPath, 'utf-8'))
        .filter((entry) => entry['original-length'] > 0)
        .map((entry) => [entry['original-start'], entry['original-length']]);
      assert.deepStrictEqual(fromMap, tags.map((tag) => [tag.start, tag.length]), `${base}: the map's entries are not the template's tags`);
    }
  });
});
