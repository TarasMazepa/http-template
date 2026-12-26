const { bodyKind } = require('./body-kind');

/**
 * @typedef {import('./types').HttptIR} HttptIR
 */

/**
 * Decodes Base64 into bytes with web-standard APIs only, so this module runs in a browser
 * as well as on Node, Bun and Deno. (Node's Buffer is not available everywhere.)
 * @param {string} base64
 * @returns {Uint8Array}
 */
function bytesFromBase64(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Dispatches an httpt IR via the native fetch API.
 * @param {HttptIR} ir
 * @param {string} scheme - e.g., "https", "http"
 * @param {ReadableStream | null} [bodyStream=null] - The bytes of a "provided" body
 * @returns {Promise<Response>}
 */
async function dispatchFetch(ir, scheme, bodyStream = null) {
  if (ir.method === undefined) {
    throw new TypeError('Cannot dispatch an IR without "method": only a request is sent');
  }
  const url = new URL(ir.uri, `${scheme}://${ir.host}`).toString();
  const headers = new Headers();
  for (const { name, value } of ir.headers) headers.append(name, value);

  const requestInit = { method: ir.method, headers };

  if (ir.body && !['GET', 'HEAD'].includes(ir.method)) {
    let requestBody;
const kind = bodyKind(ir.body);
    switch (kind) {
      case 'text': requestBody = ir.body.text; break;
      case 'json': requestBody = JSON.stringify(ir.body.json); break;
      case 'base64': requestBody = bytesFromBase64(ir.body.base64); break;
      case 'provided': requestBody = bodyStream; break;
    }
    requestInit.body = requestBody;
    if (kind === 'provided') {
      requestInit.duplex = 'half'; // Required for Node.js fetch streams
    }
  } else if (bodyStream) {
    await bodyStream.cancel();
  }
  return fetch(url, requestInit);
}

module.exports = { dispatchFetch };
