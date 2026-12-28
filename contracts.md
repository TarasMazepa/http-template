# HTTP Template: Contracts

The strict rules of HTTP Template, for whoever implements it or checks an implementation, human or AI. It says what each stage takes, what it gives back, and when it fails. It does not explain why, teach how to write a template, or describe how to send a request: those are in [incubation.md](incubation.md) until they get documents of their own.

Where this document and [incubation.md](incubation.md) disagree, this document is right. Where this document and a definition file disagree, this document is right and the definition file has a bug.

- [1. The Pipeline](#1-the-pipeline)
- [2. The Template (.httpt)](#2-the-template-httpt)
- [3. The Data](#3-the-data)
- [4. The Functions](#4-the-functions)
- [5. Hydrate](#5-hydrate)
- [6. The Index Shift Map](#6-the-index-shift-map)
- [7. Parse](#7-parse)
- [8. The Intermediate Representation (.httpt-ir)](#8-the-intermediate-representation-httpt-ir)
- [9. Static Analysis](#9-static-analysis)
- [10. Errors](#10-errors)
- [11. Not Yet Settled](#11-not-yet-settled)

**How to read a rule.** Each rule has an ID, such as **HYD-4**, that stays the same when the text around it changes. After a rule, *Fixtures* names the cases in [test-fixtures/e2e/](test-fixtures/e2e/) that test it, by their numbers; *no fixture* says that none does yet. A rule with neither is a definition, or a principle that no single case can test. [test-fixtures/verify.js](test-fixtures/verify.js) checks that every case named here exists and that every case is named by at least one rule.

## 1. The Pipeline

Two things are given by a person, and three are passed between stages.

| | What | Defined by |
| --- | --- | --- |
| Input | The template: text with tags | [httpt.abnf](httpt.abnf), chapter 2 |
| Input | The data: values for the tags, and streams | [httpt-data.schema.json](httpt-data.schema.json), chapter 3 |
| Between `hydrate` and `parse` | The resolved text | [httpt-r.abnf](httpt-r.abnf), chapter 7 |
| Between `hydrate` and `parse` | The Index Shift Map | [httpt-map.schema.json](httpt-map.schema.json), chapter 6 |
| After `parse` | The Intermediate Representation (IR) | [httpt-ir.schema.json](httpt-ir.schema.json), chapter 8 |

- **PIP-1** `hydrate` takes a template, data and streams, and gives a resolved text, a map and at most one body stream. `parse` takes the resolved text and that body stream, and gives an IR and at most one body stream. Signatures here are language-neutral: each implementation names and types them in its own way, and the resolved text and the map may each be a whole value or a stream, of chunks or of entries.

  ```
  hydrate(template, data, streams = []) -> { resolved, map, bodyStream | none }
  parse(resolved, bodyStream | none)    -> { ir, bodyStream | none }
  build(template, data, streams = [])   -> { ir, map, bodyStream | none }     ; hydrate, then parse
  ```

- **PIP-2** A running program holds the resolved text, the map and the IR in memory. Their file forms (`.httpt-r`, `.httpt-map`, `.httpt-ir`) exist so that fixtures can pin each stage down and so that a person can look at what a stage produced. What a stage gives must equal the file form: the same text for `.httpt-r`, and the same JSON value for the map and the IR, where the spacing of a JSON file and the order of an object's keys do not count. Whether a running program may pass a body along as a stream where the file form has it written out is **OPEN-17**.
- **PIP-3** A body stream is passed from stage to stage without being read. Neither `hydrate` nor `parse` buffers it.
- **PIP-4** The IR is also a format in its own right: it may be written and read with no template and no pipeline. Chapter 8 can be read alone for that.

What happens to an IR after `parse` (sending it, or handing it to an HTTP client) is not part of this document.

## 2. The Template (.httpt)

- **TPL-1** A template is well formed when it fits the grammar in [httpt.abnf](httpt.abnf) and the rules below. One that does not is a `TemplateSyntaxError`. *Fixtures: 033, 034.*
- **TPL-2** The grammar covers the tags only. A template need not look like an HTTP message, because any part of it, the whole first line included, may come from a tag. *Fixtures: 011.*
- **TPL-3** `{{` always opens a tag. A `}}` outside a tag, and a single `{`, are ordinary text. Text that needs a literal `{{` writes it as a string literal, `{{ '{{' | raw }}`, so `{{ '{{' | raw }} id | raw }}` hydrates to the text `{{ id | raw }}`. *No fixture.*
- **TPL-4** A tag is `{{ parameter | function }}`: one parameter, then one or more functions, each after a `|`. A tag with no function is not well formed. The spaces and tabs inside a tag are optional. A tag stays on one line. *Fixtures: 001, 033.*
- **TPL-5** A parameter is a path or a string literal.
  - A path is one or more names joined by dots, where a part after the first may be a number: `user-id`, `user.address.city`, `user.tags.0`. A name starts with a letter and continues with letters, digits, `-` and `_`. *Fixtures: 035.*
  - A string literal is text in single or double quotes, on one line, with no escape sequences: the text runs to the next quote of the same kind. *No fixture.*
- **TPL-6** The first name of a path is not `headers` or `body`. A tag that reads either is a `TemplateSyntaxError`. *Fixtures: 036.*
- **TPL-7** A function is one of the eight names in chapter 4, written in lower case. Any other name is a `TemplateSyntaxError`. A function takes no arguments. *Fixtures: 034.*

## 3. The Data

- **DAT-1** The data is an object that fits [httpt-data.schema.json](httpt-data.schema.json). Every key is a parameter, with any JSON value, except the two reserved keys `headers` and `body`. A tag can name a key only when the key has the form of a name (**TPL-5**): one with a dot or a space in it, for example, cannot be reached. *Fixtures: every case.*
- **DAT-2** `headers`, when present, is a list of `{ "name": ..., "value": ... }` objects, the same shape as in the IR (**IR-6**). *Fixtures: 009, 011.*
- **DAT-3** `body`, when present, is a `StreamDefinition` (**IR-8**). *Fixtures: 010, 011.*
- **DAT-4** A value that is handed over separately (a stream, a buffer, a file) is written in the data as `{ "provided": n }`, where `n` is its place in the `streams` list, counted from 0. The index is always written; there is no default. *Fixtures: 010, 011, 038.*
- **DAT-5** No two `provided` references in one data object have the same index. *No fixture.*
- **DAT-6** As a file, the data is `<case>.data.json` and its streams are `<case>.data.json-provided-stream-<n>`. *Fixtures: 010, 011, 038.*

## 4. The Functions

A function takes the value before it and gives text, or bytes in the case of `stream-as-is`. Functions in one tag apply from left to right.

- **FUN-1** `raw` gives the value with nothing escaped. A string is written as it is; a whole number is written in decimal digits. *Fixtures: 001, 019, 021.*
- **FUN-2** `url` percent-encodes the value for use in a path or a query: a space becomes `%20`, `#` becomes `%23`. ASCII letters, digits and `-` are left as they are. A whole number is first written in decimal digits. *Fixtures: 003, 017, 035.*
- **FUN-3** `json-value` gives the value as JSON text: a string with its quotes, a number or boolean without, an object or a list in full. It is written compactly, with no whitespace between tokens, and an object's keys keep the order they have in the data. *Fixtures: 002, 021.*
- **FUN-4** `json-string` escapes a string for the inside of a JSON string and adds no quotes: `"` becomes `\"`, `\` becomes `\\`, a line break becomes `\n` and a tab `\t`. The other control characters are escaped too. *Fixtures: 002, 038.*
- **FUN-5** `json-key` gives exactly what `json-string` gives. It exists to say that the value lands in a key. *Fixtures: 002.*
- **FUN-6** `stream-as-base64` takes a parameter whose value is a stream (**DAT-4**) and gives the stream's bytes as Base64, in the standard alphabet (with `+` and `/`), with padding and no line breaks. *Fixtures: 038.*
- **FUN-7** `stream-as-utf8` takes a stream and gives its bytes as UTF-8 text. *No fixture.*
- **FUN-8** `stream-as-is` takes a stream and gives its bytes unchanged. *No fixture.*

What these functions give for other values, and which characters exactly they escape, is not settled: **OPEN-1** to **OPEN-8**.

## 5. Hydrate

`hydrate` does not know whether a template is a request or a response. Every rule of this chapter holds for both.

- **HYD-1** `hydrate` reads the template once, from start to end, and writes as it reads. It fails at the first fault it meets, with the error for that fault: a `TemplateSyntaxError` for a tag that is not well formed (chapter 2), a `MissingArgumentError` (**HYD-4**) or a `BodyConflictError` (**HYD-10**). It does not look ahead for faults, so output written before the fault may already have been given; a caller discards it. One rule does not fit a single pass as it stands: **HYD-12**, see **OPEN-13**. *Fixtures: 033, 034, 036.*
- **HYD-2** Text outside the tags is copied to the resolved text unchanged, line endings included. A template with no tags and nothing injected gives a resolved text identical to itself and an empty map. *Fixtures: 013, 016.*
- **HYD-3** A tag is replaced by its value after its functions have been applied. *Fixtures: 001, 002.*
- **HYD-4** The value of a path is found by going into the data one part at a time: a name is a key of an object, and a number is a place in a list, counted from 0. There is no value when a name is used on something that is not an object, or the object has no such key; and when a number is used on something that is not a list, or the list is not that long. `hydrate` then throws a `MissingArgumentError`, at any depth. Nothing is ever written as empty text in place of a missing value. A key that is present with the value `null` is not missing. *Fixtures: 035, 037.*
- **HYD-5** The value of a string literal is the text between its quotes. *No fixture.*
- **HYD-6** `hydrate` does not check that the resolved text is an HTTP message. A value may bring in a space, a line break or anything else. When the result is not well formed, `parse` refuses it (**PAR-2**). A value with a line break in it can also give a text that is well formed and says something else; see **OPEN-14**. *Fixtures: 019, 032.*

### 5.1 Injected Headers

- **HYD-7** When the data has `headers`, each is written as a line `Name: Value`, in the order of the list, after the last line of the template's head and before the empty line that ends the head. When the template ends with its head and has no empty line, they are written at its end. *Fixtures: 009, 011 (both templates end with their head).*

### 5.2 An Injected Body

- **HYD-8** When the data has `body`, `hydrate` writes the line `:httpt-body-type: <kind>` at the end of the head, after any injected headers, where `<kind>` is the key that `body` has: `text`, `json`, `base64` or `provided`. *Fixtures: 010, 011.*
- **HYD-9** For `provided` nothing more is written, and the stream that the index names is the body stream that `hydrate` gives back. For `text`, `json` and `base64` the content is written after the empty line that ends the head, which `hydrate` writes when the template has none; what exactly is written is **OPEN-9**. *Fixtures: 010, 011 (both `provided`).*
- **HYD-10** When the data has `body`, the template must not describe a body of its own. `hydrate` throws a `BodyConflictError` when the template has any character that is not whitespace after the empty line that ends its head, or has a header line named `:httpt-body-type` (in any case), even one that names the same kind as `data.body`. *Fixtures: 012, 030, 031.*

### 5.3 Streams

- **HYD-11** A stream read by a tag in the first line or in a header is read whole into memory and written into the resolved text as its function says. *No fixture.*
- **HYD-12** When a tag in the body reads a stream, the body is not written to the resolved text at all. `hydrate` writes the head, then the line `:httpt-body-type: provided`, and nothing after it: no empty line and no body. *Fixtures: 038.*
- **HYD-13** In that case the body stream that `hydrate` gives back is the template's body, from the first character after the empty line that ends the head: its text with its other tags resolved, and each stream's bytes, encoded as its function says, at the place of its tag. The last line ending of the template ends the file and is not part of the body, as in **PAR-6**: when the body ends with a line ending, exactly one is left out. The stream is produced as the template is read; no stream is held in memory whole. *Fixtures: 038.*
- **HYD-14** As a file, that body stream is `<case>.httpt-ir-provided-stream-0`. *Fixtures: 038.*
- **HYD-15** `hydrate` gives back a body stream in those two cases only: **HYD-9** and **HYD-13**. A template that writes `:httpt-body-type: provided` itself, with no `body` in the data, gets none from `hydrate`: the caller hands its body over later. *Fixtures: 006, 025, 026.*

## 6. The Index Shift Map

The map records every place where the resolved text departs from the template, so that a position in the resolved text can be pointed back at the template.

- **MAP-1** The map is a list of entries in the order they occur. An entry has four whole numbers, each 0 or more: `original-start` and `original-length` (a range of the template) and `hydrated-start` and `hydrated-length` (the range of the resolved text that stands in its place). Positions count from 0. As a file it is a JSON array that fits [httpt-map.schema.json](httpt-map.schema.json). *Fixtures: every case with a map.*
- **MAP-2** Outside the entries the two texts are identical, character for character. Entries do not overlap, and each begins at or after the end of the one before it, in both texts. *Fixtures: 001, 002.*
- **MAP-3** A resolved tag makes one entry: `original-length` is the length of the tag, from `{{` to `}}`, and `hydrated-length` is the length of the text written for it. No tag is without an entry, except inside a body of **MAP-6**. *Fixtures: 001, 035.*
- **MAP-4** Injected headers (**HYD-7**) make one entry for all of them together, and the `:httpt-body-type` line of an injected body (**HYD-8**) makes one entry. Each has an `original-length` of 0 and an `original-start` at the place in the template where the text was put in. When both are injected they have the same `original-start`, headers first. *Fixtures: 009, 010, 011.*
- **MAP-5** The line `:httpt-body-type: provided` that **HYD-12** writes makes an entry of the same kind. *Fixtures: 038.*
- **MAP-6** A body moved to a stream (**HYD-12**) makes one entry, the last: `original-start` is the start of the empty line that ends the head, `original-length` reaches the end of the template, and `hydrated-length` is 0. The tags inside that body have no entries of their own. *Fixtures: 038.*
- **MAP-7** To point a position `p` of the resolved text back at the template: when `p` is inside an entry's hydrated range, the answer is that entry's `original-start`. Otherwise, take the last entry that ends at or before `p`; the answer is `p`, less the end of its hydrated range, plus the end of its original range. Before the first entry the answer is `p`. *No fixture.*

## 7. Parse

### 7.1 The Resolved Text (.httpt-r)

- **PAR-1** A resolved text is well formed when it fits the grammar in [httpt-r.abnf](httpt-r.abnf) and the rules of this chapter. *Fixtures: every case with a resolved text.*
- **PAR-2** `parse` throws an `HttpSyntaxError` for a text that is not well formed. The error names the position in the template that the fault points back to (**MAP-7**); how `parse` reaches the map is **OPEN-16**. *Fixtures: 019, 032.*
- **PAR-3** A line ends with `\n` or `\r\n`, each line by itself. *Fixtures: 008 (`\n` only; no case has `\r\n`).*

### 7.2 Head and Body

- **PAR-4** The first empty line ends the head. Everything after it is the body; an empty line inside the body is part of the body. *Fixtures: 008, 014.*
- **PAR-5** A text that ends before any empty line has a head and no body. A final line ending after the last header line changes nothing. *Fixtures: 001, 013.*
- **PAR-6** The last line ending of the text ends the file and is not part of the body: when the body ends with a line ending, `parse` drops exactly one. A body that really ends with a line break is written with an empty line after it. *Fixtures: 002, 003, 014.*

### 7.3 The First Line

- **PAR-7** When the first token of the first line is an HTTP version or is three digits, the line is a Status-Line and the IR is a response. Otherwise it is a Request-Line and the IR is a request. *Fixtures: 021, 028.*
- **PAR-8** A Request-Line is a method, a target and an optional version, with one or more spaces between them and none at the start or the end. The method becomes `method` and the target becomes `uri`, both as written. *Fixtures: 001 (no case has more than one space between tokens; `018-bizarre-spacing` is planned).*
- **PAR-9** The target is a path that starts with `/`, with its query if it has one, or is `*`, as in `OPTIONS *`. Anything else, an absolute URI included, is an `HttpSyntaxError`. *Fixtures: 019.*
- **PAR-10** A version has the form `HTTP/<digit>` or `HTTP/<digit>.<digit>`. It is optional on both lines, and it is dropped: the IR has no field for it. *Fixtures: 017, 027, 029.*
- **PAR-11** A third token on a Request-Line that is not a version is an `HttpSyntaxError`. *Fixtures: 032.*
- **PAR-12** A Status-Line is an optional version, a status of three digits and an optional reason phrase. The status becomes the integer `status`. The reason phrase is dropped. *Fixtures: 021, 022, 028.*

### 7.4 Headers

- **PAR-13** A header line is a name, a colon and a value. It is split at its first colon that is not the leading colon of a pseudo-header. The name is kept as written. The spaces and tabs around the value are not part of it, and the value may be empty. *Fixtures: 001, 016.*
- **PAR-14** Headers go into `headers` in the order they are written. Headers with the same name are all kept. *Fixtures: 015, 023.*
- **PAR-15** In a request, the value of the `Host` header becomes `host`, and the header is left out of `headers`. A request with no `Host` header has a `host` of `""`. A response has no `host`, and a `Host` header in a response stays in `headers`. *Fixtures: 001, 013.*
- **PAR-16** The line named `:httpt-body-type`, in any case, is not a header of the message: it decides the kind of the body (**PAR-17**) and is left out of `headers`. It appears at most once, and its value is `text`, `json`, `base64` or `provided`, in lower case. *Fixtures: 003, 004, 005, 006 (no case writes the name in another case).*

### 7.5 The Body

- **PAR-17** The kind of the body is the value of `:httpt-body-type`, or `text` when there is no such line.

  | Kind | The IR's `body` | Fixtures |
  | --- | --- | --- |
  | `text` | `{ "text": ... }`: the body as it is, after **PAR-6** | 002, 003, 008, 014 |
  | `json` | `{ "json": ... }`: the body parsed as JSON | 004, 021 |
  | `base64` | `{ "base64": ... }`: the body's Base64 text, without the whitespace around it | 005, 024 |
  | `provided` | `{ "provided": 0 }`, whether or not `parse` was given a body stream. Any text after the head is ignored | 006, 007, 025, 026 |

- **PAR-18** A text with no body (**PAR-5**) and no `:httpt-body-type` line gives an IR with no `body`. *Fixtures: 001, 023.*
- **PAR-19** For a `provided` body, the body stream that `parse` was given is the one it gives back, unread; given none, it gives none. As a file the stream is `<case>.httpt-ir-provided-stream-0`. *Fixtures: 006, 010, 025, 026, 038.*
- **PAR-20** `parse` writes `"schema-version": "1.0"`. *Fixtures: every case with an IR.*

## 8. The Intermediate Representation (.httpt-ir)

This chapter stands alone, for a program that writes or reads IR files with no template: a recorder, or a caller with an HTTP client of its own.

- **IR-1** An IR is a JSON object that describes one HTTP message. It fits [httpt-ir.schema.json](httpt-ir.schema.json), a JSON Schema (draft 2020-12) that a validator in any language can check a file against. *Fixtures: every case with an IR.*
- **IR-2** An IR has exactly one of `method` and `status`. With `method` it is a request; with `status` it is a response. Nothing else says which: there is no field naming the kind, and the name of a file does not decide it. `request.httpt-ir` and `response.httpt-ir` are a convenient pair of names for an exchange kept in one folder, but an IR that is piped, renamed or held in memory still says what it is. *Fixtures: 001, 021.*
- **IR-3** `schema-version` is the version of this structure, the string `"1.0"`. It is required. *Fixtures: every case with an IR.*
- **IR-4** A request has `method` (a string that is not empty, such as `GET`), `uri` and `host`, all required, and no `status`. *Fixtures: 001, 013.*
  - `uri` is the path and query, such as `/api/v1/search?q=term`. It starts with `/` or is `*`. It is never an absolute URI.
  - `host` is the host or authority, such as `api.example.com`. It may be `""`.
  - The scheme (`http` or `https`) is not in an IR. Whoever sends the request supplies it.
- **IR-5** A response has `status`, an integer from 100 to 999, required, and no `method`, `uri` or `host`. It has no reason phrase. *Fixtures: 021, 022.*
- **IR-6** `headers` is required: a list of `{ "name": ..., "value": ... }` objects in order, where both are strings and the name is not empty. It is a list so that headers with the same name are all kept. It may be empty. *Fixtures: 015.*
- **IR-7** `body` is optional. A message with no body has no `body`. When present it is a `StreamDefinition`. *Fixtures: 023.*
- **IR-8** A `StreamDefinition` is an object with exactly one of four keys. The key that is present says what the value is.

  | Key | Type | The body's bytes | Fixtures |
  | --- | --- | --- | --- |
  | `text` | string | This text, in UTF-8 | 003 |
  | `json` | any JSON value, `null` included | This value, written as JSON text | 004 |
  | `base64` | string | What this Base64 decodes to. Standard alphabet, no whitespace | 005, 024 |
  | `provided` | integer, 0 or more | Not written here. The number is the index of the stream, buffer or file that holds them | 006, 025, 026 |

- **IR-9** Presence decides, not the value. A reader tests whether a key exists, not whether its value is truthy: `{ "json": null }`, `{ "json": 0 }`, `{ "json": false }` and `{ "text": "" }` are all valid. An object with none of the four keys, or with more than one, is not valid. *No fixture.*
- **IR-10** A `json` body holds the parsed value, not the bytes: whitespace, the precision of large numbers and duplicate keys do not survive. A writer that needs a body byte for byte uses `text`, `base64` or `provided`.
- **IR-11** A reader ignores any field it does not know, at the root, inside `body` and inside a header object, and does not fail because of it. A writer may add fields of its own; there is no dedicated field for them. It should give them names unlikely to collide with a later version of this structure, such as names that begin with its project's name. *No fixture.*
- **IR-12** Where the bytes of a `provided` body are kept is not said by an IR. A program that stores IR files may keep them in a file beside the IR and name it in a field of its own (**IR-11**). To a reader that does not know that field, the body is an ordinary `provided` body.
- **IR-13** An IR is the message as a program holds it, not the bytes on the wire. One written from what an HTTP client reports carries that client's view: header names may be in lower case, repeated headers merged, a compressed body already decompressed. An IR has no HTTP version.
- **IR-14** An IR has no direction. Nothing in it says whether the message was sent, was received or is yet to be sent.

## 9. Static Analysis

Checks made on a template alone, with no data.

```
verifyContract(template, expected) -> warnings
```

`expected` is a list of the parameters the caller means to provide. Each is a path as in **TPL-5**.

- **VER-1** `verifyContract` throws a `TemplateSyntaxError` for a template that is not well formed (chapter 2). *No fixture.*
- **VER-2** The first names of the template's paths and the first names of `expected` must be the same set. A first name the template uses that `expected` lacks is a `MissingArgumentError`. A first name in `expected` that the template never uses is an `UnexpectedArgumentError`. String literals are not parameters and are not counted. *No fixture.*
- **VER-3** Below the first name, a mismatch is a warning, returned and not thrown, and only for a first name that `expected` lists with at least one longer path. For such a name, a path the template uses that `expected` does not list is a warning, and so is a path that `expected` lists and the template never uses. A first name listed alone asks for no check below it. *No fixture.*
- **VER-4** `verifyContract` returns the list of warnings, empty when there are none. *No fixture.*

  Given a template with `{{ user.id | url }}` and `{{ user.tags.0 | url }}`:

  | `expected` | Result |
  | --- | --- |
  | `["user"]` | No error, no warning |
  | `["user.id", "user.tags.0"]` | No error, no warning |
  | `["user.id"]` | A warning: `user.tags.0` is used and not listed |
  | `["user.id", "user.tags.0", "user.name"]` | A warning: `user.name` is listed and never used |
  | `["account"]` | `MissingArgumentError` for `user`; `UnexpectedArgumentError` for `account` |

## 10. Errors

An implementation gives each error the name below, in whatever way its language names errors. A fixture for a case that must fail has a `<case>.error.json` with the `name` of the error and the `stage` that throws it, `hydrate` or `parse`.

| Name | Thrown by | When | Rules |
| --- | --- | --- | --- |
| `TemplateSyntaxError` | `hydrate`, `verifyContract` | A tag in the template is not well formed | TPL-1, TPL-6, TPL-7, HYD-1, VER-1 |
| `MissingArgumentError` | `hydrate` | A path leads to no value in the data | HYD-4 |
| `MissingArgumentError` | `verifyContract` | The template uses a first name that `expected` lacks | VER-2 |
| `UnexpectedArgumentError` | `verifyContract` | `expected` has a first name the template never uses | VER-2 |
| `BodyConflictError` | `hydrate` | The data has `body` and the template describes a body too | HYD-10 |
| `HttpSyntaxError` | `parse` | The resolved text is not well formed | PAR-2, PAR-9, PAR-11 |

- **ERR-1** A `TemplateSyntaxError` names the position of the fault in the template. An `HttpSyntaxError` names the position in the template that the fault in the resolved text points back to (**MAP-7**). *No fixture: an error fixture names the error and its stage, not a position.*
- **ERR-2** When a template has several faults, `hydrate` reports the one that comes first in the template (**HYD-1**). *No fixture.*

## 11. Not Yet Settled

Found while writing this document: places where no rule can be given yet, because the specification is silent or its parts disagree, and a few rules above that still wait for a decision. Unless an item says otherwise, no fixture depends on it and an implementation may do as it sees fit. Each is to be settled and then moved into a rule above.

**Functions**

- **OPEN-1** Which characters `url` leaves as they are, beyond ASCII letters, digits and `-`, and how it writes a character outside ASCII.
- **OPEN-2** What each function gives for a value that is not a string or a whole number: `null`, a boolean, an object or a list for `raw`, `url`, `json-string` and `json-key`.
- **OPEN-3** How any function writes a number that is not whole, or is very large (`1.0`, `1e21`). Languages print these differently.
- **OPEN-4** Which characters `json-value`, `json-string` and `json-key` escape beyond `"`, `\` and the control characters (characters outside ASCII, `/`, `<`), and which form a control character other than a line break and a tab takes (`\b` or `\u0008`). The JSON writers of languages differ here by default, and every implementation must give the same text.
- **OPEN-5** The order of an object's keys in `json-value`. **FUN-3** keeps the order of the data, and fixture `002` depends on it. A language whose JSON reader does not keep that order (a map in Go; in JavaScript, keys that look like whole numbers) then needs a reader of its own. Whether that cost is accepted, or the keys are sorted instead, is to be confirmed.
- **OPEN-6** Whether a stream function may be followed by another function, as in `stream-as-utf8 | json-string`, and stay a stream.
- **OPEN-7** What a stream function does with a value that is a `StreamDefinition` of another kind (`text`, `json`, `base64`) or is no `StreamDefinition` at all. And how a `provided` reference is told from an ordinary object that happens to have a key `provided`: by its shape wherever it stands, or only where a stream function reads it. **DAT-5** depends on that.
- **OPEN-8** What `stream-as-is` gives in the first line or a header, where the result must be text, and what `stream-as-utf8` does with bytes that are not UTF-8.

**Hydrate**

- **OPEN-9** What is written for a `data.body` of the kinds `text`, `json` and `base64`: the form of the JSON text, whether a line ending follows the content, and which map entries it makes when the template has an empty line of its own, so that the pseudo-header and the content are written in two places. No fixture has one.
- **OPEN-10** Which line ending injected lines get when the template uses `\r\n`, and what is written when the template's last line has no line ending. Every fixture uses `\n` and ends its head with one.
- **OPEN-11** The names of four errors: a stream in the head that is too large to hold in memory, two `provided` references with the same index, an index with no stream at that place, and data that does not fit its schema.
- **OPEN-12** Whether a stream may be read by more than one tag.
- **OPEN-13** How **HYD-12** fits a single pass (**HYD-1**). The last line of the head, `:httpt-body-type: provided`, is written only when a tag further on in the body reads a stream, so `hydrate` has to know about that tag before it reaches it. Fixture `038` depends on **HYD-12**; it does not say how. Three ways out:
  - *Hold the body back.* After the head, `hydrate` keeps the body's text unwritten until it meets a stream tag (it then writes the pseudo-header and starts the body stream with what it kept) or the end of the template (it then writes the empty line and the body). Still one pass; it holds template text, never a stream. No fixture changes.
  - *The template says so.* A template whose body reads a stream writes `:httpt-body-type: provided` in its own head, and a stream tag in a body without that line is an error. Nothing is held back. Fixture `038` changes, and so does what a body after such a line means (fixture `007`).
  - *Every body is a stream.* `hydrate` always sends what follows the head to the body stream, as [incubation-js.md](incubation-js.md) draws it, and the kind is decided afterwards. Nothing is held back, and **OPEN-17** is answered with it. The file forms and fixture `038` would be worked over.

  The same decision covers a template that has both a stream in its body and `:httpt-body-type` written in its head.
- **OPEN-14** A line break in a value written into the head. Nothing stops it today (**HYD-6**), so a value written with `raw` can add a header line, or end the head and begin a body, and the result is well formed. Whether `hydrate` refuses a line break in a value that lands in the head, and under which error, is not decided.

**The map**

- **OPEN-15** The unit a position counts in: bytes, Unicode characters or UTF-16 units. No template or resolved text among the fixtures has a character outside ASCII, so all three agree today.

**Parse**

- **OPEN-16** How `parse` reaches the map. Its errors point back at the template (**PAR-2**), but its signature takes only the resolved text and a body stream (**PIP-1**). Either `parse` is given the map, or it reports a position in the resolved text and `build`, which has the map, points it back.
- **OPEN-17** Whether a body with no stream in it also travels as a stream in a running program. This document and the fixtures have it inside the resolved text and inside the IR, and the tests in [js/packages/core/test/pipeline.test.js](js/packages/core/test/pipeline.test.js) expect that of `parse`. [incubation-js.md](incubation-js.md) and section 4.4 of [incubation.md](incubation.md) have every body passed from stage to stage as a stream and read only at the end. The fixtures show the end result either way.
- **OPEN-18** A `json` body that is not valid JSON, and a `base64` body that is not Base64. The grammar file says each must be valid; whether the fault is an `HttpSyntaxError`, another error, or a fall back to `text` is not decided, and neither is whether line breaks inside Base64 are allowed. Planned fixture `020-malformed-json`.
- **OPEN-19** A body that is present and empty (an empty line and nothing after it): no `body`, or `{ "text": "" }`. And a `:httpt-body-type` of `text`, `json` or `base64` on a text with no body.
- **OPEN-20** A request with more than one `Host` header, and whether the name `Host` is matched in any case. The older text says an `:authority` pseudo-header also fills `host`; whether it is then left out of `headers`, and which wins when both are present, is not said.
- **OPEN-21** What happens to a pseudo-header other than `:httpt-body-type`: kept in `headers` or refused.
- **OPEN-22** A status below 100, such as `099`. The grammar takes any three digits (**PAR-12**); the IR's schema begins at 100 (**IR-5**).

**Errors**

- **OPEN-23** The fields an error carries besides its name (a position, the names that are missing or extra) and what they are called.
