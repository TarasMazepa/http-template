# HTTP Template Specification: The Source Template (.httpt)

Part of the [HTTP Template specification](incubation.md): the template a person writes.

Sections keep the numbers they had when the specification was one document, so a reference such as "Section 1.4.6" still holds. [incubation.md](incubation.md) lists the document each section is in.

### 1.1.1 The Format of .httpt

At its core, the structure of an `.httpt` file is **modeled after** the standard HTTP message format (RFC 9110/9112). While the source template (`.httpt`) may contain placeholders that do not conform to HTTP syntax, the *hydrated result* (`.httpt-r`) must structurally represent a valid HTTP request. The file is always divided into three distinct parts:

1. **The Request Line:** Defines the method and the target URI (which can be templated). An HTTP version may follow, as it does in plain HTTP; it is optional and is not kept *(see Section 1.6.5)*.
2. **The Headers:** A list of key-value pairs.
3. **The Body (Optional):** Separated from the headers by a mandatory blank line.

### 1.1.2 Anatomy of the Template

```http
[METHOD] [PATH_AND_QUERY] [Optional HTTP_VERSION]
[Header-Name]: [Header-Value]
[Header-Name]: [Header-Value]

[Optional Body]
```

## 1.3 The Source Template

### 1.3.1 Templating Syntax

Templates use a linear processing workflow based on data injection and transformations. The basic syntax is:
`{{ parameter | function-name }}`

To apply multiple transformations, chain them using the pipe operator (`|`). Functions are processed from left to right:
`{{ parameter | function-one | function-two(arg-one, arg-two) }}`

* Parameters refer to keys in the data context (e.g., `user-id`).
* Functions are specific transformations applied to the data before injection into the HTTP stream.

### 1.3.2 Built-in Escaping Options

#### 1.3.2.1 Core Functions
These handle basic data injection and URL safety.

* **raw Mechanism** / Injects / the variable exactly as provided in the data map with zero escaping or transformation. Mandatory for all direct injections (`{{ host-url | raw }}`).
* **url Mechanism** / Encodes / the value (e.g., space becomes `%20`, `#` becomes `%23`) for safe use in URL paths or query parameters (`{{ path | url }}`).

#### 1.3.2.2 JSON Functions
Designed to allow precise control over JSON structure without breaking syntax. Similar granular patterns (`xml-*`, `yml-*`) will follow in the future.

* **json-value Mechanism** / Serializes / the parameter into its JSON representation (e.g., boolean `true`, list `[1,2]`, object `{"k":"v"}`). If the variable is a string, it includes the surrounding quotes. If it is a boolean or number, it remains unquoted (`{{ obj | json-value }}`).
* **json-string Mechanism** / Escapes / internal characters only (e.g., newlines, tabs, and internal double quotes `"` becomes `\"`). It does not wrap the output in quotes, allowing it to be concatenated inside a larger string (`{{ bio | json-string }}`).
* **json-key Mechanism** / Escapes / a string specifically for use as a JSON property key (`{{ name | json-key }}`).

#### 1.3.2.3 Streaming Transformations
These functions are 'Streaming Transformations' that operate on the `StreamDefinition` context. They instruct the execution engine how to resolve a stream into a payload.

* **stream-as-base64 Mechanism** / Encodes / the binary content of a stream into a Base64 string, ideal for JSON image uploads (`{{ path | stream-as-base64 }}`).
* **stream-as-utf8 Mechanism** / Reads / a stream and ensures the content is encoded as UTF-8 in the request body. Useful for injecting external text, GraphQL queries, or XML.
* **stream-as-is Mechanism** / Streams / the stream as a raw binary payload, bypassing text encoding. This is used for `multipart/form-data` uploads or binary body transfers.
* **multipart/form-data (Note):** Multipart requests are single HTTP requests. The body is divided into multiple sections, separated by a `boundary` string defined in the `Content-Type` header.

#### 1.3.2.4 Escaping Template Tags

To prevent syntax conflicts within request bodies (e.g., embedding JSON containing `{{`), HTTP Template provides two officially supported methods for escaping the `{{` and `}}` characters so they are treated as raw text:

* **Inline Escaping (String Literals)**
  For localized or single-use escaping, developers can pass a string literal directly into the tag using single or double quotes: `{{ '{{' | raw }}`.
  * *Implementation Note:* To support this, the tag resolution logic must be updated to recognize string literals. If a parameter is wrapped in quotes, it should be treated as raw text rather than a key lookup in the data context.

* **Block Escaping (Raw Blocks)**
  For massive payloads that contain their own templating logic (e.g., embedding a Vue.js template inside a JSON body), developers can suspend the processing workflow entirely using raw blocks: `{{- raw -}}` and `{{- endraw -}}`.
  * *Implementation Note:* When the O(1) state machine encounters `{{- raw -}}`, it enters a bypassed state, outputting all subsequent chunks directly to the output stream without evaluation until it exactly matches the `{{- endraw -}}` boundary.

### 1.3.3 Common Cases & Variations

HTTP Template supports common HTTP request patterns through explicit function-based variable substitution.

#### 1.3.3.1 Case 1: GET/DELETE
Standard requests without a body pass dynamic data via query parameters. Use the `{{ parameter | url }}` function to ensure parameters are correctly percent-encoded.

```http
GET /api/v1/search?q={{ search-term | url }}&limit={{ limit-count | raw }} HTTP/1.1
Host: {{ api-host | raw }}
Authorization: Bearer {{ auth-token | raw }}
Accept: application/json

```
*(Note: The parser is DX-friendly. If a file ends immediately after the last header, EOF is treated as a valid boundary. No trailing blank lines are required).*

#### 1.3.3.2 Case 2: Structured Payloads (JSON/XML)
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

#### 1.3.3.3 Case 3: Form URL-Encoded
For form submissions, set the `Content-Type` to `application/x-www-form-urlencoded` and use `{{ parameter | url }}` for all form field values.

```http
POST /oauth/token HTTP/1.1
Host: auth.example.com
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials&client_id={{ client-id | url }}&client_secret={{ secret-key | url }}
```

#### 1.3.3.4 Case 4: Multipart Form Data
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

### 1.3.4 Dynamic Header Injection

The Hydration Stage supports dynamic header injection without requiring explicit template placeholders. The `data` context object reserves the `"headers"` keyword for this purpose.

* **Dynamic Header Injection Mechanism** / Injects / a dynamic array of headers into the generated `.httpt-r` output without requiring explicit placeholders.

If provided, the `"headers"` property must be an array of objects exactly matching the IR schema: `[{ "name": "Header-Name", "value": "Header-Value" }]`.

**The Insertion Rule:** These headers MUST be appended to the very bottom of the existing headers block, exactly preceding the mandatory blank line (`\n\n` or `\r\n\r\n`) that separates the HTTP Head from the Body.

#### 1.3.4.1 Example Usage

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

### 1.3.5 Dynamic Body Injection

The `"body"` key is a reserved keyword in the `data` context object. It must strictly adhere to the `StreamDefinition` schema *(see Section 1.4.3)*, e.g. `{ "json": { "id": 1 } }` or `{ "provided": 0 }`.

* **Dynamic Body Injection Mechanism** / Injects / the pseudo-header `:httpt-body-type:` with the key that `data.body` has (`text`, `json`, `base64` or `provided`) into the HTTP Head (using the same lookahead buffer mechanism as dynamic headers) if `data.body` is present, and then appends the body content after the double-newline boundary.
* **Strict Conflict Prevention:** If `data.body` is provided, the source `.httpt` template MUST NOT contain its own body, and MUST NOT contain a `:httpt-body-type:` pseudo-header. The body and its kind then come from the data alone. A pseudo-header in the template is refused even when it names the same kind as `data.body`: the kind would have two sources, and the hydrated file would carry the pseudo-header twice.
* **Implementation Note (O(1) Collision Detection):** To maintain the single-pass memory footprint, the state machine should transition to a 'Body' state after the double-newline. If it reads any non-whitespace character from the source template while in this state AND `data.body` is defined, it must immediately throw a `BodyConflictError` (see Appendix A). The pseudo-header is caught the same way, in the Head: when the state machine reads a header line named `:httpt-body-type` (case-insensitively) AND `data.body` is defined, it throws the same error.

## 1.6 Design Decisions & Trade-offs

### 1.6.4 Design Exploration: The Identity Template
A core goal of HTTP Template is the definition of a "Canonical Identity Template." This is a specialized `.httpt` file designed to consume a full `.httpt-ir` object as its data context. The goal is to ensure that for any valid request `r`: `Execute(Parse(r)) == r`.

This problem is now functionally complete and solved. Because `hydrate` natively consumes both `headers` and `body` dynamically from the IR schema, the Canonical Identity Template requires zero complex conditional logic.

The final, exact Canonical Identity Template is as follows:

```http
{{ method | raw }} {{ uri | raw }}
Host: {{ host | raw }}

```

This simple 2-line template, when hydrated with an IR JSON context, will perfectly reconstruct any valid HTTP request ($Execute(Parse(r)) == r$) including dynamic headers, binary streams, and bodyless `GET` requests.
