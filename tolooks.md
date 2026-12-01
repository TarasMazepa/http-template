# ToLooks

Exploratory scratchpad for backlog ideas, investigative spikes, architectural inquiries, and future refactors.

---

## Active ToLooks

- [ ] **1. Convert Stale PRs (>3 Months) Using `pr-to-tolook` Skill**
  - **Idea**: Review and convert open pull requests older than 3 months into structured ToLooks in `tolooks.md` using the `pr-to-tolook` skill, then cleanly close the stale PRs after confirmation.
  - **Context**: As of 2026-11-14, 2 open PRs in `http-template` have been hanging for more than 3 months (created before 2026-08-14), adding noise to health audits and accumulating merge drift.
  - **Investigation**:
    - [ ] [#81](https://github.com/TarasMazepa/http-template/pull/81) [2026-07-26] *feat(js): add hydrate() — self-contained, matches the SDK contract* — inspect diff/comments, distill into a ToLook entry in `tolooks.md`, and close PR once captured.
    - [ ] [#77](https://github.com/TarasMazepa/http-template/pull/77) [2026-07-06] *hydrate stream shape* — inspect diff/comments, distill into a ToLook entry in `tolooks.md`, and close PR once captured.

- [ ] **2. Synchronous `hydrate()` Triple-Stream Shape**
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

---

## Resolved Architectural Decisions

*(No resolved architectural decisions recorded yet.)*

---

## Related Documentation

- [agents.md](agents.md) — Agent guidelines and ToLooks rules.
- [docs/seeded/tolooks/readme.md](docs/seeded/tolooks/readme.md) — ToLooks concept and lifecycle guide.
