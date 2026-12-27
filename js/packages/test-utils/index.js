const http = require('node:http');
const { Buffer } = require('node:buffer');
const fs = require('node:fs');
const path = require('node:path');

const E2E_DIR = path.resolve(__dirname, '../../../test-fixtures/e2e');

const IGNORED_HEADERS = ['host', 'connection', 'accept', 'accept-language', 'sec-fetch-mode', 'user-agent', 'accept-encoding', 'content-length', 'content-type', 'transfer-encoding'];

/**
 * Starts an HTTP echo server on a random port.
 * Returns a server object with a method `getCapturedRequest()` that waits for a request,
 * parses it into httpt-ir format, and resolves it.
 */
function createEchoServer() {
  let resolvers = [];

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks);

      const ir = {
        'schema-version': '1.0',
        method: req.method,
        host: req.headers.host || '',
        uri: req.url,
        headers: []
      };

      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i];
        if (!IGNORED_HEADERS.includes(name.toLowerCase())) {
           ir.headers.push({ name: req.rawHeaders[i], value: req.rawHeaders[i + 1] });
        }
      }

      if (rawBody.length > 0) {
        ir.body = {
          base64: rawBody.toString('base64')
        };
      }

      const resolve = resolvers.shift();
      if (resolve) resolve(ir);

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(ir));
    });
  });

  return new Promise(resolve => {
    server.listen(0, () => {
      resolve({
        server,
        port: server.address().port,
        close: () => new Promise(r => server.close(r)),
        nextRequest: () => new Promise(res => resolvers.push(res))
      });
    });
  });
}

function binarizeIr(ir, providedContent = null) {
  const result = JSON.parse(JSON.stringify(ir));

  if (result.body) {
let rawBuffer;
    if (Object.hasOwn(result.body, 'text')) {
      rawBuffer = Buffer.from(result.body.text, 'utf8');
    } else if (Object.hasOwn(result.body, 'json')) {
      rawBuffer = Buffer.from(JSON.stringify(result.body.json), 'utf8');
    } else if (Object.hasOwn(result.body, 'base64')) {
      rawBuffer = Buffer.from(result.body.base64, 'base64');
    } else if (Object.hasOwn(result.body, 'provided')) {
      rawBuffer = providedContent ? Buffer.from(providedContent) : Buffer.alloc(0);
    } else {
      rawBuffer = Buffer.alloc(0);
    }

    if (rawBuffer.length > 0) {
      result.body = {
        base64: rawBuffer.toString('base64')
      };
    } else {
      delete result.body;
    }
  }
  return result;
}

/**
 * An IR describes a response when it has a `status`, and a request when it has a `method`.
 */
function isResponseIr(ir) {
  return ir !== null && typeof ir === 'object' && ir.status !== undefined;
}

/**
 * Says why an Index Shift Map does not fit its template and resolved text, or returns null when it does.
 * Outside the map's entries the two texts must be identical. At an entry the template skips
 * `original-length` characters, which are exactly one tag (or nothing, for text injected from the data),
 * and the resolved text skips `hydrated-length`. No tag may be left outside an entry.
 * @param {string} template - the .httpt text
 * @param {string} resolved - the .httpt-r text
 * @param {Array<Object>} map - the .httpt-map entries
 * @returns {string | null}
 */
function mapProblem(template, resolved, map) {
  if (!Array.isArray(map)) return 'the map must be an array';
  const TAG = /\{\{[^{}]*\}\}/;
  let original = 0;
  let hydrated = 0;
  for (let i = 0; i < map.length; i++) {
    const entry = map[i];
    const originalStart = entry['original-start'];
    const hydratedStart = entry['hydrated-start'];
    const originalLength = entry['original-length'];
    const hydratedLength = entry['hydrated-length'];
    if (![originalStart, hydratedStart, originalLength, hydratedLength].every(n => Number.isInteger(n) && n >= 0)) {
      return `entry ${i}: the four fields must be whole numbers from 0`;
    }
    if (originalStart < original) return `entry ${i}: starts before the previous entry ends`;
    const literal = template.slice(original, originalStart);
    if (TAG.test(literal)) return `entry ${i}: a tag before it has no entry`;
    if (hydratedStart !== hydrated + literal.length) {
      return `entry ${i}: "hydrated-start" is ${hydratedStart}, the texts put it at ${hydrated + literal.length}`;
    }
    if (resolved.slice(hydrated, hydratedStart) !== literal) return `entry ${i}: the text before it differs between the two files`;
    const replaced = template.slice(originalStart, originalStart + originalLength);
    // A body that holds a stream is not written to the resolved text: one entry takes the rest of
    // the template, from the empty line that ends the head, and puts nothing in its place.
    const bodyMovedToStream = hydratedLength === 0 && originalLength > 0 && originalStart + originalLength === template.length &&
      (originalStart === 0 || template[originalStart - 1] === '\n') && /^\r?\n/.test(replaced);
    if (originalLength > 0 && !bodyMovedToStream && !new RegExp(`^${TAG.source}$`).test(replaced)) {
      return `entry ${i}: covers ${JSON.stringify(replaced)}, which is not exactly one tag`;
    }
    original = originalStart + originalLength;
    hydrated = hydratedStart + hydratedLength;
    if (original > template.length || hydrated > resolved.length) return `entry ${i}: runs past the end of a file`;
  }
  const tail = template.slice(original);
  if (TAG.test(tail)) return 'a tag after the last entry has no entry';
  if (resolved.slice(hydrated) !== tail) return 'the text after the last entry differs between the two files';
  return null;
}

/**
 * Says why a text is not a well-formed resolved template (.httpt-r), or returns null when it is.
 * It follows the grammar in httpt-r.abnf by hand, with the rules that file lists as beyond a grammar,
 * except the last (that a json or base64 body is valid), which belongs to the parser.
 * @param {string} text - the .httpt-r text
 * @returns {string | null}
 */
function resolvedProblem(text) {
  const TOKEN = "[!#$%&'*+.^_`|~0-9A-Za-z-]+";
  const VERSION = 'HTTP/[0-9](?:\\.[0-9])?';
  const CHAR = '[\\x21-\\x7e\\u0080-\\uffff]'; // VCHAR / obs-text
  const boundary = text.match(/\r?\n\r?\n/);
  const head = boundary ? text.slice(0, boundary.index) : text.replace(/\r?\n$/, '');
  const lines = head.split(/\r?\n/);

  const start = lines[0];
  const first = start.split(' ')[0];
  const isStatusLine = new RegExp(`^(?:${VERSION}|[0-9]{3})$`).test(first);
  if (isStatusLine) {
    if (!new RegExp(`^(?:${VERSION} +)?[0-9]{3}(?: +(?:[\\t ]|${CHAR})*)?$`).test(start)) {
      return `line 1: not a Status-Line: ${JSON.stringify(start)}`;
    }
  } else {
    if (/^ | $/.test(start)) return 'line 1: a Request-Line has no space at its start or end';
    const parts = start.split(/ +/);
    if (parts.length < 2 || parts.length > 3) return `line 1: a Request-Line is a method, a target and an optional version: ${JSON.stringify(start)}`;
    if (!new RegExp(`^${TOKEN}$`).test(parts[0])) return `line 1: not a method: ${JSON.stringify(parts[0])}`;
    if (!new RegExp(`^(?:/${CHAR}*|\\*)$`).test(parts[1])) {
      return `line 1: a request target is a path that starts with "/" (or "*"), not an absolute URI: ${JSON.stringify(parts[1])}`;
    }
    if (parts.length === 3 && !new RegExp(`^${VERSION}$`).test(parts[2])) {
      return `line 1: a third token on a Request-Line must be an HTTP version, found ${JSON.stringify(parts[2])}`;
    }
  }

  let bodyTypeLines = 0;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(new RegExp(`^(:?${TOKEN}):[ \\t]*((?:${CHAR}(?:(?:[ \\t]|${CHAR})*${CHAR})?)?)[ \\t]*$`));
    if (!m) return `line ${i + 1}: not a header line: ${JSON.stringify(line)}`;
    if (m[1].toLowerCase() === ':httpt-body-type') {
      bodyTypeLines++;
      if (bodyTypeLines > 1) return `line ${i + 1}: :httpt-body-type appears more than once`;
      if (!['text', 'json', 'base64', 'provided'].includes(m[2])) return `line ${i + 1}: not a body type: ${JSON.stringify(m[2])}`;
    }
  }
  return null;
}

/**
 * Reads a source template by the grammar in httpt.abnf.
 * Written by hand from the grammar; keep the two in step.
 * @param {string} text - The contents of a .httpt file.
 * @returns {{ tags: { start: number, length: number, parameter: string, literal: boolean, functions: string[] }[], problem: string | null }}
 *   The tags found, in order, and what is wrong with the template, or null.
 */
function templateTags(text) {
  const NAME = '[A-Za-z][A-Za-z0-9_-]*';
  const PATH = `${NAME}(?:\\.(?:${NAME}|[0-9]+))*`;
  const RESERVED = ['headers', 'body'];
  const LITERAL = `'[^'\\r\\n]*'|"[^"\\r\\n]*"`;
  const FUNCTION = 'raw|url|json-value|json-string|json-key|stream-as-base64|stream-as-utf8|stream-as-is';
  const TAG = new RegExp(`\\{\\{[ \\t]*(${PATH}|${LITERAL})((?:[ \\t]*\\|[ \\t]*(?:${FUNCTION})(?![A-Za-z0-9_-]))+)[ \\t]*\\}\\}`, 'y');
  const tags = [];
  const where = (index) => `line ${text.slice(0, index).split('\n').length}, index ${index}`;
  let i = 0;
  while (true) {
    const open = text.indexOf('{{', i);
    if (open === -1) return { tags, problem: null };
    TAG.lastIndex = open;
    const m = TAG.exec(text);
    if (!m) {
      const line = text.slice(open).split(/\r?\n/)[0];
      return { tags, problem: `${where(open)}: not a tag: ${JSON.stringify(line.slice(0, 60))}` };
    }
    const literal = /^['"]/.test(m[1]);
    if (!literal && RESERVED.includes(m[1].split('.')[0])) {
      return { tags, problem: `${where(open)}: a tag cannot read "${m[1].split('.')[0]}": that key of the data is injected whole` };
    }
    tags.push({
      start: open,
      length: m[0].length,
      parameter: literal ? m[1].slice(1, -1) : m[1],
      literal,
      functions: m[2].split('|').slice(1).map((f) => f.trim()),
    });
    i = open + m[0].length;
  }
}

function getFixtureBaseNames() {
  const files = fs.readdirSync(E2E_DIR);
  return files.filter(f => f.endsWith('.httpt')).map(f => f.replace('.httpt', ''));
}

function loadE2eFixtures() {
  const baseNames = getFixtureBaseNames();
  const fixtures = [];

  for (const baseName of baseNames) {
    let template = '';
    try {
      template = fs.readFileSync(path.join(E2E_DIR, `${baseName}.httpt`), 'utf8');
    } catch (e) {
      // default to ''
    }

    let data = {};
    try {
      data = JSON.parse(fs.readFileSync(path.join(E2E_DIR, `${baseName}.data.json`), 'utf8'));
    } catch (e) {
      // default to {}
    }

    let ir = null;
    let irFile = `${baseName}.httpt-ir`;
    try {
      ir = JSON.parse(fs.readFileSync(path.join(E2E_DIR, irFile), 'utf8'));
    } catch (e) {
      irFile = null;
    }

    let error = null;
    try {
      error = JSON.parse(fs.readFileSync(path.join(E2E_DIR, `${baseName}.error.json`), 'utf8'));
    } catch (e) {
      // default to null
    }

    let streamContent = null;
    let streamFilePath = null;

    if (ir && ir.body && Object.hasOwn(ir.body, 'provided')) {
      const streamIndex = ir.body.provided;
      const streamFileName = `${irFile}-provided-stream-${streamIndex}`;
      const potentialStreamPath = path.join(E2E_DIR, streamFileName);

      if (fs.existsSync(potentialStreamPath)) {
        streamContent = fs.readFileSync(potentialStreamPath);
        streamFilePath = potentialStreamPath;
      }
    }

    // The streams that the data refers to: <base>.data.json-provided-stream-<index>, in order of index.
    const dataStreams = [];
    while (fs.existsSync(path.join(E2E_DIR, `${baseName}.data.json-provided-stream-${dataStreams.length}`))) {
      dataStreams.push(fs.readFileSync(path.join(E2E_DIR, `${baseName}.data.json-provided-stream-${dataStreams.length}`)));
    }

    fixtures.push({ baseName, irFile, ir, error, streamContent, streamFilePath, template, data, dataStreams });
  }

  return fixtures;
}

function normalizeForEchoServer(expectedIR, serverIR, adapterName) {
  if (expectedIR.headers) {
    expectedIR.headers = expectedIR.headers.map(h => ({ name: h.name.toLowerCase(), value: h.value }));
    expectedIR.headers = expectedIR.headers.filter(h => !IGNORED_HEADERS.includes(h.name));
  }

  if (serverIR.headers) {
    serverIR.headers = serverIR.headers.map(h => ({ name: h.name.toLowerCase(), value: h.value }));
  }

  if (adapterName === 'fetch' && expectedIR.headers && serverIR.headers) {
    const mergedHeaders = {};
    for (const h of expectedIR.headers) {
      if (mergedHeaders[h.name]) {
        mergedHeaders[h.name] += ', ' + h.value;
      } else {
        mergedHeaders[h.name] = h.value;
      }
    }
    expectedIR.headers = Object.keys(mergedHeaders).map(name => ({ name, value: mergedHeaders[name] }));
  }

  if (adapterName === 'fetch' && ['GET', 'HEAD'].includes(expectedIR.method)) {
    delete expectedIR.body;
  }
}

module.exports = { E2E_DIR, createEchoServer, binarizeIr, loadE2eFixtures, normalizeForEchoServer, getFixtureBaseNames, isResponseIr, mapProblem, resolvedProblem, templateTags };
