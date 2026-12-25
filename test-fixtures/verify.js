const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert');
const { E2E_DIR, getFixtureBaseNames, bodyFileProblem } = require('../js/packages/test-utils/index.js');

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
      requiredFiles = ['.httpt', '.data.json', '.error.json'];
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

    // 4. Check each IR's shape as a request or a response, and claim a body kept in a file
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

      if (ir.body && ir.body.file !== undefined) {
        const problem = bodyFileProblem(ir.body.file);
        if (problem) assert.fail(`${base}.httpt-ir: body "file" ${problem}`);
        if (!fs.existsSync(path.join(E2E_DIR, ir.body.file))) {
          assert.fail(`${base}.httpt-ir: body file is missing: ${ir.body.file}`);
        }
        if (ir.body.type === 'provided' && ir.body.content !== undefined) {
          assert.fail(`${base}.httpt-ir: a provided body has "file" or "content", not both`);
        }
        claimedFiles.add(ir.body.file);
      }
    }

    // 5. Check for orphans (files that don't belong to any suite)
    const orphans = allFiles.filter(f => !claimedFiles.has(f));
    if (orphans.length > 0) {
      assert.fail(`Found orphaned or improperly named files in e2e/: ${orphans.join(', ')}`);
    }
  });
});
