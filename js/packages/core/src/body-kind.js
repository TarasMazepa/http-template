const BODY_KINDS = ['text', 'json', 'base64', 'provided'];

/**
 * Tells which kind a body is: the one of `text`, `json`, `base64` and `provided` it has as a key.
 * The key's presence decides, not its value, so `{ "json": null }` and `{ "text": "" }` are bodies.
 * @param {import('./types').HttptBody} body
 * @returns {"text"|"json"|"base64"|"provided"}
 */
function bodyKind(body) {
  const kinds = BODY_KINDS.filter(kind => Object.hasOwn(body, kind));
  if (kinds.length !== 1) {
    throw new TypeError(`An httpt-ir body must have exactly one of ${BODY_KINDS.join(', ')}; found ${kinds.length === 0 ? 'none' : kinds.join(' and ')}`);
  }
  return kinds[0];
}

module.exports = { BODY_KINDS, bodyKind };
