/**
 * @typedef {Object} HttpHeader
 * @property {string} name
 * @property {string} value
 */

/**
 * A body has exactly one of these four keys. Which key is present says what kind of body it is;
 * test for the key, not for a truthy value (`{ "json": null }` and `{ "text": "" }` are bodies).
 * @typedef {{ text: string } | { json: any } | { base64: string } | { provided: number }} HttptBody
 * - `text`: the body as a UTF-8 string
 * - `json`: the body as a parsed JSON value
 * - `base64`: the body's bytes, Base64-encoded
 * - `provided`: the index of the stream, buffer or file that holds the body's bytes, handed over separately
 */

/**
 * The fields every IR has, whether it describes a request or a response.
 * @typedef {Object} HttptMessage
 * @property {string} schema-version - e.g., "1.0"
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
