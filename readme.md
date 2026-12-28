# HTTP Template (httpt)

HTTP templating that is universal and looks like plain HTTP: a template is an HTTP request with `{{ parameter | function }}` placeholders, and it resolves into a structured JSON form of the request that any HTTP client can execute.

```http
GET /api/v1/search?q={{ search-term | url }} HTTP/1.1
Host: {{ api-host | raw }}
Authorization: Bearer {{ auth-token | raw }}
```

**Status (2026-12-24): shelved in incubation since July 2026, reopened for one narrow use.** The specification is mostly written, the implementation is mostly stubs. The part being picked up now is the Intermediate Representation (`.httpt-ir`) as a format for keeping recorded HTTP requests and responses; see [Current need](#current-need).

## Why it exists

There was no HTTP templating format that is independent of a language or a tool and still reads as the HTTP it produces. The plan was:

1. Write a specification.
2. Have AI agents implement it in full, in every language worth having.
3. Ship a CLI on top, usable the way `curl` is.

Step 2 needed test cases an agent could develop against (TDD), language-agnostic so every implementation shares them. Building that set of fixtures turned out to be a large undertaking of its own, and the project was shelved there.

## The pieces

| File kind | What it is |
| --- | --- |
| `.httpt` | The template: HTTP text with `{{ }}` tags. |
| `.data.json` | The values a template is hydrated with. |
| `.httpt-r` | The resolved template: HTTP text, plus the `:httpt-body-type` pseudo-header. |
| `.httpt-map` | The Index Shift Map: maps positions in `.httpt-r` back to `.httpt`, for error messages. |
| `.httpt-ir` | The Intermediate Representation: a request or a response as JSON, the contract between parsing and execution. |

The pipeline is `hydrate` (template + data → `.httpt-r`), `parse` (`.httpt-r` → `.httpt-ir`) and `dispatch` (`.httpt-ir` → a request made by `fetch`, `curl`, Dart's `HttpClient`, …).

Design points worth keeping:

- **`provided` bodies**: a body can be a stream handed over at run time, referenced from the data or the IR by its index in a `streams` array, so a large payload never passes through the template text or memory.
- **Fixtures as the specification for implementations**: [test-fixtures/e2e/](test-fixtures/e2e/) holds one set of files per case (template, data, resolved text, map, IR, provided streams, expected error), so an implementation in any language is checked against the same vectors.
- **The identity template**: a two-line template that, hydrated with an IR, reproduces the request, because headers and body can be injected from the data.
- **Its own small templating layer**: no existing templating engine is implemented alike in every language, so this one is written again for each, from the grammar and the fixtures. That is why it stays small: no conditions, no loops, no expressions, and a new feature is thought over twice before it goes in (**ToLooks 13** and **14** hold two that wait).
- **Explicit escaping**: every tag names its function (`raw`, `url`, `json-value`, `json-string`, `json-key`, `stream-as-*`); nothing is escaped by guessing.

## Where things are

| Document | Content |
| --- | --- |
| [contracts.md](contracts.md) | The strict rules, for whoever implements it: what each stage takes, gives back and refuses, rule by rule, each rule with an ID and the fixtures that test it. Chapter 8 is the one to read for writing or reading IR files. Its last chapter lists what is not yet specified. |
| [incubation.md](incubation.md) | The older specification, now without the rules that moved to [contracts.md](contracts.md): how to write a template, the design notes, examples, and the parts about sending a request. |
| [incubation-js.md](incubation-js.md) | Design of the JavaScript SDK's streaming `hydrate`. |
| [httpt-ir.schema.json](httpt-ir.schema.json) | The definition of an `.httpt-ir` file, as a JSON Schema, for checking IR files in any language. |
| [httpt-map.schema.json](httpt-map.schema.json) | The definition of an `.httpt-map` file, as a JSON Schema. |
| [httpt-data.schema.json](httpt-data.schema.json) | The definition of a `.data.json` file, as a JSON Schema. |
| [httpt.abnf](httpt.abnf) | The definition of the templating layer of an `.httpt` file, as an ABNF grammar. |
| [httpt-r.abnf](httpt-r.abnf) | The definition of an `.httpt-r` file, as an ABNF grammar. |
| [pipeline-state-space.md](pipeline-state-space.md) | The input states the pipeline must handle; only the hydrate stage is filled in. |
| [test-fixtures/e2e/readme.md](test-fixtures/e2e/readme.md) | What the fixtures cover and how a test runner must use them. |
| [test-fixtures/e2e/test-matrix.md](test-fixtures/e2e/test-matrix.md) | Fixtures by dimension: 36 written, 2 planned. |
| [tolooks.md](tolooks.md) | Open questions and work to pick up. |

## Current state

| Area | State |
| --- | --- |
| Specification | Written for requests and, since December 2026, for the IR of responses. Adapters that answer with a response, or capture one, are future work (section 7.1). |
| Fixtures | 36 cases, checked for consistency in CI by [test-fixtures/verify.js](test-fixtures/verify.js). Protocol quirks and malformed JSON are planned, not written. |
| JS `hydrate`, `parse`, `build`, `execute` | Stubs in [js/packages/core/](js/packages/core/). Two attempts at `hydrate` were closed and kept as ToLooks 2 and 3. |
| Definition files | JSON Schemas for `.httpt-ir`, `.httpt-map` and `.data.json`, and ABNF grammars for `.httpt` and `.httpt-r`, each checked against every fixture in CI. Every artifact now has one (**ToLook 11**). |
| JS `dispatchFetch`, `dispatchCurl` | Implemented and tested against the fixtures' IR files. |
| CLI ([js/packages/cli/](js/packages/cli/)) | Skeleton: `emit` (IR → `curl`) works, `hydrate`, `parse` and `run` are stubs. |
| Other languages (Dart, …) | Not started. |
| Static analysis (`verifyContract`) | Specified only. |

Tests: `cd js && npm ci && npm test`.

## Directions

Not being worked on; kept so the project can be resumed.

- **Finish the fixtures**, so an agent can implement `hydrate` and `parse` test-first. This is what stopped the project.
- **A reference implementation** in JavaScript, then the same in other languages against the same fixtures.
- **A CLI** that runs a template as `curl` runs a URL.
- **Responses**: adapters that answer with a response IR or capture one, and mocking and asserting built on them (specification section 7.1).
- **More body formats**: `xml-*` and `yml-*` functions next to `json-*`.
- **Archives of exchanges**: the IR is already used to keep recorded requests and responses. What an archive needs beyond one message (which response answers which request, when, what was removed, where large bodies are) is for now each recorder's own convention. Once one has settled in use, it could become a document of its own on top of the IR, and a server that lets agents search and read a large set of exchanges, for example over MCP (**ToLook 10**).

## Current need

A neighbouring project wants to keep every HTTP request it makes and every response it gets, as files an agent can read with ordinary tools, to analyse how endpoints behave. The `.httpt-ir` format is close to what it needs, and it needs only the format: a recorder writes IR files directly, without `hydrate` or `parse`.

The IR now covers responses ([contracts.md](contracts.md), chapter 8). Where a recorder keeps the bytes of a large or binary body is left to the recorder, which names the file in a field of its own. A recorder marks the secrets it removed the same way, in fields of its own. So the IR is used as the format of an archive, while the specification describes one message and leaves the archive around it to the recorder. What is still open is code, mainly a function that captures an exchange as IR files, in **ToLook 4** in [tolooks.md](tolooks.md).
