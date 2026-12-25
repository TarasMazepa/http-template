/**
 * @typedef {Object} HttpHeader
 * @property {string} name
 * @property {string} value
 */

/**
 * @typedef {Object} HttptBody
 * @property {"text"|"base64"|"json"|"provided"} type
 * @property {any} [content] - The payload data (String for "text" and "base64", Object/Array for "json", the stream index for "provided")
 * @property {string} [file] - A file holding the body's bytes, relative to the IR file's folder (e.g., "response.body.zip")
 */

/**
 * The fields every IR has, whether it describes a request or a response.
 * @typedef {Object} HttptMessage
 * @property {string} schema-version - e.g., "1.0"
 * @property {string} version        - e.g., "HTTP/1.1", "HTTP/2"
 * @property {HttpHeader[]} headers  - The headers (for a request, without Host)
 * @property {HttptBody} [body]      - The optional payload
 */

/**
 * @typedef {HttptMessage & {
 *   method: string,
 *   host: string,
 *   uri: string
 * }} HttptRequestIR - e.g., method "GET", host "api.example.com", uri "/api/v1/search?q=term"
 */

/**
 * @typedef {HttptMessage & {
 *   status: number
 * }} HttptResponseIR - e.g., status 200
 */

/**
 * An IR has exactly one of `method` (a request) and `status` (a response).
 * @typedef {HttptRequestIR | HttptResponseIR} HttptIR
 */

/**
 * @typedef {ReadableStream | import('node:stream').Readable | Buffer | Blob | File} NativeStream
 */

/**
 * @typedef {string | NativeStream} Resolvable
 */

module.exports = {};
