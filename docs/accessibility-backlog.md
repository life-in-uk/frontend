# Accessibility backlog

Known accessibility gaps that are documented but not yet fixed. Each item says
why it is open and what a fix needs.

## A1: language of embedded passages in Guides

**Status:** open. Recorded 2026-12-11 while fixing block direction (PR
"Guide body: block direction and visible list numbers").

Guide pages set `lang` once, on `<html>`, from the page locale. A passage in
another language inside the body inherits the page language. Examples are the
English claim letter and English airport phrases in the QR-009 flight Guide,
and English source titles on Chinese, Urdu and Hindi pages. A screen reader
may then read English with a Chinese, Urdu or Hindi voice.

The direction fix does **not** infer a language. A block's script does not
identify its language: Latin script is English, French or German; Arabic
script is Urdu or Arabic. Assigning `lang="en"` from the script would mislabel
some text.

A reliable fix needs the language to be stated by the author, not guessed. For
example, a reviewed Markdown extension for a language span or block that the
parser, both renderers and the editorial validators understand. That is a
content-format change: it touches the Guide format, the editorial pipeline and
already-reviewed bodies, so it needs its own design and review.

Until then, direction is handled separately: a block whose letters all run
against the page direction gets its own `dir` (`blockDir` in
`src/guides/markdown.ts`).
