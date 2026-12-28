# End-to-End (E2E) Test Fixtures

## Document Intent

This document serves two purposes. The first half (**The Testing Matrix**) describes the dimensions and edge-cases that these test vectors evaluate. The second half (**Test Runner Specification**) defines the strict, technical contract for how any test runner must load, hydrate, and validate these files.

This directory contains the test vectors for the `hydrate` and `parse` stages of HTTP Template. The rules they test are in [../../contracts.md](../../contracts.md), where each rule names the cases that test it.

## Multistep Verification
These fixtures are designed for granular or full-lifecycle testing:
1. **Hydration Stage:** Verify that `.httpt` + `.data.json` produces `.httpt-r` and the `.httpt-map`. This stage must now also evaluate error-throwing scenarios (like `BodyConflictError`) when strict data contracts are violated.
2. **Parse Stage:** Verify that `.httpt-r` deconstructs into the `.httpt-ir`.
3. **Mapping Integrity:** Verify that a character index in `.httpt-r` can be accurately mapped back to the `.httpt` source using the `.httpt-map`.

The parser's primary job is to deconstruct a hydrated `.httpt-r` string into a structured Intermediate Representation (`.httpt-ir`), handling pseudo-header extraction and O(1) body handoffs.

## The Testing Matrix

To ensure the parser is robust, fixtures are designed across the eight dimensions below. Each test case should be named using the `###-description` pattern.

### 1. Body Type Logic

Tests the interaction between the `:httpt-body-type` pseudo-header and the actual content.

| Situation | `:httpt-body-type:` | Content | Expected IR Result |
| --- | --- | --- | --- |
| **Default** | (Missing) | String | `body.text` |
| **Explicit Text** | `text` | String | `body.text` |
| **JSON Object** | `json` | `{"a":1}` | `body.json` is a native object |
| **Base64 Binary** | `base64` | `SGVsbG8=` | `body.base64` |
| **Out-of-band** | `provided` | (Empty) | `body.provided` is the stream index, `0` |
| **Conflict/Shadow** | `provided` | "Shadow" | `body.provided` is `0`; the text is ignored |

### 2. The Boundary Dimension

The parser must strictly split at the *first* occurrence of a double-newline.

* **Standard:** `\r\n\r\n` (CRLF).
* **Unix-style:** `\n\n` (LF).
* **Minimalist:** Request line immediately followed by double-newline (no headers).
* **Body Junk:** Body containing its own double-newlines (must not trigger a second split).
* **The Final Newline:** The newline that ends the file is not part of a `text` body: the `.httpt-r` body is the IR's `body.text` followed by one newline. [../verify.js](../verify.js) checks this for every fixture.

### 3. Header & Pseudo-Header Hygiene

* **Artifact Stripping:** The `:httpt-body-type` header must be consumed and removed from the IR `headers` array.
* **Normalization:** Pseudo-headers recognized case-insensitively (e.g., `:HTTPT-BODY-TYPE`).
* **Multi-headers:** Preserve duplicate standard headers (like `Set-Cookie`) as an ordered list.
* **Empty Values:** Headers with keys but no values (e.g., `X-Empty:`).

### 4. JSON Content Nuances

* **Native Object:** Verify the IR `body.json` holds a real JSON object/array, not a string.
* **Malformed JSON:** Verify the parser handles invalid JSON gracefully (e.g., fallback to `text` or explicit error).

### 5. Source Mapping (Index Shift Map)

* **Identical Outside the Entries:** Outside the ranges the map lists, `.httpt` and `.httpt-r` are the same text. Each entry covers exactly one tag, or nothing when the text was injected. [../verify.js](../verify.js) checks this for every fixture, without `hydrate`.
* **Injection:** Headers from `data.headers` and a body from `data.body` each make an entry with `original-length` `0` at the place of injection.
* **Expansion:** `{{ a }}` (6 chars) $\rightarrow$ `long-value` (10 chars).
* **Contraction:** `{{ long-name }}` (13 chars) $\rightarrow$ `1` (1 char).
* **Multi-line:** Variables resolving to strings containing newlines.

### 6. Protocol & Request-Line Edge Cases

* **HTTP Versions:** A version in a Request-Line or a Status-Line (`HTTP/1.0`, `HTTP/1.1`, `HTTP/2`, `HTTP/3`) is accepted and dropped, and so is its absence: the IR never has a `version`.
* **Not a Version:** A third token on a Request-Line that is not of the form `HTTP/<digit>` or `HTTP/<digit>.<digit>` is a syntax error.
* **Spacing:** Handling extra spaces between Method, URI, and Version.
* **Special URIs:** The request target is a path that starts with `/` (or `*`). An absolute URI in the request line is an `HttpSyntaxError`.
* **Nested Values:** A parameter may be a path with dots, `{{ user.address.city | raw }}`, and a number is a place in a list, `{{ user.tags.0 | url }}`. A tag that reads `headers` or `body`, with or without a path, is a `TemplateSyntaxError`.
* **A Missing Value:** A path that leads to no value in the data, at any depth (here the second item of a list that has one), is a `MissingArgumentError`, thrown by the hydrator.
* **A Stream Inside a Body:** A tag in a JSON body reads a stream with `stream-as-base64`. The body is not written to `.httpt-r`: the hydrator adds `:httpt-body-type: provided`, the IR's body is `{ "provided": 0 }`, and the map has one entry that takes the template's body whole. The input stream is `*.data.json-provided-stream-0` and the expected body is `*.httpt-ir-provided-stream-0`.
* **Malformed Templates:** A template the grammar in `httpt.abnf` refuses (a tag without its `}}`, a function that is not a built-in) is a `TemplateSyntaxError`, thrown by the hydrator.
* **A Space in the Target:** A value hydrated with `raw` that brings a space into the request target makes a third token that is not a version: an `HttpSyntaxError`.

### 7. Dynamic Injection & Hydration Mechanics

* **Dynamic Headers:** Verify that an array provided in `data.headers` is automatically injected into the HTTP Head, correctly formatted, and placed exactly before the first double-newline boundary.
* **Dynamic Body:** Verify that a StreamDefinition provided in `data.body` automatically injects the `:httpt-body-type:` pseudo-header into the Head and appends the body content after the double-newline boundary.
* **Strict Collision (BodyConflictError):** Verify that if `data.body` is provided, and the source `.httpt` template contains any non-whitespace characters after its double-newline boundary, the hydrator immediately throws a `BodyConflictError`.
* **Pseudo-header Collision (BodyConflictError):** Verify that if `data.body` is provided and the source `.httpt` template contains a `:httpt-body-type:` pseudo-header, the hydrator throws a `BodyConflictError`, whether the pseudo-header names another kind than `data.body` or the same one.
* **The Identity Template:** Verify that hydrating the minimal Canonical Identity Template (`{{ method | raw }} {{ uri | raw }}...`) with a full `.httpt-ir` JSON context perfectly reconstructs the original request seamlessly.

### 8. Responses

* **Status-Line:** A first line whose first token is an HTTP version or three digits makes the message a response: the IR has `status` (an integer) and no `method`, `uri` or `host`.
* **Reason Phrase:** `HTTP/1.1 404 Not Found` and `HTTP/1.1 404` produce the same IR; the phrase is dropped.
* **Same Body Types:** `json`, `text`, `base64` and `provided` behave as they do for a request, and a response without a body omits `body`.
* **Not Dispatched:** A test runner that executes IRs against an echo server skips response fixtures, and an execution adapter refuses a response IR.

## Test Runner Specification

### File Specification

A complete test case consists of these files (the stream file only when the case has one):
* `*.httpt` : Source template.
* `*.data.json` : Pure configuration variables. It holds no stream itself: a stream is named by its index, as `{ "provided": 0 }`, and its bytes are in the stream file below. [../verify.js](../verify.js) checks that every such reference has its file.
* `[exact-referencing-filename]-provided-stream-[index]` : Stream file containing raw binary or text data, strictly with NO file extensions. The integer `[index]` in the filename directly correlates to the integer `provided` index in the `StreamDefinition`. For example, if a stream is referenced in `006-post-provided.httpt-ir`, the stream file MUST be named `006-post-provided.httpt-ir-provided-stream-0`. If it is referenced in `004.data.json`, it MUST be named `004.data.json-provided-stream-0`.
* `*.httpt-r` : The hydrated request (resolved).
* `*.httpt-ir` : Expected Intermediate Representation (IR).
* `*.httpt-map` : Index Shift Map.
* `*.error.json` : In place of the `.httpt-ir`, for a case that must fail: the `name` of the error and the `stage` that throws it. With `"stage": "hydrate"` the case has no `.httpt-r` and no map. With `"stage": "parse"` hydration succeeds, so the case has both, and its `.httpt-r` is a text the grammar refuses.

### Workflow & Hydration Signature

* The testing workflow uses the mandatory hydration signature: `hydrate(template, data, nativeStreamsArray)`.
* The test runner must look for streams bound explicitly to the file it is currently processing (e.g., loading `data.json` streams for `hydrate()`, and `httpt-ir` streams for `execute()`). It MUST sequentially attempt to read the stream files using the new naming convention (e.g. `[exact-referencing-filename]-provided-stream-0`). For each found file, it loads it into memory as a **native I/O object** (e.g., `Buffer` or `ReadableStream`), and passes the resulting array as the third argument: `hydrate(template, data, nativeStreamsArray)`.

### Master Specification Rules (Hardened Logic)

The test runner must strictly enforce the rules for stream references and for streams in [../../contracts.md](../../contracts.md): **DAT-4**, **DAT-5** and **HYD-11** to **HYD-15**.
