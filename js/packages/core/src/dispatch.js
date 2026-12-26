const { bodyKind } = require('./body-kind');

/**
 * @typedef {import('./types').HttptIR} HttptIR
 */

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
      case 'base64': requestBody = Buffer.from(ir.body.base64, 'base64'); break;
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
