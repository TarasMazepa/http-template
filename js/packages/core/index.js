const { hydrate, parse } = require('./src/pipeline');
const { build, execute } = require('./src/facade');
const { dispatchFetch } = require('./src/dispatch');
const { bodyKind } = require('./src/body-kind');

module.exports = {
  hydrate, parse,
  build, execute,
  dispatchFetch,
  bodyKind
};
