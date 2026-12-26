# 1. HTTP Template Core Specification

## 1.1 Introduction & Philosophy

**HTTP Template** is a templating tool for defining HTTP requests using a syntax that resolves into raw HTTP format (RFC 9110/9112).

At its core, it performs string replacement on raw HTTP text. To handle the data formatting required for valid HTTP requests, it provides a set of explicit functions to encode parameters (e.g., JSON escaping, URL encoding, or binary file streaming).

The tool consumes a template, hydrates it using the explicit signature `hydrate(template, data, streams = [])`, and outputs a structured JSON Intermediate Representation (`.httpt-ir`). The `streams` argument is an array of **native I/O objects** (e.g., `ReadableStream`, `Buffer`, `Blob`, or `File` handles, depending on the SDK environment) passed as a third argument, separate from the `data` context. The `data.json` context must now only contain pure configuration variables. This IR can then be used by various execution clients to perform the actual network request.

This document serves as the technical specification for the templating syntax, the parsing workflow, and the IR schema.

## Where Each Section Is

The specification is split into one document per format. Sections keep the numbers they had when it was one document.

| Document | Sections | What it covers |
| --- | --- | --- |
| [incubation.md](incubation.md) (this document) | 1.1, 1.2, 3 | Philosophy, the pipeline, future explorations. |
| [incubation-httpt.md](incubation-httpt.md) | 1.1.1, 1.1.2, 1.3, 1.6.4 | The source template, `.httpt`: its anatomy, tags, escaping, header and body injection, the identity template. |
| [incubation-httpt-r.md](incubation-httpt-r.md) | 1.4.2, 1.6.2, 1.6.3 | The resolved template, `.httpt-r`, and the Index Shift Map, `.httpt-map`: the pseudo-header, line endings, source mapping. |
| [incubation-httpt-ir.md](incubation-httpt-ir.md) | 1.4.1, 1.4.3 to 1.4.7, 1.6.1, 1.6.5 | The Intermediate Representation, `.httpt-ir`: its fields, `StreamDefinition`, requests and responses, the scheme, the HTTP version. |
| [incubation-examples.md](incubation-examples.md) | 1.5 | End-to-end examples across all the formats. |
| [incubation-sdk.md](incubation-sdk.md) | 2, Appendix A | The SDK: environments, static analysis, the API reference, the error dictionary. |

## 1.2 The Parsing & Execution Workflow

The execution of an .httpt file consists of three stages: Hydrate, Parse, and Execute.

* **Hydrate Stage Mechanism (Single-Pass State Machine)** / Implements / hydration as a single-pass streaming state machine rather than relying on heavy regex engines or intermediate ASTs.
  * **Input:** Consumes either a file stream or an in-memory string, reading it character-by-character.
  * **Output:** Writes in-place, outputting either directly to a hydrated `.httpt-r` file ("Resolved") or streaming directly into the downstream parser.
  * **Performance:** Achieves O(1) memory overhead since it does not build intermediate data structures for the template logic.
  * **Source Mapping:** The Index Shift Map is generated effortlessly on the fly during this single pass by tracking the integer differences between a `read-cursor` and a `write-cursor` whenever the output departs from the source. That happens in two cases, and each makes one entry: a `{{ parameter | function-name }}` tag is resolved (`original-length` is the tag's length), or text is injected from `data.headers` or `data.body` *(see Sections 1.3.4 and 1.3.5)* (`original-length` is `0`, at the place of injection; headers and a body make an entry each). Outside the entries, `.httpt` and `.httpt-r` are identical, character for character.
* **Parse Stage Mechanism (Parser)** / Deconstructs / the hydrated `.httpt-r` string or stream using a fast parser designed for a strict subset of HTTP.
  * **Separation of Head and Body:** The parser scans the hydrated string or stream strictly for the first double newline (`\r\n\r\n` or `\n\n`). Everything before is the Head; everything after is the Body. *(See Design Note: Line Endings in Section VII for rationale).* If the parser reaches the End of File (EOF) before encountering a double newline, it must gracefully finalize the Head state and assume the request has no body.
  * **The Final Newline:** A text file ends with a newline, and that last newline ends the file, not the body. If the text after the boundary ends with a line ending, the parser drops exactly one, so a `.httpt-r` whose last line is `hello` has the body `hello`. A body that really ends with a newline is written with an empty line after it. This matters for a `text` body; in a `json` or `base64` body, surrounding whitespace carries no meaning.
  * **Head Parsing:** The Request Line and Headers are parsed using fast, string splitting. The Request Line is split by spaces, and headers are split by the first colon (`:`).
  * **Request or Response:** The first line decides which message the text is. If its first token is an HTTP version or is three digits, it is a Status-Line and the result is a response; otherwise it is a Request-Line and the result is a request. *(See Section 1.4.7).*
  * **The HTTP Version:** A version on either line is optional. The parser checks its form, `HTTP/<digit>` or `HTTP/<digit>.<digit>`, and drops it. A third token on a Request-Line that is not a version is a syntax error. *(See Section 1.6.5).*
  * **O(1) Body Handoff:** The parser stops reading exactly at the double newline boundary. The unread remainder of the stream (the Body) is handed off directly to the downstream execution client without being buffered or mapped into memory.
  * **Error Handling:** Syntax errors (like malformed headers) caught during this string splitting must still query the **Index Shift Map** to point the error back to the exact character index in the user's original `.httpt` file.
* **Execute Stage Mechanism** / Hands off / the fully resolved request to the execution client (e.g., `fetch`, `curl`) if the parsed request is valid.

# 3. Future Explorations


## 3.1 Working with Responses

The response IR and the Status-Line are specified *(see Section 1.4.7)*. Because the Hydrate Stage is agnostic to whether it is processing a request or a response, a response template needs nothing new from it. What is not yet specified is the code around a response IR:

* **Answering:** adapters that answer with a response IR, the counterpart of `dispatch*`. Where a server's handler returns a response object, the adapter converts the IR and its body stream into that object; where a handler writes to a response it was given, the adapter sets the status and headers and pipes the body.
* **Capturing:** the reverse conversions, from an HTTP client's request and response objects to IRs, for preserving the exchanges a program makes.
* **Mocking:** standing up a local server that answers with hydrated response templates or with preserved response IRs.
* **Asserting:** firing a real request and verifying the server's answer against an expected response IR during integration testing.

## 3.2 Roadmap & Contributing

HTTP Template is currently in active incubation. The overarching goal is to build out the parsing and execution Processing Workflow so that `.httpt-ir` files can eventually be executed by any underlying HTTP client (like `fetch`, `curl`, or Dart's `HttpClient`).

If you are interested in building out execution clients, contributing to the parser, or writing static analysis tooling, please refer to the schemas defined in this document.
