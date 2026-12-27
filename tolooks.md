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
      1. *Responses*: a root `type` (`request` | `response`, as section 7.1 plans), with `status` and `reason` for the status line.
      2. *A body in a file*: an optional `file` on `body`, next to `content`. `content` alone is inline, as now; `file` alone means the bytes are only in that file; both mean the same bytes twice. Not a new meaning for `provided`, which stays the run-time stream index.
      3. *File names*: `file` is relative to the IR file's folder and stays inside it. Default name `<name>.body.<ext>` (`<name>.body-<index>.<ext>` for several), the extension from the content type, so tools recognise the file.
      4. *Which bytes a file holds*: before or after `Content-Encoding` is undone. The IR must say, so a hash of the file means one thing.
      5. *The scheme*: an optional `scheme`. Section 4.7 keeps it out of band for templates; a recorded exchange has to carry it.
      6. *A recorder's own fields*: a place readers ignore, e.g. `extensions: { ... }`, for time, sizes and hashes.
      7. *Secrets*: a way to mark a header or value as removed, so nothing secret is stored and a replay knows what to fill in.
    - *What a response IR is for* (2026-12-24): recording is the need that reopened this, not the only use, and the specification presents the response IR by all of them, so it doesn't read as an archive format.
      - *Templating a server's responses*: a server or a mock hydrates a response template (a status line, headers, a body, with `{{ }}` tags), parses it into a response IR, and an adapter for its framework sends it. The mirror of what the request side does for a client.
      - *Preserving responses*: the ones a client received and the ones a server sent, in the same form.
      - *Asserting*: a test compares the response it got with an expected response IR (section 7.1).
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
      - *The scheme stays out of band* (demand 5), as section 4.7 has it. A recorder keeps what belongs to the exchange in a file of its own, outside this specification: the time and duration, the scheme, port and final URL, who asked (script, run, attempt), the size and hash of each body, and a failure with no response at all (timeout, DNS error, reset), which has no response file to live in.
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
      - [x] Responses: [incubation.md](incubation.md) sections 4.6 and 7.1 and example 5.5; fixtures `021` (JSON), `023` (bodyless), `024` (binary inline).
      - [x] A reader ignores fields it doesn't know: [incubation.md](incubation.md) section 4.5, *Unknown fields*.
      - [x] The two statements: section 4.1 (the message as the program holds it, with no direction) and the `json` type in 1.4.6 (the parsed value).
      - [x] A status line with a phrase: fixtures `022` (`404 Not Found`) and `024` (`200 OK`).
      - [x] Bodies in files left to the recorder: one paragraph at the end of section 4.5. Fixtures `025` (a response with a `provided` zip) and `026` (a binary `provided` request body, sent through `fetch` and `curl` in the tests) use the stream-file convention.
      - [x] The mark for a removed secret: left to the recorder, nothing to write.
      - [x] `HttptIR` in [js/packages/core/src/types.js](js/packages/core/src/types.js) is a request or a response; `dispatchFetch` and `dispatchCurl` refuse a response IR.
      - [ ] Capturing: a function from a client's request and response objects to IRs. The first code a recorder needs.
    - **Related**: **ToLook 6** (a schema that checks these shapes).

- [ ] **5. Places Where the Documents Disagree**
  - **Tags**: spec
  - **Idea**: Reconcile the contradictions between the specification, the JS design and the fixtures before anything is implemented against them.
  - **Context**: Found 2026-12-24 while writing the state of the project into [readme.md](readme.md). An agent implementing test-first would hit each of these.
  - **Investigation**:
    - *Fixed 2026-12-25*, each open to change:
      - *`hydrate`'s return value*: section 6.5.1's `{ resolved, map, bodyStream }` is now said to be language-neutral, with the JavaScript names `{ resolvedStream, mapStream, bodyStream }` pointed to. [incubation-js.md](incubation-js.md) named two types for the first two; it now says `AsyncIterable` throughout, which is what its own reasoning section argues for.
      - *Maps that were off*: `001-simple-get` and `002-post-json` were off by a character or two, and `011-identity-template` had an empty map for three tags. Recomputed from the files; **ToLook 7**'s check now guards them.
      - *`014-body-junk.httpt-r`* had a `:httpt-body-type: text` line its template doesn't write and hydration doesn't add. Removed.
      - *The newline that ends a body*: section 1.2 now says the file's last newline ends the file, not the body, and the parser drops exactly one; a body that ends with a newline is written with an empty line after it. This is what every fixture already did, and [test-fixtures/verify.js](test-fixtures/verify.js) now checks it. Confirmed by the owner 2026-12-25.
      - *Executor names*: `executeTarget` is gone; the facade calls one of the `dispatch*` adapters.
      - *"Flat text streams"* (section 3.1) now names `.httpt-r` only.
      - *A pseudo-header in the template and a body in the data* (decided 2026-12-26): a `BodyConflictError`, as for body text, even when both name the same kind, since the kind would have two sources and the pseudo-header would be written twice. Section 2.7, Appendix A, fixtures `030` and `031`.
    - [ ] *A fixture for a body that ends with a newline*, written with an empty line after it, to pin the new rule from both sides.
    - [ ] *[pipeline-state-space.md](pipeline-state-space.md)* has vectors for the hydrate stage only; parse and dispatch are missing.

- [ ] **6. A JSON Schema for `.httpt-ir`: What Is Left**
  - **Tags**: spec, ir
  - **Idea**: Publish the IR's shape as a JSON Schema file in this repository, so any tool in any language can check an `.httpt-ir` file, and CI checks every fixture against it.
  - **Context**: Raised 2026-12-24 with ToLook 4. The IR's shape exists only as prose in [incubation.md](incubation.md) section 4.5 and as a JSDoc typedef in [js/packages/core/src/types.js](js/packages/core/src/types.js); [test-fixtures/verify.js](test-fixtures/verify.js) checks that fixture files exist and parse, not their shape. A recorder writing IR files in another project has nothing to check them against.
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
      - *No implicit index*: `provided` always writes its index, so section 4.3 lost the implicit default and the ambiguity error.
      - *The same shape in a data context*: `StreamDefinition` (section 4.2) is shared, so `data.body` and stream references in data are written the same way.
    - [ ] Generate the JS typedef or TypeScript types from it, replacing the hand-written `HttptIR`.
    - **Related**: **ToLook 4**, **ToLook 5**.

---

## Resolved Architectural Decisions

*(No resolved architectural decisions recorded yet.)*

---

- [ ] **7. The Index Shift Map: What the Check Leaves Open**
  - **Tags**: fixtures, map
  - **Idea**: Settle the questions about `.httpt-map` that the fixtures don't yet force an answer to.
  - **Context**: Since 2026-12-25 [test-fixtures/verify.js](test-fixtures/verify.js) checks every fixture's map without `hydrate` (`mapProblem` in [js/packages/test-utils/index.js](js/packages/test-utils/index.js)): outside the map's entries `.httpt` and `.httpt-r` are identical, each entry covers exactly one tag or nothing, and no tag is left without an entry. The map also records text injected from `data.headers` and `data.body`, as an entry with `original-length` 0 at the place of injection (section 1.2), because the map is the output of the template and the data together (confirmed by the owner 2026-12-25); fixtures `009`, `010` and `011` gained those entries.
  - **Investigation**:
    - [ ] A fixture with injected headers and a body in the template: the case where the old maps were silently wrong, since every position in the body shifts. None covers it.
    - [ ] An error inside injected text maps back to the place of injection, though its cause is in the data. Is that enough, or should the entry say where it came from?
    - [ ] Headers and a body injected together make two entries at the same `original-start` (as in `011`). One merged entry would say the same; two was chosen so each injection is one entry.
    - [ ] Line endings: are the offsets counted before or after `\r\n` is normalised (section 3.2)? Every fixture uses `\n`.
    - *Rejected 2026-12-26: an object at the file's root* (`{ "schema-version", "entries": [...] }`), so that fields could be added later. The map is produced as a stream of entries, one per departure, and a wrapping object works against that. The root stays a bare array.
      - [ ] If a field for the whole map is ever needed (the unit of the offsets, a version), ways that keep it a stream: one entry per line (JSON Lines), which is also easier to read as a stream than a JSON array; or a first entry of another kind.
    - [ ] Units: characters, UTF-16 units or bytes. Every fixture is ASCII before its last tag; one with a non-ASCII value before a tag would settle it. The check counts UTF-16 units, as JavaScript strings do.

- [ ] **8. The HTTP Version Is Optional, Accepted and Dropped: What Is Left**
  - **Tags**: spec, ir
  - **Idea**: The version no longer travels through the pipeline. A `.httpt` or `.httpt-r` may write one, the parser checks its form and drops it, and the IR has no `version`. Two pieces of this are not done.
  - **Context**: Decided and written 2026-12-25: [incubation.md](incubation.md) section 4.8 has the rule and the reasons. Before that the version was a required IR field, copied from the Request-Line in the first draft; only `dispatchCurl` read it (to pick `--http1.1`, `--http2` and so on), `dispatchFetch` could not, and the fixtures planned for it were never written.
  - **Investigation**:
    - *Decided*:
      - *Fully optional in both lines*: `GET /path` and `GET /path HTTP/1.1` give the same IR; so do `200`, `HTTP/1.1 200` and `HTTP/2 200 OK`.
      - *Telling the lines apart*: a Status-Line's first token is a version or three digits.
      - *Any well-formed version*: `HTTP/<digit>` or `HTTP/<digit>.<digit>`, so `HTTP/2 200` pasted from a tool parses, though HTTP/2 never writes it on the wire.
      - *A third Request-Line token that is not a version is a syntax error*, not dropped: most often a space left in the URI.
    - *Done*: sections 2.1, 1.2, 4.5, 4.6, 2.8 and 4.8; `version` removed from every fixture IR, the identity template, the types, `dispatchCurl` and the echo server; fixtures `017` (`HTTP/2` on a request), `027` (no version on a request), `028` (a Status-Line that is only `201`) and `029` (`HTTP/2 200`).
    - [x] *A fixture for the syntax error*: `032-error-space-in-target`, an `HttpSyntaxError` of the parse stage (2026-12-26).
    - [ ] *Forcing a version where the client can* (a leaning): an option of the adapter, beside the scheme (`dispatchCurl(ir, scheme, { httpVersion })`, a CLI flag). `dispatchCurl` lost the ability when it stopped reading `ir.version`; nothing used it.

- [ ] **9. The Specification Grouped by Format: Rewording Left to Do**
  - **Tags**: spec
  - **Idea**: [incubation.md](incubation.md) is now one file grouped by format, with a table of contents: overview, `.httpt`, `.httpt-r` and the map, `.httpt-ir`, examples, the SDK. Paragraphs were moved whole. What is left is rewording, so each chapter is complete for its format.
  - **Context**: Raised 2026-12-25: the file was arranged by topic, so each format was scattered and hard to read alone. Done 2026-12-26.
    - *Rejected: one file per format.* It was tried (pull request 127, closed). Sections either kept their old numbers, which then ran across files and out of order within each, or were renumbered per file, which hid how the formats relate. The file is about 750 lines; its order was the problem, not its size.
  - **Investigation**:
    - [ ] *The parser's rules for `.httpt-r` are still in section 1.2* (the boundary, the final newline, telling a Request-Line from a Status-Line) and in 4.6 and 4.8 (the Status-Line, the version). Chapter 3 should hold them, with the overview only naming the stages.
    - [ ] *`.httpt-map` has no section of its own*: its rules are in the Source Mapping bullet of section 1.2, in 3.3 (which only points back), and in the fixtures' readme.
    - [ ] *`StreamDefinition`* (4.2 to 4.4) is shared by the IR and the data context but sits in the IR chapter; chapter 2 points to it.
    - [ ] *Chapter 6 is another kind of document*: it specifies how a library's functions behave, not a file format. It may deserve a file of its own, with [incubation-js.md](incubation-js.md) beside it; that split has no numbering problem, since nothing in chapters 1 to 5 depends on it.
    - [ ] The design notes (2.8, 3.2, 3.3, 4.7, 4.8) now sit with their formats but still read as notes; fold each into the rule it explains, or keep them as the "why" at the end of each chapter.

- [ ] **10. An Archive Layer on Top of the IR, and Access for Agents**
  - **Tags**: recording, ir
  - **Idea**: The IR is in use as an archival format: a recorder keeps every request and response as `.httpt-ir` files. Keep the IR itself the description of one message, and let what an archive needs beyond that grow as a layer on top: first as one recorder's conventions, later perhaps as a document of its own and a server that gives agents access to a large set of exchanges (MCP is the obvious candidate).
  - **Context**: Raised 2026-12-26. Several questions in **ToLook 4** were answered "left to the recorder" one at a time (a body's file, the mark for a removed secret, the scheme, time and pairing). This item names what they have in common, so it isn't read as "http-template is not for archives".
  - **Investigation**:
    - *The line today*: the specification describes one message. Fields a recorder adds are allowed and ignored by other readers (section 4.5, *Unknown fields*).
    - *What an archive needs that one message doesn't have*: which response answers which request; time and duration; the scheme, port and final URL; a failure with no response; what was removed as secret, in a header, a query or a body; where a large or binary body's bytes are; the same body stored once though seen many times.
    - *A parsed view beside the exact text* (`text` with `json` next to it, raised 2026-12-26): useful only to someone reading a stored message, so it belongs to this layer, not to the IR. The specification keeps exactly one key in a body. A recorder stores `text`, which is exact and one `jq '.body.text | fromjson'` away from the parsed form, and may add the parsed view in a field of its own.
    - *When to write it down*: after the first recorder has been used for a while. Its field names and folder layout are then the draft, with real use behind them.
    - [ ] *Access for agents*: reading raw files with `jq` and `grep` works for a small set. For a big one an agent needs to ask questions: list the endpoints seen, show the exchanges for one, compare responses over time, find the statuses an endpoint returned. Whether that is an MCP server, a CLI, or an index file an agent reads first.
    - [ ] Whether the layer lives in this repository or in one of its own.
    - **Related**: **ToLook 4**.

- [ ] **11. Three Documents by Reader, and a Definition File per Artifact**
  - **Tags**: spec
  - **Idea**: Rebuild the specification around who reads it, starting from the part that is most settled: the formats. Each artifact gets a definition file a machine can check; then the prose is sorted into three documents.
  - **Context**: Raised 2026-12-26 while reading the regrouped specification. It reads unevenly because it switches, paragraph by paragraph, between telling a user how to use the thing, telling the story of how it works, and laying down rules for an implementer.
  - **Investigation**:
    - *The framing* (2026-12-26): not five file formats, but two inputs and three contracts between stages, each with a saved form so it can be tested.
      - *Inputs a person provides*: the template (`.httpt`, always written by someone) and the data (an object in a library call; `.data.json` for the CLI and for fixtures).
      - *Runtime contracts*: `.httpt-r` (between `hydrate` and `parse`), the map (entries emitted while hydrating, read by the parser to point an error back at the template, then dropped), and the IR (between `parse` and `dispatch`). In the ideal case a user never sees them.
      - *Why they have file forms*: fixtures, which are how an implementation in any language proves it keeps the contracts, and debugging with the CLI. So each needs a saved form that is exactly defined.
      - *The map is a sequence of entries held in memory*; the JSON array of `.httpt-map` is its saved form. The definition that matters is one entry.
      - *The IR is the exception*: also a format in its own right, written and read without the pipeline (a recorder, someone bringing their own HTTP client). Its part of `contracts.md` must stand alone.
    - *Nouns: one definition file per artifact*, in the notation that is standard for its kind.
      - [x] `.httpt-ir`: [httpt-ir.schema.json](httpt-ir.schema.json) (JSON Schema).
      - [x] `.httpt-map`: [httpt-map.schema.json](httpt-map.schema.json) (2026-12-26).
      - [x] `.data.json`: [httpt-data.schema.json](httpt-data.schema.json) (2026-12-26). It takes `StreamDefinition` and the header shape from the IR schema, so they are defined once. All three are run against every fixture by the tests in [js/packages/test-utils/test/](js/packages/test-utils/test/).
      - [x] `.httpt-r`: [httpt-r.abnf](httpt-r.abnf) (2026-12-26), in ABNF, the notation the HTTP RFCs use. It ends with the five rules a grammar can't state. `resolvedProblem` in [js/packages/test-utils/index.js](js/packages/test-utils/index.js) follows it by hand, and [test-fixtures/verify.js](test-fixtures/verify.js) runs it over every fixture.
        - *Choices the grammar forced*, each open to change:
          - [ ] *Spaces in the first line*: one or more between tokens, none at the start or end. Planned fixture `018-bizarre-spacing` is about this.
          - [ ] *Header names* are HTTP tokens, with an optional leading colon for a pseudo-header; no space before the colon.
          - [ ] *Header values*: any visible characters and UTF-8, with the spaces and tabs around them not part of the value; may be empty.
          - [ ] *Body type values* are lower case (`json`, not `JSON`), while the name `:httpt-body-type` is matched without regard to case.
          - [ ] *Line endings*: `\n` or `\r\n`, each line by itself, so a file may mix them.
          - *The request target* (decided 2026-12-26) is a path that starts with `/`, or `*`. An absolute URI is a syntax error: section 4.7 already rejected it as a way to carry the scheme, and passed through it would silently override the scheme and host in `dispatchFetch`, which builds the URL with `new URL(ir.uri, ...)`. Fixture `019-absolute-uri`.
          - [ ] *`HttpSyntaxError`* is the name given to the parser's error for a text the grammar refuses (Appendix A). Chosen while writing the fixtures; open to a better name.
        - [ ] The checker is written by hand from the grammar, not generated from it, so the two can drift. A parser generated from the ABNF would close that.
      - [x] `.httpt`: [httpt.abnf](httpt.abnf) (2026-12-26), in ABNF. It covers the templating layer only (where the tags are and how one is written), since a template need not look like an HTTP message: any part may come from a tag. `templateTags` in [js/packages/test-utils/index.js](js/packages/test-utils/index.js) follows it, and [test-fixtures/verify.js](test-fixtures/verify.js) runs it over every fixture template and checks that the tags it finds are exactly the entries of the map with an `original-length` above 0. Error fixtures `033-error-unclosed-tag` and `034-error-unknown-function`.
        - *Choices the grammar forced*, each open to change:
          - *A parameter* (decided 2026-12-26) is a path: names joined by dots, each going one level into the data, where a number is a place in a list (`user.tags.0`). A name starts with a letter and continues with letters, digits, `-` and `_`. A tag cannot read `headers` or `body`, alone or as the start of a path, since those keys are injected whole: a `TemplateSyntaxError`. Fixtures `035-nested-parameter` and `036-error-reserved-parameter`.
          - *Contract verification* (decided 2026-12-26, section 6.2.2): first names are compared strictly and a mismatch is an error, as before. An expected entry may itself be a path; for a first name listed with paths, a nested mismatch is a warning, returned and not thrown. `verifyContract` returns the list of warnings. Not implemented, and no fixtures yet.
          - *A missing value at hydration* (decided 2026-12-26): a path that leads to no value in the data is a `MissingArgumentError` from the hydrator, at any depth. The spec had named that error for static analysis only and said nothing of the data. A key present with `null` is not missing. Fixture `037-error-missing-value`.
          - [ ] *What each function does with `null`*, an object or a list (`raw` of an object, `url` of `null`) is not specified.
          - *A key that contains a dot stays a limit* (decided 2026-12-26): reaching it would need quoting inside a path (`a.'a.b'.b`), too much grammar for a rare case.
          - [ ] *Spaces inside a tag* are optional (`{{user-id|url}}`), spaces and tabs only: a tag stays on one line.
          - [ ] *At least one function*: `{{ user-id }}` is a syntax error, following "`raw` is mandatory for all direct injections".
          - [ ] *The function names are listed in the grammar*, lower case only, so an unknown function is a syntax error and a new built-in changes the grammar.
          - [ ] *No function arguments*: section 2.3 shows `function-two(arg-one, arg-two)`, but no built-in takes any, so the grammar has no form for them until one does.
          - [ ] *A string literal has no escape sequences*: single or double quotes, and to write one kind of quote the other kind goes around it. A text with both kinds needs two tags or a raw block.
          - [ ] *`}}` outside a tag is ordinary text*, so a JSON body may end with `}}`; `{{` always opens a tag.
        - *Raw blocks are tabled* (decided 2026-12-26) and are out of the spec and the grammar. A literal `{{` is written as `{{ '{{' | raw }}`, and a large text full of `{{` comes from the data through one tag, which also escapes it for where it lands. The old markers `{{- raw -}}` and `{{- endraw -}}` read, to someone who knows Jinja or Liquid, as a value named `raw` with whitespace trimmed; `{% raw %}` was rejected because a second opener would need its own escape. If a need shows up, the form to use is `{{ | open-raw }}` and `{{ | close-raw }}`: a tag without a parameter can't be taken for a value, and `{{` stays the only special sequence. Still to solve then: the map entries the markers make, and a block that holds its own closing marker.
        - *Streams in parameters stay* (decided 2026-12-26). Dropping the three `stream-as-*` functions was considered, as the hardest part to implement and one no fixture uses, and refused: streaming is the feature the owner values most. The case to keep in mind: a template for an image-recognition API that asks for three things, an API token, a model name and a photo as a stream, and writes the photo as Base64 inside a JSON body (`"{{ photo | stream-as-base64 }}"`) without holding it in memory.
        - [x] *That case has a fixture*: `038-stream-base64-in-json-body` (2026-12-26), shaped after a real call the owner makes to an image-recognition API: a token, a model, a prompt and a photo. What it settled, each open to change:
          - *A body that holds a stream is not written to `.httpt-r`.* The hydrator adds `:httpt-body-type: provided`, the IR's body is `{ "provided": 0 }`, and the assembled body is the output stream. Examples 5.1 and 5.2 of the spec wrote the Base64 into the text, which is not streaming, and are corrected.
          - *The files*: the input stream is `*.data.json-provided-stream-0`, as the fixtures readme already foresaw; the expected body is `*.httpt-ir-provided-stream-0`.
          - [ ] *The map takes the body whole*: one entry from the empty line that ends the head to the end of the template, with nothing in its place. An error inside such a body can't be pointed back at the template through the map. The other way, positions that count into the output stream, would make the map describe two outputs.
          - [ ] *Two arrays of streams, both counted from 0*: `{ "provided": 0 }` in the data is the photo, in the IR it is the assembled body.
        - [ ] *What the real case showed and the fixture does not cover*:
          - The length of a streamed body is not known before it is sent, so there is no `Content-Length`: the adapters send it chunked (`fetch` needs `duplex: 'half'`), and some servers refuse a chunked request.
          - A prompt kept in a file would be a stream of text inside a JSON string: `stream-as-utf8` followed by `json-string`. Whether a stream function can be followed by an escaping one, and stay a stream, is not specified.
          - Base64 needs no JSON escaping, so `stream-as-base64` inside a JSON string is safe as it is.
          - `stream-as-utf8`, `stream-as-is`, a stream in the head, two streams in one body and multipart still have no fixture.
        - *`json-key` stays* (decided 2026-12-26), though it escapes exactly as `json-string` does: it says what the author means, and costs one name for the same function. Section 2.4.2 now says so.
        - [ ] No fixture has a string literal.
        - [ ] *`TemplateSyntaxError` from the hydrator*: Appendix A named it for static analysis only; the fixtures now expect the hydrator to throw it too.
      - [ ] As each definition lands, take the matching prose out of [incubation.md](incubation.md).
    - *Verbs: the transformations between artifacts* stay prose, since a grammar can't say "drop the final newline" or "the map must fit both texts": `hydrate` (template and data to `.httpt-r` and a map), `parse` (`.httpt-r` to an IR), `dispatch` (an IR to a request).
    - *Then three documents*, replacing [incubation.md](incubation.md):
      - [ ] `contracts.md`, for an implementer, human or AI: the definition files and the strict rules of each transformation, the low-level API, the errors. First, since fixtures and implementations depend on it. The IR part must stand alone, for someone who writes IR files without the pipeline.
      - [ ] `guide.md`, for someone who wants to use it: a template and its data, the functions, injection, the examples, running it with `fetch` or `curl`.
      - [ ] `how-it-works.md`, for someone curious or evaluating: the pipeline as a story, why `.httpt-r` and the map exist, the design notes, future explorations.
    - [ ] *Rule IDs*: give each rule in `contracts.md` a short ID and have each fixture name the rules it tests, so the test matrix becomes "rule to fixtures" and shows which rules have no fixture. That is the input an agent needs to implement test-first in any language.
    - *Not a move*: many paragraphs mix all three kinds and must be pulled apart, so it can't be checked line by line as the regrouping was. One pull request per step.
    - **Related**: **ToLook 9** (rewording inside the current file; this replaces most of it), **ToLook 6**.

- [ ] **12. Move the Tests and Fixture Tooling to TypeScript on Bun**
  - **Tags**: js-sdk, fixtures
  - **Idea**: Rewrite the JavaScript tests and the fixture tooling in TypeScript, run by Bun, with `dax-sh` where a script shells out. The owner has had great success with this setup in other projects, and it is already this repository's rule for scripts ([docs/seeded/scripting/readme.md](docs/seeded/scripting/readme.md)).
  - **Context**: Raised 2026-12-26. Today everything under [js/](js/) and [test-fixtures/verify.js](test-fixtures/verify.js) is CommonJS, run by `node --test` with `node:assert`, and typed only through JSDoc comments. CI installs Node 24 and runs `npm ci` and `npm test`.
  - **Investigation**:
    - *What would move*:
      - The fixture tooling: [test-fixtures/verify.js](test-fixtures/verify.js) and the helpers in [js/packages/test-utils/index.js](js/packages/test-utils/index.js) (the fixture loader, the echo server, `mapProblem`, `resolvedProblem`).
      - The tests in `js/packages/*/test/`, from `node:test` to `bun test`.
      - The schema checks, which use `ajv`.
    - *What it buys*: real types for the IR, the map and `StreamDefinition`, checked where they are used, in place of JSDoc; one tool that runs TypeScript, tests and scripts with no build step; the fixture generators written during this work as throwaway Bun scripts could be kept beside the fixtures.
    - *Decided 2026-12-26*:
      - *What a user installs is always plain JavaScript.* A package published as TypeScript can't be used everywhere: a browser doesn't run it, and Node refuses to strip types from files inside `node_modules`. TypeScript is for the tests and the tooling; if the library's source ever becomes TypeScript, it is compiled to JavaScript, with type declarations, when published.
      - *The core runs anywhere*: browser, Node, Bun, Deno. It uses web-standard APIs only (`fetch`, `ReadableStream`, `Uint8Array`, `atob`). Anything tied to one runtime is a companion beside it, never a requirement: `@httpt/cli` with `dispatchCurl` (it spawns a process) is the first.
      - *Order*: the fixture tooling first, then the tests, the library last if at all. TypeScript on Bun with `dax-sh` is much easier to review.
    - [x] `dispatchFetch` decoded a Base64 body with Node's `Buffer`; it now uses `atob` and a `Uint8Array` (2026-12-26).
    - [ ] *The core is CommonJS* (`require`, `module.exports`), which a browser can't load without a bundler. ES modules are the form that runs everywhere.
    - [ ] *The `NativeStream` type* in [js/packages/core/src/types.js](js/packages/core/src/types.js) names `node:stream` and `Buffer`; the core's own type should name only web-standard ones, with the Node ones accepted by a companion.
    - [ ] *Proving "runs anywhere"*: the main suite is TypeScript on Bun. The same fixtures should also be run through the shipped JavaScript on Node, as a thin second check, and later in a browser. Fixtures are how any implementation on any runtime proves itself.
    - [ ] *`dax-sh` fits where a test shells out*: `dispatchCurl` spawns `curl` with `node:child_process`. That is library code and stays; `dax-sh` is for the scripts and tests around it.
    - [ ] *CI*: `oven-sh/setup-bun` in place of, or beside, `setup-node`; `bun install` and `bun test`.
    - [ ] *Types from the schemas* (**ToLook 6**): with TypeScript in place, generate the IR's types from [httpt-ir.schema.json](httpt-ir.schema.json) instead of writing them by hand.
    - **Related**: **ToLook 6**, **ToLook 11**.

- [ ] **13. Default Values Written in the Template**
  - **Tags**: spec, templating
  - **Idea**: Let a template carry a value for a parameter the data leaves out: `{{ html | default('...') | raw }}`. Part of the data is then baked into the template, and a template with every parameter defaulted needs no data at all.
  - **Context**: Raised 2026-12-26 while tabling raw blocks. Jinja, Liquid and Twig all have a `default` filter written this way, so it is the familiar form.
  - **Investigation**:
    - *Not to be built yet* (2026-12-26): recorded as an idea only. It is the costlier of the two ideas raised that day: arguments, escape sequences and a change to contract checking. Every feature of the templating layer is written again in every language, so one that is hard to implement waits for a real need.
    - *Ways to write it*, compared 2026-12-26. The rule worth keeping is that the pipe has one meaning: what stands after a `|` is a function, and it takes what stands before.
      - `{{ value | default('x') | raw }}`: Jinja's form. A function like any other, but it brings arguments into the grammar.
      - `{{ value | 'x' | raw }}`: the pipe would also mean "or else", so a reader has to look at what follows each `|` to know which it is. Rejected.
      - `{{ value | or | 'x' | raw }}`: an operator between two operands, written as if it were two pipe steps. `or` is not a function of what precedes it, and a literal after a pipe is not a function. Rejected.
      - `{{ value ?? 'x' | raw }}`: the fallback is part of the parameter, before the first pipe, with its own operator. The pipes are untouched and no function takes arguments: in the grammar, `parameter` becomes one or more paths or string literals joined by `??`, read from the left until one has a value (`{{ nick ?? name ?? 'anonymous' | raw }}`). `??` means "missing" in JavaScript, Dart, C#, Swift and PHP; Jinja's `or` looks similar but tests for falsy values, so it would mislead. *Refused by the owner (2026-12-26)*: an operator suggests there is more syntax of its kind (`?.`, `||`, comparisons), and a reader would expect an expression language that is not there. No form is preferred now; the idea waits for a real template that needs a default.
      - `{{ value, 'x' | first-not-empty | raw }}`: the parameter is a list of operands and a function picks from it. The pipe keeps its one meaning, and the same form would carry other functions of several inputs later (joining, for one). The cost is in what it makes general: every function then needs a rule for a list (`raw` of two values), a list written in a tag sits beside a list that is a value of the data (`user.tags`), and a missing operand must reach the function instead of raising `MissingArgumentError`, so "missing" becomes a value that is passed around. `??` does the one job with none of that. Kept as the form to look at if functions of several inputs are ever wanted for their own sake.
      - `{{ value + 'x' | raw }}`: reads as joining the two, not as a fallback. Rejected.
    - *A different place for it: a pseudo-header* (raised 2026-12-26), such as `:httpt-default: user-id=1234`, one line per parameter among the headers. The hydrator reads the line, keeps the value for when the data has none, and leaves the line out of the hydrated text, as the parser leaves out `:httpt-body-type`.
      - *For it*: it looks like the rest of the file; the tags and the grammar of a tag do not change at all; a parameter used in five places gets its default once; and the lines read as a list of what the template takes.
      - *The strongest point against it* (the owner's, 2026-12-26): the templating layer does not know the HTTP format, and this would make it. [httpt.abnf](httpt.abnf) defines tags in a text and nothing else; a default written as a header line means the hydrator reads header lines, their names and their values. It already knows a little: it finds the end of the head to inject headers and a body, and it looks for a line named `:httpt-body-type` to refuse a conflict. Both only find a place or a name; neither reads a value out of a line and acts on it. A default in a tag (`??`) keeps the layers apart.
      - [ ] *A tag in the first line comes before any header*, so a single pass cannot know its default yet. The head would be held back until its end before anything is written. The head is small and header injection already looks ahead, but it is a real change to the one-pass rule.
      - [ ] *A header value is one line*, with the spaces around it dropped, so a long text or one with line endings (a template of another system) does not fit.
      - [ ] *It does not help with a literal `{{`*: the hydrator looks for tags in every line, this one included.
      - [ ] *The value is text*: a number or `true` for `json-value` needs a rule (read the value as JSON when it parses as JSON?).
      - [ ] *The map*: the removed line is an entry with a `hydrated-length` of 0, line ending included.
      - [ ] *Section 4.7.1.1 refused YAML frontmatter* for being data about the template inside the template. A pseudo-header is a milder form of the same thing, and has a precedent in `:httpt-body-type`.
      - *Beside `??`*: `??` is local to one tag, works in the first line and needs no look-ahead; the pseudo-header is better when a parameter is used many times. They do not exclude each other, which is a reason to pick one.
    - *Arguments written as further pipe steps* (raised 2026-12-26): `{{ user | if-not-defined | 123 }}`, and in general `{{ 1 | plus | 2 }}`, where what follows a function is its remaining arguments.
      - *Rejected, for how it reads and parses*: in `{{ x | f | g }}` nothing says whether `g` is the next function or an argument of `f`. Only the number of arguments `f` takes decides, so a tag cannot be read, by a person or by the grammar, without a table of every function. A data key may also have a function's name (`raw`). If a function ever takes arguments, `f(a, b)` shows where they begin and end.
      - *`plus` is the first step of an expression language*, which the templating layer leaves out on purpose.
    - *A tag that declares a default and outputs nothing* (raised 2026-12-26): `{{ 123 | default | "user-id" }}`, anywhere in the text. It is the pseudo-header idea without its main fault: the templating layer still knows nothing of HTTP. What it keeps of that idea's problems: a tag before the declaration (the first line, usually) cannot know the default in one pass; a tag alone on its line leaves an empty line, which ends the head (**ToLook 14** has the same problem); and a tag that changes what later tags do is a new kind of tag. If declared defaults are wanted, a form that fits today's grammar better is a string literal sent to a function, as with comments.
    - *A cheaper variant, `or-nothing`* (raised 2026-12-26): `{{ term | or-nothing | url }}` hydrates a missing value as empty text in place of the `MissingArgumentError`. It is `default('')` without the cost: no arguments and no escape sequences, only one more function name.
      - [ ] *Empty text is only sometimes what "optional" means.* It suits a query value (`?q=`) or part of a path. It does not remove the thing around it: a header stays as `X-Trace:` with an empty value, a query parameter stays as `q=`, and `"name": {{ name | or-nothing | json-value }}` hydrates to broken JSON. Leaving a whole line or key out needs a condition, which the templating layer does not have on purpose.
      - *Optional headers are already covered*: a header that is sometimes there goes in `data.headers` and is injected only when given (section 2.6).
      - [ ] *It shares three questions with `default`*: it must be followed by a function that escapes, it makes the parameter optional for contract verification, and "missing" needs its definition.
    - [ ] *It brings function arguments into the grammar*, which [httpt.abnf](httpt.abnf) leaves out today because no built-in takes any.
    - [ ] *String literals then need escape sequences*: a default of any length will hold both kinds of quote sooner or later. Backslash escapes as in JSON and Jinja (`\'`, `\"`, `\\`, `\n`, `\t`) are the known form.
    - [ ] *What a default may be*: a string only, or any JSON literal (`default(42)`, `default(true)`, `default(null)`), which `json-value` needs to produce anything but a quoted string.
    - [ ] *`default` is not an escaping*: it must come first in the chain and be followed by one, so the rule "at least one function" becomes "ends with a function that escapes".
    - [ ] *One line*: a tag stays on one line today, which makes a long default awkward.
    - [ ] *Contract verification* (section 6.2.2) checks that the data has exactly the template's parameters; a parameter with a default becomes optional.
    - [ ] *"Missing" needs a definition*: the key is absent, or also when its value is `null` or an empty string (Jinja and Liquid differ here).
    - **Related**: **ToLook 11**.

- [ ] **14. Comments in a Template**
  - **Tags**: spec, templating
  - **Idea**: A way to write a note in a template that does not reach the hydrated text.
  - **Context**: Raised 2026-12-26 by the owner as `{{ | comment('Here is a nice comment about this json') }}`. Plain HTTP has no comments, and JSON bodies have none either, so the templating layer is the only place for one.
  - **Investigation**:
    - *Not to be built yet* (2026-12-26): recorded as an idea only. The second form below is cheap, but the whole-line rule is not. Every feature of the templating layer is written again in every language, so one that is hard to implement waits for a real need.
    - *Two forms*:
      - `{{ | comment('...') }}`: a tag without a parameter, as proposed. It needs function arguments in the grammar (**ToLook 13** needs them too).
      - `{{ '...' | comment }}`: a string literal sent to a function that outputs nothing. It fits [httpt.abnf](httpt.abnf) as it is; only the name `comment` joins the list of functions.
    - *Rejected*: Jinja's `{# ... #}`, for the reason `{% raw %}` was: a second opener that needs its own escape.
    - [ ] *A comment on a line of its own leaves an empty line*, and in the head an empty line ends the headers. Mustache has the rule to borrow: a tag that outputs nothing and stands alone on its line takes the whole line with it, line ending included.
    - [ ] *The map*: a comment makes an entry with a `hydrated-length` of 0, covering the tag and, when it stood alone, its line ending.
    - [ ] *Quotes inside a comment* need the escape sequences of **ToLook 13**, or the other kind of quote around the text.
    - [ ] *One line*: a tag stays on one line today, so a long comment is several tags.
    - **Related**: **ToLook 11**, **ToLook 13**.

## Related Documentation

- [agents.md](agents.md) — Agent guidelines and ToLooks rules.
- [docs/seeded/tolooks/readme.md](docs/seeded/tolooks/readme.md) — ToLooks concept and lifecycle guide.
