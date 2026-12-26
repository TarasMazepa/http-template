# HTTP Template Specification: The Resolved Template (.httpt-r) and the Index Shift Map (.httpt-map)

Part of the [HTTP Template specification](incubation.md): the text that hydration produces and the parser reads. The parser's rules for that text (the boundary, the final newline, the Request-Line and the Status-Line) are in Sections 1.2 and 1.4.7.

Sections keep the numbers they had when the specification was one document, so a reference such as "Section 1.4.6" still holds. [incubation.md](incubation.md) lists the document each section is in.

### 1.4.2 Bridging the Representation Gap

Because a hydrated `.httpt-r` file is a flat text stream, the parser needs a mechanism to determine the body type without content-sniffing. This is handled via the `:httpt-body-type` pseudo-header:

* `:httpt-body-type: provided`: Signals that the body content is handled as an in-memory reference (e.g., stream, Blob, or Buffer). This avoids serialization and disk I/O for large payloads or live streams. The body is omitted from the intermediate file contents.
* `:httpt-body-type: base64`: Signals that the binary data is embedded directly in the intermediate text files as a Base64-encoded string. This ensures the data persists in a text-based format where streaming is not feasible.
* `:httpt-body-type: text` (Default): Signals that the body is a standard UTF-8 string. This is the default if no pseudo-header is present.
- `:httpt-body-type: json`: Signals that the body is a JSON string. The Parse Stage **must** buffer this content and parse it into a native JSON value for the IR `body.json` field. (Note: This is an exception to the O(1) body handoff rule, as the parser must read the full body to perform validation and conversion).

**Implementation Note:** The parser consumes this pseudo-header to decide which key the IR `body` has and **MUST strictly remove it** from the final header set. It is an internal artifact and is never part of the executed HTTP message. It is recognized case-insensitively.

## 1.6 Design Decisions & Trade-offs

### 1.6.2 Design Note: Line Endings (\n vs \r\n)

While the official HTTP specification (RFC 9110/9112) strictly requires `CRLF` (`\r\n`) for line terminators, HTTP Template relaxes this requirement for templates.

Because the hydrated `.httpt-r` output is consumed by execution clients (e.g., `curl`, `fetch`) rather than being streamed directly to a raw TCP socket, the parser fully supports standard Unix `LF` (`\n`) line endings. This allows developers to write and format `.httpt` files naturally in any modern text editor, relying on the underlying HTTP client to enforce standard wire-level formatting during execution. If direct socket execution is supported in the future, the **output generation** can be updated to normalize line endings automatically.

### 1.6.3 Design Note: Source Mapping Trade-off

See the 'Source Mapping' subsection in the Processing Workflow (Section II) for the Index Shift Map implementation and rationale.
