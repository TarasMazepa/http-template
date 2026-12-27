# E2E Test Matrix & Roadmap

This ledger maps our test fixtures to the 8 testing dimensions defined in the `readme.md`. It serves as the roadmap for achieving 100% specification coverage.

| Fixture ID | Target Dimension | Description | Status |
| :--- | :--- | :--- | :--- |
| `001-simple-get` | 5. Source Mapping | Basic GET with URL and header injection. | ✅ Implemented |
| `002-post-json` | 4. JSON Nuances | Complex JSON payload with nested structures. | ✅ Implemented |
| `003-post-text-explicit` | 1. Body Type | Explicit `:httpt-body-type: text`. | ✅ Implemented |
| `004-post-json-native` | 1. Body Type | Explicit `:httpt-body-type: json` parsing. | ✅ Implemented |
| `005-post-base64` | 1. Body Type | Explicit `:httpt-body-type: base64` decoding. | ✅ Implemented |
| `006-post-provided` | 1. Body Type | Explicit `:httpt-body-type: provided` streaming. | ✅ Implemented |
| `007-conflict-provided-body` | 1. Body Type | Verifying shadowed body text is ignored. | ✅ Implemented |
| `008-boundary-unix-lf` | 2. Boundary | Parsing with `\n\n` instead of CRLF. | ✅ Implemented |
| **Phase 1: Dynamic Injection & Identity** | | | |
| `009-dynamic-headers` | 7. Dynamic Injection | Injecting `data.headers` before the boundary. | ✅ Implemented |
| `010-dynamic-body` | 7. Dynamic Injection | Injecting `data.body` stream and pseudo-header. | ✅ Implemented |
| `011-identity-template` | 7. Dynamic Injection | 2-line template parsing a full IR context. | ✅ Implemented |
| `012-error-body-conflict` | 7. Dynamic Injection | `BodyConflictError` when template has a body. | ✅ Implemented |
| **Phase 2: Boundaries & Header Edge Cases** | | | |
| `013-minimalist-boundary` | 2. Boundary | Request line immediately followed by double-newline. | ✅ Implemented |
| `014-body-junk` | 2. Boundary | Body containing its own double-newlines. | ✅ Implemented |
| `015-multi-headers` | 3. Header Hygiene | Preserving duplicate headers (e.g., `Set-Cookie`). | ✅ Implemented |
| `016-empty-header` | 3. Header Hygiene | Headers with keys but no values. | ✅ Implemented |
| **Phase 3: Protocol & JSON Quirks** | | | |
| `017-http-2-protocol` | 6. Protocol Edge Cases | Request line with `HTTP/2`: the version is dropped. | ✅ Implemented |
| `018-bizarre-spacing` | 6. Protocol Edge Cases | Handling extra spaces in the request line. | 🚧 Planned |
| `019-absolute-uri` | 6. Protocol Edge Cases | `HttpSyntaxError`: an absolute URI as the request target. | ✅ Implemented |
| `020-malformed-json` | 4. JSON Nuances | Fallback/error handling for invalid JSON bodies. | 🚧 Planned |
| **Phase 4: Responses** | | | |
| `021-response-json` | 8. Responses | Status-Line without a phrase, JSON body. | ✅ Implemented |
| `022-response-status-phrase` | 8. Responses | `404 Not Found`: the reason phrase is dropped. | ✅ Implemented |
| `023-response-bodyless` | 8. Responses | `204` with repeated `Set-Cookie` and no body. | ✅ Implemented |
| `024-response-base64` | 8. Responses | Binary body inline as Base64. | ✅ Implemented |
| `025-response-provided` | 8. Responses | Response whose `provided` body is a zip, kept as a stream file. | ✅ Implemented |
| `026-put-provided-binary` | 3. The Body | Request whose `provided` body is not valid UTF-8, executed byte for byte. | ✅ Implemented |
| **Phase 5: The Optional Version** | | | |
| `027-get-no-version` | 6. Protocol Edge Cases | Request line with no version. | ✅ Implemented |
| `028-response-no-version` | 8. Responses | Status-Line that is only `201`. | ✅ Implemented |
| `029-response-http-2` | 8. Responses | `HTTP/2 200`, as tools print it: the version is dropped. | ✅ Implemented |
| **Phase 6: Conflicts Between Template and Data** | | | |
| `030-error-body-type-conflict` | 7. Dynamic Injection | `BodyConflictError`: the template says `text`, `data.body` is `json`. | ✅ Implemented |
| `031-error-body-type-same` | 7. Dynamic Injection | `BodyConflictError` even when both say `json`. | ✅ Implemented |
| **Phase 7: Malformed Hydrated Text** | | | |
| `032-error-space-in-target` | 6. Protocol Edge Cases | `HttpSyntaxError`: a `raw` value brings a space into the request target. | ✅ Implemented |
| **Phase 8: Malformed Templates** | | | |
| `033-error-unclosed-tag` | 1. Templating | `TemplateSyntaxError`: a tag without its `}}`. | ✅ Implemented |
| `034-error-unknown-function` | 1. Templating | `TemplateSyntaxError`: a function that is not a built-in. | ✅ Implemented |
| `036-error-reserved-parameter` | 1. Templating | `TemplateSyntaxError`: a tag that reads `headers` or `body`. | ✅ Implemented |
| **Phase 9: Nested Values** | | | |
| `035-nested-parameter` | 1. Templating | Paths with dots into nested objects and a list. | ✅ Implemented |
| `037-error-missing-value` | 1. Templating | `MissingArgumentError`: a path to a place past the end of a list. | ✅ Implemented |
| **Phase 10: Streams in Parameters** | | | |
| `038-stream-base64-in-json-body` | 2. Streams | A photo as a stream, written as Base64 inside a JSON body; the body becomes the output stream. | ✅ Implemented |
