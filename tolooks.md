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

---

## Resolved Architectural Decisions

*(No resolved architectural decisions recorded yet.)*

---

## Related Documentation

- [agents.md](agents.md) — Agent guidelines and ToLooks rules.
- [docs/seeded/tolooks/readme.md](docs/seeded/tolooks/readme.md) — ToLooks concept and lifecycle guide.
