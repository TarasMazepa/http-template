# HTTP Template Specification

> **The strict rules have moved to [contracts.md](contracts.md).** What each stage takes, gives back and refuses is defined there, rule by rule, and where the two documents disagree, [contracts.md](contracts.md) is right. This document keeps what is not a rule: how to write a template, why the formats are as they are, the examples, and the parts about sending a request, which are not settled (**ToLook 16** in [tolooks.md](tolooks.md)). Sections whose content moved whole are kept as headings that point there, so that section numbers stay as they were.

## Table of Contents

- [1. Overview](#1-overview)
  - [1.1 Introduction & Philosophy](#11-introduction--philosophy)
  - [1.2 The Parsing & Execution Workflow](#12-the-parsing--execution-workflow)
- [2. The Source Template (.httpt)](#2-the-source-template-httpt)
  - [2.1 The Format of .httpt](#21-the-format-of-httpt)
  - [2.2 Anatomy of the Template](#22-anatomy-of-the-template)
  - [2.3 Templating Syntax](#23-templating-syntax)
  - [2.4 Built-in Escaping Options](#24-built-in-escaping-options)
  - [2.5 Common Cases & Variations](#25-common-cases--variations)
  - [2.6 Dynamic Header Injection](#26-dynamic-header-injection)
  - [2.7 Dynamic Body Injection](#27-dynamic-body-injection)
  - [2.8 Design Exploration: The Identity Template](#28-design-exploration-the-identity-template)
- [3. The Resolved Template (.httpt-r) and the Index Shift Map (.httpt-map)](#3-the-resolved-template-httpt-r-and-the-index-shift-map-httpt-map)
  - [3.1 Bridging the Representation Gap](#31-bridging-the-representation-gap)
  - [3.2 Design Note: Line Endings (\n vs \r\n)](#32-design-note-line-endings-n-vs-rn)
  - [3.3 Design Note: Source Mapping Trade-off](#33-design-note-source-mapping-trade-off)
- [4. The Intermediate Representation (.httpt-ir)](#4-the-intermediate-representation-httpt-ir)
  - [4.1 The Intermediate Representation (IR)](#41-the-intermediate-representation-ir)
  - [4.2 The StreamDefinition Schema](#42-the-streamdefinition-schema)
  - [4.3 Stream Reference Validation](#43-stream-reference-validation)
  - [4.4 Stream Orchestration](#44-stream-orchestration)
  - [4.5 IR JSON Schema](#45-ir-json-schema)
  - [4.6 Requests and Responses](#46-requests-and-responses)
  - [4.7 Design Note: Transport Protocol & Scheme](#47-design-note-transport-protocol--scheme)
  - [4.8 Design Note: The HTTP Version](#48-design-note-the-http-version)
- [5. End-to-End Examples](#5-end-to-end-examples)
  - [5.1 Example 1: Complex User Update Request](#51-example-1-complex-user-update-request)
  - [5.2 Example 2: Binary File Upload](#52-example-2-binary-file-upload)
  - [5.3 Example 3: Hydrated Requests to JSON](#53-example-3-hydrated-requests-to-json)
  - [5.4 Example 4: A Bodyless Request (GET)](#54-example-4-a-bodyless-request-get)
  - [5.5 Example 5: A Response](#55-example-5-a-response)
- [6. HTTP Template SDK](#6-http-template-sdk)
  - [6.1 Environments & Hydration Contexts](#61-environments--hydration-contexts)
  - [6.2 Static Analysis & Contract Verification](#62-static-analysis--contract-verification)
  - [6.3 The Testing Processing Workflow](#63-the-testing-processing-workflow)
  - [6.4 Developer Experience & The Smart Hydrator](#64-developer-experience--the-smart-hydrator)
  - [6.5 SDK API Reference](#65-sdk-api-reference)
- [7. Future Explorations](#7-future-explorations)
  - [7.1 Working with Responses](#71-working-with-responses)
  - [7.2 Roadmap & Contributing](#72-roadmap--contributing)
- [Appendix A: Error Dictionary](#appendix-a-error-dictionary)

## 1. Overview

### 1.1 Introduction & Philosophy

**HTTP Template** is a templating tool for defining HTTP requests using a syntax that resolves into raw HTTP format (RFC 9110/9112).

At its core, it performs string replacement on raw HTTP text. To handle the data formatting required for valid HTTP requests, it provides a set of explicit functions to encode parameters (e.g., JSON escaping, URL encoding, or binary file streaming).

The tool consumes a template, hydrates it using the explicit signature `hydrate(template, data, streams = [])`, and outputs a structured JSON Intermediate Representation (`.httpt-ir`). The `streams` argument is an array of **native I/O objects** (e.g., `ReadableStream`, `Buffer`, `Blob`, or `File` handles, depending on the SDK environment) passed as a third argument, separate from the `data` context. The `data.json` context must now only contain pure configuration variables. This IR can then be used by various execution clients to perform the actual network request.

This document serves as the technical specification for the templating syntax, the parsing workflow, and the IR schema.

### 1.2 The Parsing & Execution Workflow

The execution of an .httpt file consists of three stages: Hydrate, Parse, and Execute.

* **Hydrate Stage Mechanism (Single-Pass State Machine)** / Implements / hydration as a single-pass streaming state machine rather than relying on heavy regex engines or intermediate ASTs.
  * **Input:** Consumes either a file stream or an in-memory string, reading it character-by-character.
  * **Output:** Writes in-place, outputting either directly to a hydrated `.httpt-r` file ("Resolved") or streaming directly into the downstream parser.
  * **Performance:** Achieves O(1) memory overhead since it does not build intermediate data structures for the template logic.
  * **Source Mapping:** The Index Shift Map is generated effortlessly on the fly during this single pass by tracking the integer differences between a `read-cursor` and a `write-cursor` whenever the output departs from the source. That happens in three cases, and each makes one entry: a `{{ parameter | function-name }}` tag is resolved (`original-length` is the tag's length), or text is injected from `data.headers` or `data.body` *(see Sections 2.6 and 2.7)* (`original-length` is `0`, at the place of injection; headers and a body make an entry each), or a body that holds a stream is moved to the output stream *(see Section 2.4.3)* (`hydrated-length` is `0`, and `original-length` is the rest of the template). Outside the entries, `.httpt` and `.httpt-r` are identical, character for character.
* **Parse Stage Mechanism (Parser)** / Deconstructs / the hydrated `.httpt-r` string or stream using a fast parser designed for a strict subset of HTTP.
  * **Separation of Head and Body:** The parser scans the hydrated string or stream strictly for the first double newline (`\r\n\r\n` or `\n\n`). Everything before is the Head; everything after is the Body. *(See Design Note: Line Endings in Section 3.2 for rationale).* If the parser reaches the End of File (EOF) before encountering a double newline, it must gracefully finalize the Head state and assume the request has no body.
  * **Head Parsing:** The Request Line and Headers are parsed using fast, string splitting. The Request Line is split by spaces, and headers are split by the first colon (`:`).
  * **The rules of parsing** (the final newline, telling a Request-Line from a Status-Line, the optional version, the request target, malformed text) are in [contracts.md](contracts.md), chapter 7.
  * **O(1) Body Handoff:** A body that is a stream (`:httpt-body-type: provided`) is never read by the parser: it is handed on as it came, without being buffered. For a body written in the text, the descriptions of this project disagree. This bullet used to say that the parser stops at the boundary and hands on everything after it unread, and [incubation-js.md](incubation-js.md) still draws it so; the fixtures, and [contracts.md](contracts.md) after them, have the parser put a `text`, `json` or `base64` body into the IR. Which of the two holds in a running program is open: **OPEN-17** in [contracts.md](contracts.md).
  * **Error Handling:** Syntax errors (like malformed headers) caught during this string splitting must still query the **Index Shift Map** to point the error back to the exact character index in the user's original `.httpt` file.
* **Execute Stage Mechanism** / Hands off / the fully resolved request to the execution client (e.g., `fetch`, `curl`) if the parsed request is valid.

## 2. The Source Template (.httpt)

### 2.1 The Format of .httpt

At its core, the structure of an `.httpt` file is **modeled after** the standard HTTP message format (RFC 9110/9112). While the source template (`.httpt`) may contain placeholders that do not conform to HTTP syntax, the *hydrated result* (`.httpt-r`) must structurally represent a valid HTTP request. The file is always divided into three distinct parts:

1. **The Request Line:** Defines the method and the target URI (which can be templated). An HTTP version may follow, as it does in plain HTTP; it is optional and is not kept *(see Section 4.8)*.
2. **The Headers:** A list of key-value pairs.
3. **The Body (Optional):** Separated from the headers by a mandatory blank line.

### 2.2 Anatomy of the Template

```http
[METHOD] [PATH_AND_QUERY] [Optional HTTP_VERSION]
[Header-Name]: [Header-Value]
[Header-Name]: [Header-Value]

[Optional Body]
```

### 2.3 Templating Syntax

Where the tags are in a template and how one is written is defined by the grammar in [httpt.abnf](httpt.abnf), written in ABNF. It covers the templating layer only: a template need not look like an HTTP message, since any part of it may come from a tag. The hydrated text must, and [httpt-r.abnf](httpt-r.abnf) defines that.

Templates use a linear processing workflow based on data injection and transformations. The basic syntax is:
`{{ parameter | function-name }}`

To apply multiple transformations, chain them using the pipe operator (`|`). Functions are processed from left to right:
`{{ parameter | function-one | function-two(arg-one, arg-two) }}`

* Parameters refer to keys in the data context (e.g., `user-id`). A name starts with a letter and continues with letters, digits, `-` and `_`.
* A parameter may be a path into a nested value, written with dots: `{{ user.address.city | raw }}` reads `data["user"]["address"]["city"]`. A number is a place in a list, counted from 0: `{{ user.tags.0 | url }}`. A key that itself contains a dot cannot be named.
* **A path that leads to no value is an error.** When the data has no value at a tag's path, at any depth, the hydrator throws a `MissingArgumentError` (see Appendix A): `{{ user-id | raw }}` with no `user-id`, `{{ user.name | raw }}` when `user` has no `name` or is not an object, `{{ user.tags.1 | url }}` when the list has one item. Nothing is ever hydrated as empty text in place of a missing value. A key that is present with the value `null` is not missing.
* A tag cannot read `headers` or `body`, alone or as the start of a path. Those two keys of the data are reserved and injected whole *(see Sections 2.6 and 2.7)*; a tag that names one is a `TemplateSyntaxError`.
* A tag has at least one function, stays on one line, and may be written without the spaces: `{{user-id|url}}`.
* A `}}` outside a tag is ordinary text, so a JSON body may end with `}}`. A `{{` always opens a tag *(see Section 2.4.4)*.
* No built-in function takes arguments yet, so the grammar has no form for them; the chained example above shows the intended shape.
* Functions are specific transformations applied to the data before injection into the HTTP stream.

### 2.4 Built-in Escaping Options

#### 2.4.1 Core Functions
These handle basic data injection and URL safety.

* **raw Mechanism** / Injects / the variable exactly as provided in the data map with zero escaping or transformation. Mandatory for all direct injections (`{{ host-url | raw }}`).
* **url Mechanism** / Encodes / the value (e.g., space becomes `%20`, `#` becomes `%23`) for safe use in URL paths or query parameters (`{{ path | url }}`).

#### 2.4.2 JSON Functions
Designed to allow precise control over JSON structure without breaking syntax. Similar granular patterns (`xml-*`, `yml-*`) will follow in the future.

* **json-value Mechanism** / Serializes / the parameter into its JSON representation (e.g., boolean `true`, list `[1,2]`, object `{"k":"v"}`). If the variable is a string, it includes the surrounding quotes. If it is a boolean or number, it remains unquoted (`{{ obj | json-value }}`).
* **json-string Mechanism** / Escapes / internal characters only (e.g., newlines, tabs, and internal double quotes `"` becomes `\"`). It does not wrap the output in quotes, allowing it to be concatenated inside a larger string (`{{ bio | json-string }}`).
* **json-key Mechanism** / Escapes / a string specifically for use as a JSON property key (`{{ name | json-key }}`). In JSON a key is a string, so `json-key` escapes exactly as `json-string` does and, like it, adds no quotes. It exists to say what is meant; an implementation may write it as another name for the same function.

#### 2.4.3 Streaming Transformations
These functions are 'Streaming Transformations' that operate on the `StreamDefinition` context. They instruct the execution engine how to resolve a stream into a payload.

* **stream-as-base64 Mechanism** / Encodes / the binary content of a stream into a Base64 string, ideal for JSON image uploads (`{{ path | stream-as-base64 }}`).
* **stream-as-utf8 Mechanism** / Reads / a stream and ensures the content is encoded as UTF-8 in the request body. Useful for injecting external text, GraphQL queries, or XML.
* **stream-as-is Mechanism** / Streams / the stream as a raw binary payload, bypassing text encoding. This is used for `multipart/form-data` uploads or binary body transfers.
* **A body that holds a stream is itself a stream.** When a tag in the body reads a stream, the hydrator does not write the body into the `.httpt-r` text at all: that would hold the whole stream in memory as text. It writes the head, adds the pseudo-header `:httpt-body-type: provided`, and hands the body over as one output stream: the body's text with its other tags resolved, and each stream's bytes (encoded as its function says) at the place of its tag. The IR's body is then `{ "provided": 0 }`. In the Index Shift Map this is one entry that takes the template's body whole, from the empty line that ends the head, and puts nothing in its place; the tags inside it get no entries of their own.
* **multipart/form-data (Note):** Multipart requests are single HTTP requests. The body is divided into multiple sections, separated by a `boundary` string defined in the `Content-Type` header.

#### 2.4.4 Escaping Template Tags

A `{{` always opens a tag, so text that needs a literal `{{` cannot write it directly. There are two ways:

* **A string literal.** A parameter written in single or double quotes is used as it is, in place of a value from the data: `{{ '{{' | raw }}`. There are no escape sequences inside the quotes; to write one kind of quote, the other kind goes around it.
* **From the data.** A large text full of `{{`, such as another system's template inside a JSON body, is given as a value and injected with one tag: `"template": "{{ vue-source | json-string }}"`. The function then escapes it for the place where it lands.

A `}}` outside a tag needs nothing: it is ordinary text.

### 2.5 Common Cases & Variations

HTTP Template supports common HTTP request patterns through explicit function-based variable substitution.

#### 2.5.1 Case 1: GET/DELETE
Standard requests without a body pass dynamic data via query parameters. Use the `{{ parameter | url }}` function to ensure parameters are correctly percent-encoded.

```http
GET /api/v1/search?q={{ search-term | url }}&limit={{ limit-count | raw }} HTTP/1.1
Host: {{ api-host | raw }}
Authorization: Bearer {{ auth-token | raw }}
Accept: application/json

```
*(Note: The parser is DX-friendly. If a file ends immediately after the last header, EOF is treated as a valid boundary. No trailing blank lines are required).*

#### 2.5.2 Case 2: Structured Payloads (JSON/XML)
To send structured data, define the `Content-Type` header and use `{{ parameter | json-* }}` functions to format the request body. The execution client automatically calculates the `Content-Length`.

```http
POST /v1/webhooks HTTP/1.1
Host: api.example.com
Content-Type: application/json

{
  "event": "{{ event-name | json-string }}",
  "payload": {{ event-data | json-value }}
}
```

#### 2.5.3 Case 3: Form URL-Encoded
For form submissions, set the `Content-Type` to `application/x-www-form-urlencoded` and use `{{ parameter | url }}` for all form field values.

```http
POST /oauth/token HTTP/1.1
Host: auth.example.com
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials&client_id={{ client-id | url }}&client_secret={{ secret-key | url }}
```

#### 2.5.4 Case 4: Multipart Form Data
For file uploads, set the `Content-Type` to `multipart/form-data` and include a `boundary` definition. Use `{{ parameter | stream-as-is }}` to inject binary data into specific body parts.

```http
POST /api/uploads HTTP/1.1
Host: api.example.com
Content-Type: multipart/form-data; boundary=----WebKitFormBoundary7MA4YWxkTrZu0gW

------WebKitFormBoundary7MA4YWxkTrZu0gW
Content-Disposition: form-data; name="description"

{{ file-description | raw }}
------WebKitFormBoundary7MA4YWxkTrZu0gW
Content-Disposition: form-data; name="document"; filename="{{ file-name | raw }}"
Content-Type: application/pdf

{{ document-stream | stream-as-is }}
------WebKitFormBoundary7MA4YWxkTrZu0gW--
```

### 2.6 Dynamic Header Injection

The Hydration Stage supports dynamic header injection without requiring explicit template placeholders. The `data` context object reserves the `"headers"` keyword for this purpose. The shape of the `data` context, with its two reserved keys, is defined by the JSON Schema in [httpt-data.schema.json](httpt-data.schema.json).

* **Dynamic Header Injection Mechanism** / Injects / a dynamic array of headers into the generated `.httpt-r` output without requiring explicit placeholders.

If provided, the `"headers"` property must be an array of objects exactly matching the IR schema: `[{ "name": "Header-Name", "value": "Header-Value" }]`.

**The Insertion Rule:** These headers MUST be appended to the very bottom of the existing headers block, exactly preceding the mandatory blank line (`\n\n` or `\r\n\r\n`) that separates the HTTP Head from the Body.

#### 2.6.1 Example Usage

Given a simple `GET` request:

**Template (`request.httpt`):**
```http
GET /api/data HTTP/1.1
Host: api.example.com
```

**Context Data (`data.json`):**
```json
{
  "headers": [
    { "name": "Authorization", "value": "Bearer token123" },
    { "name": "X-Custom-Tracking", "value": "xyz789" }
  ]
}
```

**Output (`request.httpt-r`):**
```http
GET /api/data HTTP/1.1
Host: api.example.com
Authorization: Bearer token123
X-Custom-Tracking: xyz789

```

### 2.7 Dynamic Body Injection

The `"body"` key is a reserved keyword in the `data` context object. It must strictly adhere to the `StreamDefinition` schema *(see Section 4.2)*, e.g. `{ "json": { "id": 1 } }` or `{ "provided": 0 }`.

* **Dynamic Body Injection Mechanism** / Injects / the pseudo-header `:httpt-body-type:` with the key that `data.body` has (`text`, `json`, `base64` or `provided`) into the HTTP Head (using the same lookahead buffer mechanism as dynamic headers) if `data.body` is present, and then appends the body content after the double-newline boundary.
* **Strict Conflict Prevention:** If `data.body` is provided, the source `.httpt` template MUST NOT contain its own body, and MUST NOT contain a `:httpt-body-type:` pseudo-header. The body and its kind then come from the data alone. A pseudo-header in the template is refused even when it names the same kind as `data.body`: the kind would have two sources, and the hydrated file would carry the pseudo-header twice.
* **Implementation Note (O(1) Collision Detection):** To maintain the single-pass memory footprint, the state machine should transition to a 'Body' state after the double-newline. If it reads any non-whitespace character from the source template while in this state AND `data.body` is defined, it must immediately throw a `BodyConflictError` (see Appendix A). The pseudo-header is caught the same way, in the Head: when the state machine reads a header line named `:httpt-body-type` (case-insensitively) AND `data.body` is defined, it throws the same error.

### 2.8 Design Exploration: The Identity Template

A core goal of HTTP Template is the definition of a "Canonical Identity Template." This is a specialized `.httpt` file designed to consume a full `.httpt-ir` object as its data context. The goal is to ensure that for any valid request `r`: `Execute(Parse(r)) == r`.

This problem is now functionally complete and solved. Because `hydrate` natively consumes both `headers` and `body` dynamically from the IR schema, the Canonical Identity Template requires zero complex conditional logic.

The final, exact Canonical Identity Template is as follows:

```http
{{ method | raw }} {{ uri | raw }}
Host: {{ host | raw }}

```

This simple 2-line template, when hydrated with an IR JSON context, will perfectly reconstruct any valid HTTP request ($Execute(Parse(r)) == r$) including dynamic headers, binary streams, and bodyless `GET` requests.

## 3. The Resolved Template (.httpt-r) and the Index Shift Map (.httpt-map)

The text of a `.httpt-r` file is defined by the grammar in [httpt-r.abnf](httpt-r.abnf), written in ABNF, the notation the HTTP RFCs use. The grammar says which texts are well formed; what the parser makes of one is in [contracts.md](contracts.md), chapter 7.

### 3.1 Bridging the Representation Gap

Because a hydrated `.httpt-r` file is a flat text stream, the parser needs a mechanism to determine the body type without content-sniffing. This is handled via the `:httpt-body-type` pseudo-header:

* `:httpt-body-type: provided`: Signals that the body content is handled as an in-memory reference (e.g., stream, Blob, or Buffer). This avoids serialization and disk I/O for large payloads or live streams. The body is omitted from the intermediate file contents.
* `:httpt-body-type: base64`: Signals that the binary data is embedded directly in the intermediate text files as a Base64-encoded string. This ensures the data persists in a text-based format where streaming is not feasible.
* `:httpt-body-type: text` (Default): Signals that the body is a standard UTF-8 string. This is the default if no pseudo-header is present.
- `:httpt-body-type: json`: Signals that the body is a JSON string. The Parse Stage **must** buffer this content and parse it into a native JSON value for the IR `body.json` field. (Note: This is an exception to the O(1) body handoff rule, as the parser must read the full body to perform validation and conversion).

**Implementation Note:** The parser consumes this pseudo-header to decide which key the IR `body` has and **MUST strictly remove it** from the final header set. It is an internal artifact and is never part of the executed HTTP message. It is recognized case-insensitively.

### 3.2 Design Note: Line Endings (\n vs \r\n)

While the official HTTP specification (RFC 9110/9112) strictly requires `CRLF` (`\r\n`) for line terminators, HTTP Template relaxes this requirement for templates.

Because the hydrated `.httpt-r` output is consumed by execution clients (e.g., `curl`, `fetch`) rather than being streamed directly to a raw TCP socket, the parser fully supports standard Unix `LF` (`\n`) line endings. This allows developers to write and format `.httpt` files naturally in any modern text editor, relying on the underlying HTTP client to enforce standard wire-level formatting during execution. If direct socket execution is supported in the future, the **output generation** can be updated to normalize line endings automatically.

### 3.3 Design Note: Source Mapping Trade-off

See the 'Source Mapping' subsection in the Processing Workflow (Section 1.2) for the Index Shift Map implementation and rationale.

The shape of a `.httpt-map` file is defined by the JSON Schema in [httpt-map.schema.json](httpt-map.schema.json).

## 4. The Intermediate Representation (.httpt-ir)

### 4.1 The Intermediate Representation (IR)

Once the Parse Stage **deconstructs** the hydrated `.httpt-r` string, it maps the extracted HTTP components into a strictly defined Intermediate Representation (IR).

To ensure maximum portability across execution environments (Dart, Node.js, CLI) and to enable deterministic unit testing, the IR is defined as a standard JSON structure. This serves as the definitive contract between the *Parse Stage* and the *Execute Stage*.

*(Note: While the Intermediate Representation is structurally a standard JSON object, it is saved to disk using the proprietary `.httpt-ir` extension to maintain the ecosystem namespace and avoid tooling conflicts).*

An IR describes one HTTP message: a request or a response *(see Section 4.6)*. Two properties hold for both:

* **It is the message as a program holds it, not the bytes on the wire.** An IR written from what an HTTP client reports carries that client's view of the message: header names may be lower-cased, repeated headers merged, and a compressed body already decompressed. HTTP/2 and HTTP/3 messages, which have no text form on the wire, are described with the same fields. The IR makes no promise of wire fidelity.
* **It has no direction.** Nothing in an IR says whether the message was sent, was received, or is yet to be sent. The same response IR can be what a server is about to answer with, what a client received, or what a test expects.

### 4.2 The StreamDefinition Schema

Moved to [contracts.md](contracts.md): rules **IR-8** and **IR-9**.

### 4.3 Stream Reference Validation

Moved to [contracts.md](contracts.md): rules **DAT-4** and **DAT-5**.

### 4.4 Stream Orchestration

The following rules dictate how streams are handled during execution:

* **Materialization (Metadata):** Any stream used in Request-Line or Headers MUST be buffered into memory (materialized) during hydration. If the stream is too large, throw an error.
* **Concatenation (Body):** Any streams used in the Body MUST be concatenated via a streaming pipeline (O(1) memory) and piped directly to the network socket.

**Streaming is made possible, not required.** The formats and the pipeline are built so that a large body never has to be held in memory, and so that nothing needs rewriting when it must not be. Whether a given request is in fact sent as a stream is a choice of the execution, not of the template, the data or the IR, and there are good reasons to buffer instead: a server that refuses a request without a `Content-Length`, a client that cannot stream a request body, or a retry, which needs the body a second time. An execution adapter may therefore read a `provided` body whole into memory before sending. How that choice is offered to a caller is left to each execution adapter. Between the stages a body is always passed along as a stream: `hydrate` hands it to `parse`, and `parse` to the adapter, without reading it. If it is buffered at all, that happens once, in the adapter, just before sending. The `.httpt-r`, `.httpt-map` and `.httpt-ir` files mark where one stage ends and the next begins; a running program holds them in memory and writes none of them, and they exist as files for fixtures and for looking at what a stage produced. Nothing in the specification changes with that choice: the same template, data and IR serve both.

### 4.5 IR JSON Schema

Moved to [contracts.md](contracts.md), chapter 8, which can be read alone by a program that only writes or reads IR files. The same shape is published as a JSON Schema in [httpt-ir.schema.json](httpt-ir.schema.json).

Two reasons stay here. `headers` is a list and not a dictionary, so that several headers with the same name are all kept. And a `json` body is held as a parsed value, so that an IR needs no doubly escaped strings.

### 4.6 Requests and Responses

An IR describes a request or a response, and its own fields say which. The rules are in [contracts.md](contracts.md): **IR-2**, **IR-4** and **IR-5** for the IR, and **PAR-7** and **PAR-12** for the Status-Line that a response template begins with.

A response template begins with a Status-Line, `[Optional HTTP_VERSION] [STATUS] [Optional Reason Phrase]`, in place of the Request-Line. No method is three digits, so a line that is only `200` is a response. The reason phrase is accepted and dropped, because it follows from the status and HTTP/2 does not send one. Everything else is the same for both kinds of message: the templating syntax, the injection of headers and of a body, and the body types.

**What a response IR is for:**

* **Templating a server's responses:** a server or a mock hydrates a response template, parses it into a response IR, and answers with it. This mirrors what a client does with a request.
* **Preserving responses:** the ones a client received and the ones a server sent, in one form that ordinary tools can read.
* **Asserting:** a test compares the response it got with an expected response IR.
* **Replaying:** a mock answers with preserved response IRs, so tests run on real answers.

### 4.7 Design Note: Transport Protocol & Scheme

A fundamental quirk of bridging raw HTTP with modern execution clients (like `fetch` or `curl`) is that standard origin-form HTTP requests (RFC 9110/9112) do not inherently include the `http://` or `https://` scheme.

```http
GET /api/v1/search HTTP/1.1
Host: api.example.com
```

In standard network traffic, the protocol is determined entirely by the transport layer (e.g., opening a TCP socket on port 80 vs. a TLS socket on port 443). However, because the HTTP Template *Execute Stage* hands payloads off to high-level clients that require fully qualified URLs, the Processing Workflow needs a way to resolve the scheme.

To solve this, HTTP Template approaches the problem in two phases:

#### 4.7.1 Current Solution: Out-of-Band Configuration
To preserve the pristine, RFC-compliant nature of `.httpt` files, the template itself remains completely ignorant of the transport protocol. The scheme and port are pushed out-of-band and provided by the execution environment.

* **CLI Environment:** Configured via flags (e.g., `httpt run --scheme https submit.httpt`).
* **SDK Environment (Dart/JS):** Passed as configuration objects (e.g., `httpt.execute(template, data, { scheme: 'https' })`).

This keeps the parser lightweight and strictly focused on verifying standard HTTP text without needing complex URI scheme resolution.

##### 4.7.1.1 Alternative Approaches Considered

During the design phase, we evaluated and rejected several other options to ensure the format remains pure and predictable:

* **Absolute URIs (`GET https://api.example.com/v1 HTTP/1.1`):** While technically permitted by RFC 9110/9112 (mostly for proxies), it clutters the request line and makes the required `Host` header partially redundant.
* **Port Inference from `Host`:** Guessing the scheme based on the port (e.g., assuming `:443` means `https`) is brittle. It forces the executor to default to `https` when omitted, and breaks entirely if an API runs HTTPS on a non-standard port like `8443`.
* **YAML Frontmatter:** Injecting a metadata block at the top of the file was discarded because it breaks the "it's just a raw HTTP string" philosophy and complicates the parsing Processing Workflow.

### 4.8 Design Note: The HTTP Version

Plain HTTP/1.x text ends its Request-Line and begins its Status-Line with a version, so a `.httpt` or `.httpt-r` file may write one. It is optional, and the IR has no field for it: the parser accepts a version and drops it.

* **It belongs to the connection, not to the message.** Client and server settle the version between them when they connect. A template that says `HTTP/2` can be sent over HTTP/1.1, and the other way round.
* **HTTP/2 and HTTP/3 messages carry no version at all.** Only `HTTP/1.0` and `HTTP/1.1` are ever written as text on the wire.
* **Many clients neither take nor report it.** `fetch` gives no say over the version of a request and does not tell the version of a response, so a program that writes IRs from what such a client reports would have nothing true to put in a required field.
* **It is the same kind of fact as the scheme and the port**, which are provided by the execution environment *(see Section 4.7)*. An execution adapter whose client can force a version may offer that as its own option.

**What the parser accepts** is in [contracts.md](contracts.md): rules **PAR-10** and **PAR-11**. Two reasons behind them: `HTTP/2` and `HTTP/3` never appear on the wire, but tools print them (`HTTP/2 200`), and a pasted message should parse. And a third token on a Request-Line that is not a version is refused, not dropped silently, because it is most often a space left in the URI.

An IR written before this rule may still hold a `version`. A reader ignores it, as it ignores any field it does not know *(see Section 4.5)*.

## 5. End-to-End Examples

### 5.1 Example 1: Complex User Update Request

*This request is hydrated via the `hydrate(template, data, streams = [])` 3-argument signature.*

**`update-user.httpt` (The Template)**
```http
POST /v1/users/update HTTP/1.1
Host: {{ api-host | raw }}
Authorization: Bearer {{ token | raw }}
Content-Type: application/json

{
  "{{ dynamic-field | json-key }}": {{ metadata-object | json-value }},
  "name": {{ username | json-value }},
  "description": "User bio: {{ bio | json-string }}",
  "avatar-b64": "{{ avatar-stream | stream-as-base64 }}"
}
```

**`data.json` (The Hydration Context)**
```json
{
  "api-host": "api.example.internal",
  "token": "abc123xyz",
  "dynamic-field": "user preferences",
  "metadata-object": { "theme": "dark", "notifications": false },
  "username": "Generic User",
  "bio": "Software Engineer\nLikes \"South Park\"",
  "avatar-stream": { "provided": 0 }
}
```

**Passing the Native Stream (SDK Example)**
```javascript
// The streams argument is passed as native memory objects
const fileStream = fs.createReadStream('./images/profile.png');
const resolved = hydrate(template, data, [ fileStream ]);
```

**`.httpt-r` (The Hydrated/Resolved Output before client execution)**

The body holds a stream, so it is not written here *(see Section 2.4.3)*:
```http
POST /v1/users/update HTTP/1.1
Host: api.example.internal
Authorization: Bearer abc123xyz
Content-Type: application/json
:httpt-body-type: provided
```

**The body, handed over as a stream**
```json
{
  "user preferences": {"theme":"dark","notifications":false},
  "name": "Generic User",
  "description": "User bio: Software Engineer\nLikes \"South Park\"",
  "avatar-b64": "iVBORw0KGgoAAAANSUhEU..."
}
```

### 5.2 Example 2: Binary File Upload

*This request is hydrated via the `hydrate(template, data, streams = [])` 3-argument signature.*

**`upload-document.httpt` (The Template)**
```http
PUT /api/documents/{{ folder-name | url }}/{{ file-name | url }} HTTP/1.1
Host: api.example.com
Content-Type: application/octet-stream

{{ document-stream | stream-as-is }}
```

**`data.json` (The Hydration Context)**
```json
{
  "folder-name": "user uploads",
  "file-name": "report #1.pdf",
  "document-stream": { "provided": 0 }
}
```

**Passing the Native Stream (SDK Example)**
```javascript
// The streams argument is passed as native memory objects
const fileStream = fs.createReadStream('./docs/report.pdf');
const resolved = hydrate(template, data, [ fileStream ]);
```

**`.httpt-r` (The Hydrated/Resolved Output before client execution)**
```http
PUT /api/documents/user%20uploads/report%20%231.pdf HTTP/1.1
Host: api.example.com
Content-Type: application/octet-stream
:httpt-body-type: provided
```

The body is the file's bytes, handed over as a stream and never written as text.

### 5.3 Example 3: Hydrated Requests to JSON

*Note: The original template for this output was hydrated via the `hydrate(template, data, streams = [])` 3-argument signature.*

Given a hydrated `.httpt-r` string whose body is JSON written in the text:

```http
POST /v1/users/update HTTP/1.1
Host: api.example.internal
Authorization: Bearer abc123xyz
Content-Type: application/json
:httpt-body-type: json

{
  "user preferences": { "theme": "dark", "notifications": false },
  "name": "Generic User"
}
```

The Parse Stage will output the following IR JSON:

```json
{
  "schema-version": "1.0",
  "host": "api.example.internal",
  "method": "POST",
  "uri": "/v1/users/update",
  "headers": [
    { "name": "Authorization", "value": "Bearer abc123xyz" },
    { "name": "Content-Type", "value": "application/json" }
  ],
  "body": {
    "json": {
      "user preferences": {
        "theme": "dark",
        "notifications": false
      },
      "name": "Generic User"
    }
  }
}
```

### 5.4 Example 4: A Bodyless Request (GET)

When a request does not contain a body, the `body` key is completely omitted from the Intermediate Representation.

Given the following hydrated `.httpt-r` string:

```http
GET /api/v1/search?q=term HTTP/1.1
Host: api.example.com
Authorization: Bearer abc123xyz

```

The Parse Stage will output the following IR JSON:

```json
{
  "schema-version": "1.0",
  "host": "api.example.com",
  "method": "GET",
  "uri": "/api/v1/search?q=term",
  "headers": [
    { "name": "Authorization", "value": "Bearer abc123xyz" }
  ]
}
```

### 5.5 Example 5: A Response

Given the following hydrated `.httpt-r` string:

```http
HTTP/1.1 404 Not Found
Content-Type: application/json
Set-Cookie: session=abc123
Set-Cookie: seen=1
:httpt-body-type: json

{ "error": "no such user", "id": 123 }
```

The Parse Stage will output the following IR JSON. The reason phrase is dropped, and there is no `method`, `uri` or `host`:

```json
{
  "schema-version": "1.0",
  "status": 404,
  "headers": [
    { "name": "Content-Type", "value": "application/json" },
    { "name": "Set-Cookie", "value": "session=abc123" },
    { "name": "Set-Cookie", "value": "seen=1" }
  ],
  "body": {
    "json": {
      "error": "no such user",
      "id": 123
    }
  }
}
```

## 6. HTTP Template SDK

### 6.1 Environments & Hydration Contexts

Because HTTP Template delegates the actual network request to underlying clients, the data supplied for hydration depends on the execution environment:

* **Command Line (CLI):** Operates primarily on files. You provide a `.httpt` file and a data source (e.g., via `--data payload.json`, env vars, or stdin). The CLI hydrates it into a `.httpt-r` string, parses it into the IR, and passes it directly to a standard client like `curl`.
* **JavaScript / Dart SDK:** Operates entirely in memory. You pass the template as a raw string directly to the execution function, along with a dictionary/map of your data. The library hydrates and parses it in-memory, executing the request using standard APIs like `fetch` or `dart:io HttpClient`.

*Note: When using the SDK, the `streams` array accepts native platform objects (`Uint8Array`, `ReadableStream`, etc.). When using the CLI, the runner handles mapping local file paths to these native streams before passing them to the hydrator.*

### 6.2 Static Analysis & Contract Verification

Because `.httpt` templates are often loaded dynamically at runtime, the ecosystem provides a lightweight verification library to statically analyze templates before they are hydrated or executed. This ensures that templates are syntactically sound and fulfill strict data contracts.

The verification Processing Workflow performs two distinct checks:

#### 6.2.1 Structural/Syntax Verification

Moved to [contracts.md](contracts.md): rule **VER-1**.

#### 6.2.2 Data Contract Verification

Moved to [contracts.md](contracts.md): rules **VER-2** to **VER-4**.

The reason behind the two levels: the first names are the top-level keys of the data, which is what a caller passes, so they are compared strictly. Below them, static analysis sees the template and the contract, never the data, so it cannot know how long a list will be or what an object will hold; that is why a nested mismatch only warns. The data itself is checked at hydration, strictly (**HYD-4**).

#### 6.2.3 Example SDK Usage

The verifier is designed to be run during initialization or CI/CD pipelines, completely bypassing the Hydrate and Parse stages.

```javascript
import { verifyContract } from '@httpt/core';

const template = `
GET /users/{{ user-id | url }} HTTP/1.1
Host: api.example.com
Authorization: Bearer {{ auth-token | raw }}
`;

// Define the strict contract the application expects to provide
const expectedArguments = ["user-id", "auth-token"];

try {
  // Throws if the syntax is malformed or the first names do not match exactly.
  // Returns the warnings about nested paths: an empty list here.
  const warnings = verifyContract(template, expectedArguments);
} catch (error) {
  if (error.name === 'MissingArgumentError') {
    console.error(`Template requires parameters you didn't provide: ${error.missing}`);
  } else if (error.name === 'UnexpectedArgumentError') {
    console.error(`You provided parameters the template doesn't use: ${error.extra}`);
  } else if (error.name === 'TemplateSyntaxError') {
    console.error(`Malformed template syntax at index ${error.index}`);
  }
}
```

### 6.3 The Testing Processing Workflow

Testing for the HTTP Template ecosystem is managed via a unified End-to-End (E2E) testing matrix. Please refer to `test-fixtures/e2e/readme.md` and `test-fixtures/e2e/test-matrix.md` for the comprehensive test runner specification, test vectors, and coverage roadmap.

### 6.4 Developer Experience & The Smart Hydrator

**Polymorphic Template Input (Stream-In, Stream-Out):**
The SDK's `hydrate` function is highly flexible, accepting the template as either an in-memory string OR a native I/O stream (e.g., `fs.createReadStream`). If a stream is provided, it processes the template character-by-character, allowing for true O(1) memory overhead even for massive templates.

**Polymorphic Data Context:**
Developers do not need to manually manage the 3-argument signature (`hydrate(template, data, streams = [])`) or construct JSON pointers. The `streams` argument is optional (nullable/defaults to an empty array). The SDK accepts a single data object containing primitives, JSON, and native streams. The SDK automatically extracts these streams, maps them to the internal engine, and replaces them with `{ "provided": index }` pointers under the hood.

```javascript
import fs from 'fs';
import { hydrate } from '@httpt/core';

// Both the template and a data variable are passed as native streams
const templateStream = fs.createReadStream('upload.httpt');
const fileStream = fs.createReadStream('large-video.mp4');

const data = {
  userId: "user_123",
  file: fileStream
};

// The SDK handles stream extraction and mapping automatically
const hydrated = await hydrate(templateStream, data);
```

### 6.5 SDK API Reference

#### 6.5.1 The Core Pipeline (Low-Level)

* **`hydrate(template: Resolvable, data: Object, streams: NativeStream[]) -> { resolved: String | Stream, map: Array, bodyStream: NativeStream | null }`**:
  * *Description:* The state machine. Executes single-pass substitution, materializes metadata streams, concatenates body streams, and generates the Index Shift Map.
  * *Names and types are per language:* this signature is language-neutral. `resolved` and `map` may each be a whole value or a stream of chunks or entries, and an SDK names and types them in its own way. The JavaScript SDK returns `{ resolvedStream, mapStream, bodyStream }` *(see [incubation-js.md](incubation-js.md))*.
* **`parse(resolved: Stream | String, optionalBodyStream: NativeStream | null) -> { ir: Object, bodyStream: NativeStream | null }`**:
  * *Description:* The boundary deconstructor. Scans for the `\n\n` boundary, constructs the HTTP Head, consumes `:httpt-body-type`, and hands off the unread body stream.
* **`dispatch* (Execution Adapters)`**:
  * *Description:* A suite of environment-specific target execution functions. Note that `bodyStream` is nullable because text/JSON bodies are passed directly inside the `ir` object.
  * `dispatchFetch(ir: Object, scheme: String, bodyStream: NativeStream | null)`: Maps IR to the Web API `fetch()` configuration.
  * `dispatchDart(ir: Object, scheme: String, bodyStream: NativeStream | null)`: Maps IR to `dart:io` `HttpClient`.
  * `dispatchCurl(ir: Object, scheme: String, bodyStream: NativeStream | null)`: Translates IR into `curl` command-line arguments and spawns a sub-process.

#### 6.5.2 Core SDK Methods (The Facade)

* **`build(template: Resolvable, data: Object, streams: NativeStream[] = []) -> { ir: Object, map: Array, bodyStream: NativeStream | null }`**:
  * *Description:* Orchestrates `hydrate` + `parse`. While the Smart Hydrator can extract streams from the `data` object automatically, users can also explicitly provide the `streams` array. Returns the structured Intermediate Representation (IR), the Index Shift Map, and the O(1) body stream. Ideal for developers bringing their own HTTP clients (e.g., Axios).
* **`execute(template: Resolvable, data: Object, streams: NativeStream[] = [], config: Object) -> Promise<Response>`**:
  * *Description:* The ultimate single-entry point. Orchestrates `hydrate` -> `parse` -> one of the `dispatch*` adapters. The `config` object handles out-of-band network requirements (e.g., `{ scheme: 'https' }`). The user provides a template, data, and optional streams, and receives a standard HTTP Response object back with all streaming handled transparently.

## 7. Future Explorations

### 7.1 Working with Responses

The response IR and the Status-Line are specified *(see Section 4.6)*. Because the Hydrate Stage is agnostic to whether it is processing a request or a response, a response template needs nothing new from it. What is not yet specified is the code around a response IR:

* **Answering:** adapters that answer with a response IR, the counterpart of `dispatch*`. Where a server's handler returns a response object, the adapter converts the IR and its body stream into that object; where a handler writes to a response it was given, the adapter sets the status and headers and pipes the body.
* **Capturing:** the reverse conversions, from an HTTP client's request and response objects to IRs, for preserving the exchanges a program makes.
* **Mocking:** standing up a local server that answers with hydrated response templates or with preserved response IRs.
* **Asserting:** firing a real request and verifying the server's answer against an expected response IR during integration testing.

### 7.2 Roadmap & Contributing

HTTP Template is currently in active incubation. The overarching goal is to build out the parsing and execution Processing Workflow so that `.httpt-ir` files can eventually be executed by any underlying HTTP client (like `fetch`, `curl`, or Dart's `HttpClient`).

If you are interested in building out execution clients, contributing to the parser, or writing static analysis tooling, please refer to the schemas defined in this document.

## Appendix A: Error Dictionary

Moved to [contracts.md](contracts.md), chapter 10.
