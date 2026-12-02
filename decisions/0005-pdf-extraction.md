# 0005 — PDF extraction

## Context

`decisions/0001-architecture-and-mvp-slice.md` deliberately deferred PDF
support out of Milestone 0: it needed "a parsing dependency decision (e.g.
`pdf-parse` vs. `pdfjs-dist`) and a sandboxing discussion since PDFs can
contain active content." Phase 4's roadmap item "richer document formats"
is the point this was deferred to. Until now, `.pdf` sources were tracked
with `status: 'unsupported'` and a clear in-app error, per the spec's
"report clearly, not silently skip" requirement — never silently dropped,
just not extracted.

## Decision

Added `pdf-parse@1.1.1` as the extraction dependency, not `pdfjs-dist`
directly:

- **Pure JS, no native addon.** `pdf-parse` 1.1.1 vendors its own copy of
  an old `pdf.js` build (`lib/pdf.js/v1.10.100/build/pdf.js`) rather than
  depending on `pdfjs-dist`. A newer major of `pdf-parse` (2.x) instead
  pulls in `pdfjs-dist` + `@napi-rs/canvas`, which is a prebuilt native
  addon — that would reopen the same per-architecture native-rebuild and
  `asarUnpack` concerns `better-sqlite3` already requires, for a second
  dependency. Verified: `pdf-parse@1.1.1`'s own `package.json` lists only
  `debug` and `node-ensure` as dependencies; confirmed no native binary
  ends up in the packaged `app.asar` (checked with `npx asar list`).
- **No sandboxing concern in practice.** Extraction only calls `pdf.js`'s
  `getDocument` → `getPage` → `getTextContent()` — the text-layout API
  surface. It never touches `pdf.js`'s actions/JavaScript/annotation
  execution APIs, which is where "PDFs can contain active content" risk
  would actually live. No embedded PDF JavaScript is ever executed by this
  code path.
- **Per-page chunking, not a single blob.** `extractPdfParagraphs` in
  `src/main/indexer.ts` passes a custom `pagerender` callback to capture
  each page's text separately, then feeds it through the same
  `groupIntoChunks` logic markdown uses, tagging each paragraph's heading
  as `Page N`. This is what lets a PDF-sourced search result cite "Page 3"
  the same way a markdown result cites a heading — PDFs have no reliable
  structural heading extraction, so page number is the one locator a user
  can always cross-check against the original file.
- Removed the `status: 'unsupported'` special case for `.pdf` in
  `workspace.ts` — `isSupported` now includes `.pdf`, so it goes through
  the normal `extractAndChunk` → `status: 'indexed'` path like any other
  source.

## Verification

- `npm run typecheck` and `npm run build` both clean.
- Manually generated test PDFs (`cupsfilter` from plain text, with a form
  feed to force a page break) and confirmed `extractAndChunk` produces one
  chunk per page with the correct `Page N` location, including against a
  PDF with heavy whitespace padding from the text-to-PDF conversion — the
  paragraph-splitting logic degrades gracefully rather than producing
  garbage chunks.
- Built the real `.dmg` locally and loaded `pdf-parse` directly from
  inside the packaged `app.asar` (via `ELECTRON_RUN_AS_NODE`) to confirm
  its dynamic `require(`./pdf.js/${version}/build/pdf.js`)` resolves
  correctly from inside an asar archive, not just from `node_modules` on
  disk.
- Added `eval/corpus/launch-readiness.pdf` (a 2-page fixture) and two
  queries to `eval/queries.ts` targeting each page by content, so the
  retrieval evaluation harness (`decisions/0004`) now exercises the PDF
  path on every CI run, not just markdown. Full eval set: 17 queries,
  Recall@5 100%, section accuracy 92.9% (13/14) — the one miss is the
  pre-existing, already-documented markdown gap from decisions/0004,
  unaffected by this change.

## Open follow-up

- No OCR: a scanned/image-only PDF with no embedded text layer extracts to
  nothing. Not handled here; would need a separate OCR dependency decision
  if it comes up.
- Page-level citation is coarser than markdown's heading-level citation on
  a long page. Acceptable for now; revisit if real usage shows this is too
  coarse to be useful.
