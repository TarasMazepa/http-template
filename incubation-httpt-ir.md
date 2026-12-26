# HTTP Template Specification: The Intermediate Representation (.httpt-ir)

Part of the [HTTP Template specification](incubation.md): one HTTP message as JSON. This is the document to read for writing or reading `.httpt-ir` files without the templating pipeline.

Sections keep the numbers they had when the specification was one document, so a reference such as "Section 1.4.6" still holds. [incubation.md](incubation.md) lists the document each section is in.

## 1.4 The Intermediate Representation (.httpt-ir)

### 1.4.1 The Intermediate Representation (IR)

Once the Parse Stage **deconstructs** the hydrated `.httpt-r` string, it maps the extracted HTTP components into a strictly defined Intermediate Representation (IR).

To ensure maximum portability across execution environments (Dart, Node.js, CLI) and to enable deterministic unit testing, the IR is defined as a standard JSON structure. This serves as the definitive contract between the *Parse Stage* and the *Execute Stage*.

*(Note: While the Intermediate Representation is structurally a standard JSON object, it is saved to disk using the proprietary `.httpt-ir` extension to maintain the ecosystem namespace and avoid tooling conflicts).*

An IR describes one HTTP message: a request or a response *(see Section 1.4.7)*. Two properties hold for both:

* **It is the message as a program holds it, not the bytes on the wire.** An IR written from what an HTTP client reports carries that client's view of the message: header names may be lower-cased, repeated headers merged, and a compressed body already decompressed. HTTP/2 and HTTP/3 messages, which have no text form on the wire, are described with the same fields. The IR makes no promise of wire fidelity.
* **It has no direction.** Nothing in an IR says whether the message was sent, was received, or is yet to be sent. The same response IR can be what a server is about to answer with, what a client received, or what a test expects.

### 1.4.3 The StreamDefinition Schema

The `StreamDefinition` schema is a unified data contract applied to both the `data.json` context and the Intermediate Representation (the `body` field). A `StreamDefinition` is an object with **exactly one** of four keys. The key that is present says what kind of value it is, and each key has one type:

* `text`: The value as a UTF-8 string. `{ "text": "hello" }`
* `json`: The value as a JSON value of any kind. `{ "json": { "id": 1 } }`
* `base64`: The value's bytes, Base64-encoded, as a string. `{ "base64": "SGVsbG8=" }`
* `provided`: The value is not written here: it is handed over separately, as a stream, a buffer, a Blob or a file. The integer is its index in the `streams` array. `{ "provided": 0 }`

**Presence decides, not the value.** An implementation MUST test whether the key exists, not whether its value is truthy: `{ "json": null }`, `{ "json": 0 }`, `{ "json": false }` and `{ "text": "" }` are all valid. An object with none of the four keys, or with more than one, is invalid.

### 1.4.4 Stream Reference Validation

When referencing streams within the context, the following validation rules apply:

* **Explicit Index:** A `provided` reference always writes its index (`{ "provided": 0 }`); there is no implicit default.
* **Uniqueness Error:** Every stream reference index MUST be unique. Duplicate indices throw a validation error.

### 1.4.5 Stream Orchestration

The following rules dictate how streams are handled during execution:

* **Materialization (Metadata):** Any stream used in Request-Line or Headers MUST be buffered into memory (materialized) during hydration. If the stream is too large, throw an error.
* **Concatenation (Body):** Any streams used in the Body MUST be concatenated via a streaming pipeline (O(1) memory) and piped directly to the network socket.

### 1.4.6 IR JSON Schema

The JSON object represents the fully resolved message, stripped of all internal parsing artifacts. It has exactly one of `method` (a request) and `status` (a response); *see Section 1.4.7*.

The same shape is published as a machine-readable JSON Schema (draft 2020-12) in [httpt-ir.schema.json](httpt-ir.schema.json), which a validator in any language can check an IR file against. It checks one IR by itself: which fields are required, their types, that a body has exactly one of its four keys, and that the IR is a request or a response and not both. It allows fields it does not name *(see Unknown fields below)*. Where the schema and this section disagree, this section is right and the schema has a bug.

* **`schema-version`**: The version of the IR structure (currently `"1.0"`).
* *A request only:*
  * **`host`**: The extracted target host/authority for the request (e.g., `"api.example.internal"`). Note: The Parse Stage should extract the `Host` header (or `:authority` pseudo-header) to populate this root field.
  * **`method`**: The HTTP method (e.g., `GET`, `POST`).
  * **`uri`**: The exact target path and query string (e.g., `/api/v1/search?q=term`).
* *A response only:*
  * **`status`**: The status code, as an integer (e.g., `200`, `404`).
* **`headers`**: An array of key-value objects. An array is used instead of a standard JSON dictionary to safely preserve multiple headers with the exact same name without data loss.
* `body` *(Optional)*: The payload, as a `StreamDefinition` *(see Section 1.4.3)*: an object with exactly one of these keys.
  * `text`: A standard UTF-8 string payload (used for URL-encoded forms, XML, HTML, or raw strings). The executor sends it exactly as-is.
  * `base64`: A Base64 encoded string. The executor must decode this into a raw byte array before sending over the wire.
  * `json`: A JSON value: usually an object or an array, but any JSON value is allowed, `null` included. The executor natively stringifies it (e.g., JSON.stringify()) before sending, avoiding the need for double-escaped strings in the IR. The IR holds the parsed value, not the original bytes: whitespace, the precision of large numbers and duplicate keys do not survive. A writer that needs a body byte for byte uses `text` or `base64`, or keeps the bytes outside the IR as a `provided` body.
  * `provided`: The payload is provided out-of-band at runtime (e.g., passing a file stream, Blob, or Buffer directly to the execution function). The integer is the index of that stream.

**Unknown fields:** A reader MUST ignore any field it does not know, at the root, inside `body` or inside a header object, and MUST NOT fail because of it. A writer may therefore add fields of its own to an IR; this specification neither supports nor forbids them, and defines no dedicated field for them. Future versions of this specification may add fields, so a writer should give its own fields names unlikely to collide with them (for example, prefixed with its project's name).

**Where the bytes of a `provided` body are kept** is outside this specification. A program that stores IR files on disk, such as a recorder of exchanges, may keep a body's bytes in a file beside the IR and name that file in a field of its own, as above. To a reader that does not know the field, the body is an ordinary `provided` body.

### 1.4.7 Requests and Responses

An IR describes a request or a response, and its own fields say which:

* A **request** has `method`, `uri` and `host`, and no `status`.
* A **response** has `status`, and no `method`, `uri` or `host`.

An IR MUST have exactly one of `method` and `status`. There is no separate field naming the kind, and the name of the file does not decide it: `request.httpt-ir` and `response.httpt-ir` are a convenient convention for an exchange kept in one folder, but an IR that is piped, renamed or held in memory still says what it is. Everything else (`schema-version`, `headers`, `body`) is the same for both, and so are the templating syntax, dynamic header and body injection, and the body types.

**What a response IR is for:**

* **Templating a server's responses:** a server or a mock hydrates a response template, parses it into a response IR, and answers with it. This mirrors what a client does with a request.
* **Preserving responses:** the ones a client received and the ones a server sent, in one form that ordinary tools can read.
* **Asserting:** a test compares the response it got with an expected response IR.
* **Replaying:** a mock answers with preserved response IRs, so tests run on real answers.

**The Status-Line.** In a `.httpt` or `.httpt-r` file a response begins with a Status-Line in place of the Request-Line:

```http
[Optional HTTP_VERSION] [STATUS] [Optional Reason Phrase]
[Header-Name]: [Header-Value]

[Optional Body]
```

* The parser tells the two apart by the first token of the first line: on a Status-Line it is an HTTP version or three digits. No method is three digits, so a line that is only `200` is a response.
* **The version is optional and dropped** *(see Section 1.6.5)*: `200` and `HTTP/1.1 200` produce the same IR.
* `[STATUS]` is three digits and becomes the integer `status`.
* **The reason phrase is accepted and dropped.** `HTTP/1.1 200 OK`, `HTTP/1.1 200` and `200 OK` produce the same IR. The phrase follows from the status and HTTP/2 does not send one, so the IR has no field for it.
* A response has no `host`: the `Host` header is extracted only from a request.

## 1.6 Design Decisions & Trade-offs

### 1.6.1 Design Note: Transport Protocol & Scheme

A fundamental quirk of bridging raw HTTP with modern execution clients (like `fetch` or `curl`) is that standard origin-form HTTP requests (RFC 9110/9112) do not inherently include the `http://` or `https://` scheme.

```http
GET /api/v1/search HTTP/1.1
Host: api.example.com
```

In standard network traffic, the protocol is determined entirely by the transport layer (e.g., opening a TCP socket on port 80 vs. a TLS socket on port 443). However, because the HTTP Template *Execute Stage* hands payloads off to high-level clients that require fully qualified URLs, the Processing Workflow needs a way to resolve the scheme.

To solve this, HTTP Template approaches the problem in two phases:

#### 1.6.1.1 Current Solution: Out-of-Band Configuration
To preserve the pristine, RFC-compliant nature of `.httpt` files, the template itself remains completely ignorant of the transport protocol. The scheme and port are pushed out-of-band and provided by the execution environment.

* **CLI Environment:** Configured via flags (e.g., `httpt run --scheme https submit.httpt`).
* **SDK Environment (Dart/JS):** Passed as configuration objects (e.g., `httpt.execute(template, data, { scheme: 'https' })`).

This keeps the parser lightweight and strictly focused on verifying standard HTTP text without needing complex URI scheme resolution.

##### 1.6.1.1.1 Alternative Approaches Considered

During the design phase, we evaluated and rejected several other options to ensure the format remains pure and predictable:

* **Absolute URIs (`GET https://api.example.com/v1 HTTP/1.1`):** While technically permitted by RFC 9110/9112 (mostly for proxies), it clutters the request line and makes the required `Host` header partially redundant.
* **Port Inference from `Host`:** Guessing the scheme based on the port (e.g., assuming `:443` means `https`) is brittle. It forces the executor to default to `https` when omitted, and breaks entirely if an API runs HTTPS on a non-standard port like `8443`.
* **YAML Frontmatter:** Injecting a metadata block at the top of the file was discarded because it breaks the "it's just a raw HTTP string" philosophy and complicates the parsing Processing Workflow.

### 1.6.5 Design Note: The HTTP Version

Plain HTTP/1.x text ends its Request-Line and begins its Status-Line with a version, so a `.httpt` or `.httpt-r` file may write one. It is optional, and the IR has no field for it: the parser accepts a version and drops it.

* **It belongs to the connection, not to the message.** Client and server settle the version between them when they connect. A template that says `HTTP/2` can be sent over HTTP/1.1, and the other way round.
* **HTTP/2 and HTTP/3 messages carry no version at all.** Only `HTTP/1.0` and `HTTP/1.1` are ever written as text on the wire.
* **Many clients neither take nor report it.** `fetch` gives no say over the version of a request and does not tell the version of a response, so a program that writes IRs from what such a client reports would have nothing true to put in a required field.
* **It is the same kind of fact as the scheme and the port**, which are provided by the execution environment *(see Section 1.6.1)*. An execution adapter whose client can force a version may offer that as its own option.

**What the parser accepts.** A version is a token of the form `HTTP/<digit>` or `HTTP/<digit>.<digit>`: `HTTP/1.0`, `HTTP/1.1`, `HTTP/2`, `HTTP/3`. The last two never appear on the wire, but tools print them (`HTTP/2 200`), and a pasted message should parse. The form is still checked:

* `GET /path`, `GET /path HTTP/1.1` and `GET /path HTTP/2` produce the same IR.
* `200`, `HTTP/1.1 200` and `HTTP/2 200 OK` produce the same IR.
* A third token on a Request-Line that is not a version, as in `GET /my path` or `GET /path HTTPS/1.1`, is a syntax error. It is not dropped silently, because it is most often a space left in the URI.

An IR written before this rule may still hold a `version`. A reader ignores it, as it ignores any field it does not know *(see Section 1.4.6)*.
