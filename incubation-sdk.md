# 2. HTTP Template SDK

Part of the [HTTP Template specification](incubation.md): how an SDK behaves, as distinct from the file formats.

Sections keep the numbers they had when the specification was one document, so a reference such as "Section 1.4.6" still holds. [incubation.md](incubation.md) lists the document each section is in.

## 2.1 Environments & Hydration Contexts

Because HTTP Template delegates the actual network request to underlying clients, the data supplied for hydration depends on the execution environment:

* **Command Line (CLI):** Operates primarily on files. You provide a `.httpt` file and a data source (e.g., via `--data payload.json`, env vars, or stdin). The CLI hydrates it into a `.httpt-r` string, parses it into the IR, and passes it directly to a standard client like `curl`.
* **JavaScript / Dart SDK:** Operates entirely in memory. You pass the template as a raw string directly to the execution function, along with a dictionary/map of your data. The library hydrates and parses it in-memory, executing the request using standard APIs like `fetch` or `dart:io HttpClient`.

*Note: When using the SDK, the `streams` array accepts native platform objects (`Uint8Array`, `ReadableStream`, etc.). When using the CLI, the runner handles mapping local file paths to these native streams before passing them to the hydrator.*

## 2.2 Static Analysis & Contract Verification

Because `.httpt` templates are often loaded dynamically at runtime, the ecosystem provides a lightweight verification library to statically analyze templates before they are hydrated or executed. This ensures that templates are syntactically sound and fulfill strict data contracts.

The verification Processing Workflow performs two distinct checks:

### 2.2.1 Structural/Syntax Verification
The verifier parses the raw `.httpt` string to ensure all templating boundaries are properly formed.
  * **Checks:** Ensures there are no unclosed brackets (e.g., `{{ missing-close | raw }}`), unrecognized built-in functions, or illegally nested tags.
  * **Failure State:** Throws a `TemplateSyntaxError` (see Appendix A).

### 2.2.2 Data Contract Verification
Developers can enforce a strict "Data Contract" by providing an array of expected argument keys. The verifier scans the template, extracts every unique parameter name defined inside the `{{ }}` blocks, and performs a strict set-equivalence check against the expected array.

  * **Missing Arguments:** If the template requires a variable (e.g., `{{ user-id | url }}`) that is *not* in the expected contract, it throws a `MissingArgumentError` (see Appendix A).
  * **Extra Arguments:** If the expected contract provides a variable (e.g., `"api-key"`) that the template *never uses*, it throws an `UnexpectedArgumentError` (see Appendix A).

### 2.2.3 Example SDK Usage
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
  // Returns true if the template syntax is perfect AND the arguments match exactly
  verifyContract(template, expectedArguments);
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

## 2.3 The Testing Processing Workflow

Testing for the HTTP Template ecosystem is managed via a unified End-to-End (E2E) testing matrix. Please refer to `test-fixtures/e2e/readme.md` and `test-fixtures/e2e/test-matrix.md` for the comprehensive test runner specification, test vectors, and coverage roadmap.


## 2.4 Developer Experience & The Smart Hydrator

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

## 2.5 SDK API Reference

### 2.5.1 The Core Pipeline (Low-Level)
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

### 2.5.2 Core SDK Methods (The Facade)
* **`build(template: Resolvable, data: Object, streams: NativeStream[] = []) -> { ir: Object, map: Array, bodyStream: NativeStream | null }`**:
  * *Description:* Orchestrates `hydrate` + `parse`. While the Smart Hydrator can extract streams from the `data` object automatically, users can also explicitly provide the `streams` array. Returns the structured Intermediate Representation (IR), the Index Shift Map, and the O(1) body stream. Ideal for developers bringing their own HTTP clients (e.g., Axios).
* **`execute(template: Resolvable, data: Object, streams: NativeStream[] = [], config: Object) -> Promise<Response>`**:
  * *Description:* The ultimate single-entry point. Orchestrates `hydrate` -> `parse` -> one of the `dispatch*` adapters. The `config` object handles out-of-band network requirements (e.g., `{ scheme: 'https' }`). The user provides a template, data, and optional streams, and receives a standard HTTP Response object back with all streaming handled transparently.

# Appendix A: Error Dictionary

* **`BodyConflictError`**: Thrown during the Hydration stage when `data.body` is provided but the source `.httpt` template also describes a body of its own: it contains non-whitespace characters after its double-newline boundary, or a `:httpt-body-type:` pseudo-header.
* **`TemplateSyntaxError`**: Thrown during static analysis when the `.httpt` syntax is malformed (e.g., unclosed brackets, unrecognized functions, illegally nested tags), indicating the exact line and character index of the error.
* **`MissingArgumentError`**: Thrown during static analysis when the template requires a variable that is not provided in the expected contract.
* **`UnexpectedArgumentError`**: Thrown during static analysis when the expected contract provides a variable that the template never uses.
