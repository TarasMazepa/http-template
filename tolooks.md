# ToLooks

Exploratory scratchpad for backlog ideas, investigative spikes, architectural inquiries, and future refactors.

---

## Active ToLooks

- [ ] **2. Synchronous `hydrate()` Triple-Stream Shape**
  - **Tags**: js-sdk, hydrate
  - **Idea**: Land the public `hydrate(template, data, streams)` shape from [incubation-js.md](incubation-js.md): return `{ resolvedStream, mapStream, bodyStream }` synchronously and fill them from a detached, never-awaited background worker that fails all outputs on error.
  - **Context**: Originated from PR [#77](https://github.com/TarasMazepa/http-template/pull/77) (branch `ktech643-hydrate-stream-shape`), a deliberately shape-only first step that stalled for months while `hydrate` on `main` stayed an `async` stub. Related: PR [#81](https://github.com/TarasMazepa/http-template/pull/81) targets the same contract with a full self-contained implementation (tags, map, body routing) in a single ESM file, so the two should be reconciled rather than revived separately.
  - **Investigation**:
    - *Prior Art*: #77 builds three `ReadableStream`s, captures their controllers in `start()` (safe because `start` runs synchronously in the constructor), and runs a worker that only passes template text through to `resolvedStream`, closing `mapStream`/`bodyStream` empty; `data` and `streams` are ignored. Input is normalized from string, `ReadableStream`, or async iterable.
    - *Friction*:
      - The spec contradicts itself: the bullets say `resolvedStream`/`mapStream` are `ReadableStream`s, while the blueprint JSDoc and the closing note say `AsyncIterable` to avoid Web Stream queuing overhead. #77 chose `ReadableStream` for all three; this must be settled before any consumer (`parse`) is written against it.
      - Decoding each chunk with a fresh `TextDecoder` corrupts multi-byte characters split across chunks; chunk safety needs one streaming decoder (`{ stream: true }`) plus the holdback of an ambiguous trailing `{` — a shape-only step cannot prove this.
      - The worker enqueues without checking `desiredSize`, so a consumer that never drains one output (often `mapStream`) buffers unboundedly; cancellation of one output has no defined effect on the others.
      - Shape-first left the fixture-driven E2E tests as bare `todo`s, so the step validated types but no behavior.
    - *Candidate Options*:
      - **Option A (Build on #81)**: Take #81's complete implementation as the base and move it into `js/packages/core` (CJS today), keeping #77's synchronous-return and error-propagation tests as contract tests.
      - **Option B (Incremental from #77)**: Resolve the stream-type question first, then grow #77's worker step by step (streaming decode → tag parsing → map → body routing), enabling fixture tests as each lands.
    - [ ] Decide `ReadableStream` vs `AsyncIterable` for `resolvedStream`/`mapStream` and fix [incubation-js.md](incubation-js.md) to say one thing.
    - [ ] Define backpressure and cancellation semantics across the three outputs.
    - [ ] Decide where `hydrate` lives (`js/packages/core/src/pipeline.js` CJS vs a standalone ESM module as in #81).

- [ ] **3. Self-Contained JS `hydrate()` Implementation (Tags, Map, Body Routing)**
  - **Tags**: js-sdk, hydrate
  - **Idea**: Implement the full `hydrate(templateStream, data, streams)` contract from [incubation-js.md](incubation-js.md) — synchronous return of `{ resolvedStream, mapStream, bodyStream }`, chunk-safe `{{ name | filter }}` resolution, Index Shift Map emission, and head/body routing including `:httpt-body-type: provided`.
  - **Context**: Originated from PR [#81](https://github.com/TarasMazepa/http-template/pull/81) (branch `claude/js-lib-primitives`), a single-file ESM prototype that stalled for months alongside the `async` stub on `main`. Related: PR [#77](https://github.com/TarasMazepa/http-template/pull/77) (shape-only first step, already captured as ToLook 2 via [#112](https://github.com/TarasMazepa/http-template/pull/112)); the two ToLooks describe one piece of work and should be picked up together.
  - **Investigation**:
    - *Prior Art*: #81 composes three async generators — `decode` (polymorphic input → text via one streaming `TextDecoder`) → `substitute` (holds back a partial `{{` tag until `}}` arrives, applies filter chains, pushes one map entry per tag) → `splitOn('\n\n')` (head vs. body). `resolvedStream`/`mapStream` are a hand-rolled push channel (`AsyncIterable`, matching the spec's hybrid model) and `bodyStream` is a `ReadableStream`; any error fails all three. Byte-at-a-time chunking is tested to equal whole-input output.
    - *Friction*:
      - Substitution runs *before* the head/body split, so a data value containing `\n\n` injected into the head moves the boundary — an injection vector. The split must be decided on template text, not on resolved text.
      - Tags in the body are also resolved and mapped, so `mapStream` offsets span head + body while `resolvedStream` carries only the head; `mapStream` also cannot end until the whole body has been consumed. Whether the map covers the body needs a decision.
      - `splitOn` keeps buffering until the next `\n\n`, so a body without blank lines is held fully in memory — this breaks the O(1) body handoff the spec requires. After the first boundary the body should be streamed through, not split.
      - Under `provided`, inline body text is still run through `substitute` (and can throw on an unknown filter) before being discarded; the routing always uses `streams[0]` and ignores the `content` index / ambiguity rules and `data.body` injection from [incubation.md](incubation.md).
      - Neither the channel nor `bodyOut.enqueue` respects backpressure; an undrained `mapStream` grows without bound.
      - It lives at `js/hydrate.mjs` (ESM) outside the `js/packages/core` workspace (CJS) and is not wired to `facade.js` or the fixture-driven E2E tests.
    - *Candidate Options*:
      - **Option A (Port #81 into core)**: Move its decode/substitute logic into `js/packages/core`, restructure as split-on-template-text → resolve head → stream body, and run it against `test-fixtures/e2e`.
      - **Option B (Grow from #77)**: Follow ToLook 2's incremental path and reuse #81's `decode` and partial-tag holdback as reference code only.
    - [ ] Decide whether the Index Shift Map covers body tags, and whether body tags are resolved at all for each `:httpt-body-type`.
    - [ ] Decide module format/location (ESM vs. CJS `js/packages/core`) jointly with ToLook 2.
    - [ ] Define how `provided` resolves the stream index (`content`, implicit `0`, ambiguity error) and how `data.body` injection fits in.

- [ ] **4. The IR as a Format for Recorded Requests and Responses**
  - **Tags**: spec, ir, recording
  - **Idea**: Extend `.httpt-ir` so it can hold a recorded exchange: one IR file for the request and one for the response, readable with `jq`, `cat` and `unzip`. Every addition is optional, so today's IR files stay valid and `schema-version` stays `1.0`.
  - **Context**: Raised 2026-12-24. The first user is a neighbouring private project, which wants to keep every HTTP exchange its scripts make, so agents can later analyse how endpoints behave from the raw data. Its own ToLook lists the demands below; it prefers the IR to HAR (one big file per session) and WARC (many records packed in a file, unreadable without a library, no way to mark a secret). It needs the format only: a recorder writes IR files from what `fetch` gives it, so the stubbed `hydrate` and `parse` don't block this. The work here is specification text in [incubation.md](incubation.md) and fixtures.
  - **Investigation**:
    - *Demands from the recorder*:
      1. *Responses*: a root `type` (`request` | `response`, as section 3.1 plans), with `status` and `reason` for the status line.
      2. *A body in a file*: an optional `file` on `body`, next to `content`. `content` alone is inline, as now; `file` alone means the bytes are only in that file; both mean the same bytes twice. Not a new meaning for `provided`, which stays the run-time stream index.
      3. *File names*: `file` is relative to the IR file's folder and stays inside it. Default name `<name>.body.<ext>` (`<name>.body-<index>.<ext>` for several), the extension from the content type, so tools recognise the file.
      4. *Which bytes a file holds*: before or after `Content-Encoding` is undone. The IR must say, so a hash of the file means one thing.
      5. *The scheme*: an optional `scheme`. Section 1.6.1 keeps it out of band for templates; a recorded exchange has to carry it.
      6. *A recorder's own fields*: a place readers ignore, e.g. `extensions: { ... }`, for time, sizes and hashes.
      7. *Secrets*: a way to mark a header or value as removed, so nothing secret is stored and a replay knows what to fill in.
    - *What a response IR is for* (2026-12-24): recording is the need that reopened this, not the only use, and the specification presents the response IR by all of them, so it doesn't read as an archive format.
      - *Templating a server's responses*: a server or a mock hydrates a response template (a status line, headers, a body, with `{{ }}` tags), parses it into a response IR, and an adapter for its framework sends it. The mirror of what the request side does for a client.
      - *Preserving responses*: the ones a client received and the ones a server sent, in the same form.
      - *Asserting*: a test compares the response it got with an expected response IR (section 3.1).
      - *Replaying*: a mock serves recorded response IRs, so tests run on real answers. This joins the first two uses.
      - *Adapters this needs* (a leaning; not needed for recording itself, except the last):
        - *Answering with an IR*: the response counterpart of `dispatch`. Where a handler returns a response object (the web-standard `Response` in Bun, Deno and workers; `shelf` in Dart), it is a plain conversion from an IR and its body stream to that object, as `dispatchFetch` builds a request. Where a handler writes to a response it was given (Node's `http`, `dart:io`), it sets the status and headers and pipes the body.
        - *`parse` reads a status line* as well as a request line.
        - *Capturing*: the reverse conversions, from a client's request and response objects to IRs. This is what a recorder calls, so it is the one piece of code the recording need asks of an SDK.
        - [ ] *Open*: the names. `dispatch*` suits sending a request; answering and capturing want names of their own.
    - *Decided* (2026-12-24):
      - *No root `type`* (demand 1): a response is told apart by its own fields. It has `status` (an integer) and no `method`, `uri` or `host`; everything else (`schema-version`, `version`, `headers`, `body`) is the same. The rule is that an IR has exactly one of `method` and `status`, and a `type` would only repeat it. Nothing else was found that only a response needs: repeated `Set-Cookie` headers fit the array, and a response with no body omits `body`.
      - *No `reason`*: the status line's phrase (`OK`, `Not Found`) isn't kept. It follows from the status, and HTTP/2 doesn't send one.
      - *`schema-version` stays `1.0`*: the format is still incubating, so the additions don't raise it.
      - *The IR is the message as the program holds it, not the wire, and it has no direction*: a response IR doesn't say whether it was received or is to be sent, as a request IR doesn't say whether it was sent. For a recording that means what the client saw: `fetch` lowercases header names, merges repeated ones and decompresses the body, and HTTP/2 has no text form at all. The specification states this and doesn't promise wire fidelity.
      - *A phrase on a status line is accepted and dropped*: a response's status line is `HTTP/1.1 200`, and `HTTP/1.1 200 OK` parses to the same IR, since people write the phrase out of habit.
      - *A `json` body is the parsed value, not the bytes*: whitespace, the precision of large numbers and duplicate keys don't survive, which is what `json` means. No way to carry the original bytes inside it is added: a writer that needs them exactly uses `text` (the same characters, as a string) or `base64`, or keeps the bytes outside the IR as a `provided` body. A recorder that hashes a body hashes the bytes it received, before parsing. The specification says this in a sentence and leaves the choice to the writer.
      - *No field of our own for a writer's data* (demand 6): the specification defines no `extensions`, `meta` or `annotations`. A name there carries weight for good, each candidate either sounds official or is vague, and nothing needs it yet. A writer that wants more data in an IR adds fields of its own, which the specification neither supports nor forbids. The one rule it states: a reader ignores fields it doesn't know and doesn't fail on them. The specification may add fields later, so a writer's field can collide with one; a writer avoids that with a name of its own (its project's name as a prefix).
      - *The scheme stays out of band* (demand 5), as section 1.6.1 has it. A recorder keeps what belongs to the exchange in a file of its own, outside this specification: the time and duration, the scheme, port and final URL, who asked (script, run, attempt), the size and hash of each body, and a failure with no response at all (timeout, DNS error, reset), which has no response file to live in.
      - *File names don't say which side it is*: `request.httpt-ir` and `response.httpt-ir` in a folder per exchange is a good convention, not a rule. An IR is also piped, renamed and held in memory, and must still say what it is.
      - *A body in a file is the recorder's own field, not the specification's* (demands 2, 3 and 4; decided 2026-12-25, replacing a `body.file` that was specified for a day): a recorded binary body is an ordinary `provided` body, `{ "provided": 0 }`, which already means "the bytes come from somewhere else". Where they are is the recorder's business, so it names the file in a field of its own, prefixed, beside `provided`, and readers here ignore it.
        - *Why not in the specification*: only a program that keeps IR files on disk needs the path; the pipeline never does, since the caller hands `dispatch*` the stream. To get a `file` out of `parse` it took a `:httpt-body-file` pseudo-header and a `data.body.file`, and `StreamDefinition` gained a field that meant nothing in a data context. That was machinery for a field nothing in the pipeline reads.
        - *The cost*: two recorders pick two names. If that matters one day, the field can be promoted with real use behind it; taking a field out later is harder.
        - *Advice the recorder can take from the dropped text*: a path relative to the IR file's folder that never leaves it (no leading `/`, no `..`); a name with an extension that fits the content type, so tools recognise the file; the file holds the body as the program holds it, so after content decoding, while the headers stay as received; small binary bodies can stay inline as `base64`.
        - *Fixtures*: the `<ir-file-name>-provided-stream-<index>` convention stays the only on-disk form the fixtures know.
      - *No mark for a removed secret in the specification* (demand 7; decided 2026-12-25): a recorded request carries real credentials, such as `Authorization: Bearer <token>`, which must not be written to disk. How the writer shows that it took one out is its own business.
        - *Why*: only a recorder removes secrets; `hydrate`, `parse` and `dispatch` would do nothing with a mark. The rule on unknown fields already covers header objects, so a recorder can add a field of its own there. And a mark on a header was a partial answer: a secret in a URL's query or in a body has no object to hang it on, so a recorder that handles all three keeps a list of what it removed in its own file anyway.
        - *A redacted IR is an ordinary IR*: a message with another value in one place. The IR doesn't know why.
        - *Rejected, for any recorder to know*: writing a template tag in the value (`Bearer {{ api-token | raw }}`). An IR is what is left after every tag is resolved, so a file with tags in it is a template, and readers would have to handle both.
        - *The cost*: two recorders mark removals differently. The field can be promoted later, with real use behind it.
      - *So the change to the IR for recording was*: `status`, and the rule that unknown fields are ignored. The format side of this ToLook is done; what is left is code (*Adapters this needs*, above).
    - *Left to the recorder, not the specification*:
      - *Marking a removed secret*, in a header, a query or a body, and where a body's bytes are kept: fields of its own, as decided above.
      - *`text` is UTF-8*: a body in another charset goes to `base64` or a file.
      - *Pairing*: nothing in an IR links a response to its request. The recorder's exchange file or its folder does.
      - *Redirects and retries*: one logical call can be several exchanges (`redirect: "manual"` shows each hop), each a request and a response of its own.
    - *Order of work*:
      - [x] Responses: [incubation.md](incubation.md) sections 1.4.7 and 3.1 and example 1.5.5; fixtures `021` (JSON), `023` (bodyless), `024` (binary inline).
      - [x] A reader ignores fields it doesn't know: [incubation.md](incubation.md) section 1.4.6, *Unknown fields*.
      - [x] The two statements: section 1.4.1 (the message as the program holds it, with no direction) and the `json` type in 1.4.6 (the parsed value).
      - [x] A status line with a phrase: fixtures `022` (`404 Not Found`) and `024` (`200 OK`).
      - [x] Bodies in files left to the recorder: one paragraph at the end of section 1.4.6. Fixtures `025` (a response with a `provided` zip) and `026` (a binary `provided` request body, sent through `fetch` and `curl` in the tests) use the stream-file convention.
      - [x] The mark for a removed secret: left to the recorder, nothing to write.
      - [x] `HttptIR` in [js/packages/core/src/types.js](js/packages/core/src/types.js) is a request or a response; `dispatchFetch` and `dispatchCurl` refuse a response IR.
      - [ ] Capturing: a function from a client's request and response objects to IRs. The first code a recorder needs.
    - **Related**: **ToLook 6** (a schema that checks these shapes).

- [ ] **5. Places Where the Documents Disagree**
  - **Tags**: spec
  - **Idea**: Reconcile the contradictions between the specification, the JS design and the fixtures before anything is implemented against them.
  - **Context**: Found 2026-12-24 while writing the state of the project into [readme.md](readme.md). An agent implementing test-first would hit each of these.
  - **Investigation**:
    - [ ] *`hydrate`'s return value*: [incubation.md](incubation.md) section 2.5.1 says `{ resolved, map, bodyStream }`; [incubation-js.md](incubation-js.md) says `{ resolvedStream, mapStream, bodyStream }`, and itself names both `ReadableStream` and `AsyncIterable` for the first two (see ToLook 2).
    - [x] *Number of test dimensions*: the e2e readme said six and the matrix seven; both now list eight, with responses.
    - [ ] *Maps that are off*: the hand-written `.httpt-map` files of `001-simple-get` and `002-post-json` don't match their templates (in `001` the first tag starts at character 21, the map says 20; the second is 20 characters long, the map says 19). Found 2026-12-25 by computing maps for the new fixtures; `003` and `004` agree with the computation. `011-identity-template` has an empty map though its template has three tags. Nothing checks maps yet, since `hydrate` is a stub; **ToLook 7** is a check that doesn't need it.
    - [ ] *A pseudo-header in the template and a body in the data*: section 1.3.5 makes body text in a template alongside `data.body` a `BodyConflictError`, but says nothing of a template that has only `:httpt-body-type:` (say `text`) when `data.body` names another kind (say `json`). Hydration would write the pseudo-header twice. A leaning (2026-12-25): the same error, since the kind then has two sources. No fixture covers it.
    - [ ] *The newline that ends a body*: every fixture's `.httpt-r` ends its body with a newline that the IR's `body.text` leaves out. The specification doesn't say that a final newline is dropped, and a body that really ends with one can't be written.
    - [ ] *Executor names*: the specification's `execute` mentions `executeTarget`, the API reference and the code say `dispatch*`.
    - [ ] *`.httpt-r` and `.httpt-ir` as "flat text streams"* (section 1.4.2): the IR is JSON; the sentence means `.httpt-r`.
    - [ ] *[pipeline-state-space.md](pipeline-state-space.md)* has vectors for the hydrate stage only; parse and dispatch are missing.


- [ ] **6. A JSON Schema for `.httpt-ir`: What Is Left**
  - **Tags**: spec, ir
  - **Idea**: Publish the IR's shape as a JSON Schema file in this repository, so any tool in any language can check an `.httpt-ir` file, and CI checks every fixture against it.
  - **Context**: Raised 2026-12-24 with ToLook 4. The IR's shape exists only as prose in [incubation.md](incubation.md) section 1.4.6 and as a JSDoc typedef in [js/packages/core/src/types.js](js/packages/core/src/types.js); [test-fixtures/verify.js](test-fixtures/verify.js) checks that fixture files exist and parse, not their shape. A recorder writing IR files in another project has nothing to check them against.
  - **Investigation**:
    - *Why JSON Schema and not TypeScript types*: the goal is implementations in every language, and JSON Schema has validators in all of them and is understood by editors (a `$schema` line gives completion and errors while typing). TypeScript types check only TypeScript code at compile time, not a file on disk. Types can be generated from the schema, so the schema is the one source.
    - *What it can express*: required fields, `status` as an integer, a body with exactly one of `text`, `json`, `base64` and `provided`, each with its one type, exactly one of `method` and `status`, `headers` as an array of `name` and `value`, and unknown fields allowed (ToLook 4: a reader ignores them), so the schema can't catch a misspelt field name such as `staus`. Catching that is possible (a stricter copy of the schema that refuses unknown fields) and left to those who need it.
    - *What it can't*: rules across files (that a `provided` body's bytes exist), and that a body matches its `Content-Type`. Those stay prose, or a small checker beside the schema.
    - [x] The schema for `1.0`: [httpt-ir.schema.json](httpt-ir.schema.json) (2026-12-25), draft 2020-12, at the repository's root. [js/packages/test-utils/test/schema.test.js](js/packages/test-utils/test/schema.test.js) runs every fixture IR through it with `ajv`, and checks that it refuses 23 malformed shapes and accepts unknown fields.
      - *Choices made while writing it*, each open to change: `schema-version` must be `"1.0"`; a request requires `method`, `host` and `uri`; `status` is an integer from 100 to 999; a header requires `name` (not empty) and `value` (may be empty); `provided` is a whole number from 0.
      - *Its `$id`* is the raw GitHub URL of the file on `main`. It resolves today; a project domain would be a better home if there is one.
    - [ ] A stricter copy that refuses unknown fields, for those who want typos caught; or a documented way to derive one.
    - *The body is one key per kind* (decided 2026-12-25, replacing `{ "type", "content" }`): `{ "text": "..." }`, `{ "json": ... }`, `{ "base64": "..." }` or `{ "provided": 0 }`, exactly one.
      - *Why*: `content` was a string, any JSON, or an integer depending on `type`, and for `provided` it wasn't the body at all but a pointer to it. Now each key has one type and says what it holds.
      - *`provided`, not `stream`*: what is handed over is sometimes a stream and sometimes a whole buffer or file, and the word says only that it isn't written here. It is also what the person writing a data context sees, and matches `:httpt-body-type: provided`.
      - *Presence, not truthiness*: `{ "json": null }` and `{ "text": "" }` are bodies. `bodyKind` in [js/packages/core/src/body-kind.js](js/packages/core/src/body-kind.js) is the one place the JS code decides.
      - *`json` is any JSON value*, which settles bare strings, numbers and `null`.
      - *No implicit index*: `provided` always writes its index, so section 1.4.4 lost the implicit default and the ambiguity error.
      - *The same shape in a data context*: `StreamDefinition` (section 1.4.3) is shared, so `data.body` and stream references in data are written the same way.
    - [ ] Generate the JS typedef or TypeScript types from it, replacing the hand-written `HttptIR`.
    - **Related**: **ToLook 4**, **ToLook 5**.

---

## Resolved Architectural Decisions

*(No resolved architectural decisions recorded yet.)*

---

- [ ] **7. A Test That Checks `.httpt-map` Without `hydrate`**
  - **Tags**: fixtures, map
  - **Idea**: Check every fixture's `.httpt-map` by reading its `.httpt` and `.httpt-r` side by side: outside the ranges the map lists, the two files must be identical, character for character. No `hydrate` is needed, so it can run in [test-fixtures/verify.js](test-fixtures/verify.js) today.
  - **Context**: Raised 2026-12-25. Maps are written by hand and nothing checks them while `hydrate` is a stub; two are already wrong (**ToLook 5**, *Maps that are off*).
  - **Investigation**:
    - *The check*: walk both files with the map's entries in order. Before the first entry, between entries and after the last, the text of `.httpt` and `.httpt-r` is equal and the two offsets advance together. At an entry, `.httpt` skips `original-length` and `.httpt-r` skips `hydrated-length`. Both files must end together.
    - *Stricter, still cheap*: each skipped piece of `.httpt` is exactly one `{{ ... }}` tag, and no tag is left outside an entry.
    - *Injected headers and bodies* (a leaning, 2026-12-25): the map is the output of the template and the data together, so it should record text that `data.headers` and `data.body` add, as an entry with `original-length` 0 at the place of injection. Then the check has no exception, and the map is right where it is wrong today: when headers are injected into a template that has a body of its own, every position in the body is shifted and nothing says so.
      - [ ] Section 1.2 says an entry is made "whenever a tag is resolved"; it would say whenever the output departs from the source.
      - [ ] Fixtures `009-dynamic-headers` and `010-dynamic-body` have an empty map today and would gain one entry each.
      - [ ] A fixture with injected headers and a body in the template, which none covers.
      - [ ] An error inside injected text maps back to the place of injection, though its cause is in the data. Is that enough, or should the entry say where it came from?
    - [ ] Line endings: are the offsets counted before or after `\r\n` is normalised (section 1.6.2)?
    - [ ] Units: characters, UTF-16 units or bytes. A fixture with a non-ASCII value before a tag would settle it.
    - [ ] Fix the maps of `001-simple-get` and `002-post-json`, which this check will fail.

- [ ] **8. The HTTP Version Is Optional, Accepted and Dropped: What Is Left**
  - **Tags**: spec, ir
  - **Idea**: The version no longer travels through the pipeline. A `.httpt` or `.httpt-r` may write one, the parser checks its form and drops it, and the IR has no `version`. Two pieces of this are not done.
  - **Context**: Decided and written 2026-12-25: [incubation.md](incubation.md) section 1.6.5 has the rule and the reasons. Before that the version was a required IR field, copied from the Request-Line in the first draft; only `dispatchCurl` read it (to pick `--http1.1`, `--http2` and so on), `dispatchFetch` could not, and the fixtures planned for it were never written.
  - **Investigation**:
    - *Decided*:
      - *Fully optional in both lines*: `GET /path` and `GET /path HTTP/1.1` give the same IR; so do `200`, `HTTP/1.1 200` and `HTTP/2 200 OK`.
      - *Telling the lines apart*: a Status-Line's first token is a version or three digits.
      - *Any well-formed version*: `HTTP/<digit>` or `HTTP/<digit>.<digit>`, so `HTTP/2 200` pasted from a tool parses, though HTTP/2 never writes it on the wire.
      - *A third Request-Line token that is not a version is a syntax error*, not dropped: most often a space left in the URI.
    - *Done*: sections 1.1.1, 1.2, 1.4.6, 1.4.7, 1.6.4 and 1.6.5; `version` removed from every fixture IR, the identity template, the types, `dispatchCurl` and the echo server; fixtures `017` (`HTTP/2` on a request), `027` (no version on a request), `028` (a Status-Line that is only `201`) and `029` (`HTTP/2 200`).
    - [ ] *A fixture for the syntax error*: `GET /my path`. It needs a name for an error of the Parse Stage; Appendix A names only hydration and static-analysis errors.
    - [ ] *Forcing a version where the client can* (a leaning): an option of the adapter, beside the scheme (`dispatchCurl(ir, scheme, { httpVersion })`, a CLI flag). `dispatchCurl` lost the ability when it stopped reading `ir.version`; nothing used it.

## Related Documentation

- [agents.md](agents.md) — Agent guidelines and ToLooks rules.
- [docs/seeded/tolooks/readme.md](docs/seeded/tolooks/readme.md) — ToLooks concept and lifecycle guide.
