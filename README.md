# Markdown Pad

A first-class WYSIWYG document editor whose native format is **Markdown**, with the
familiar interface of classic Windows WordPad: menu bar, ribbon, ruler, white page,
status bar. One page, no split preview — you type, it renders, and the file on disk
stays clean, portable Markdown.

## Decisions (locked 2026-09-18)

| Decision | Choice |
|---|---|
| Platform | Cross-platform desktop app (Windows / macOS / Linux) |
| Shell | Tauri 2 (Rust core, web frontend, ~10MB binaries) |
| Editor engine | TipTap / ProseMirror with `prosemirror-markdown` serializer |
| Editing modes | WYSIWYG by default + toggleable raw source view (Ctrl+M) |
| Native format | Plain `.md` files (CommonMark + GFM: tables, strikethrough) |
| Images | Referenced files, optionally in an `assets/` folder beside the doc |

## Why this stack

- **ProseMirror** is the only mature editor engine that keeps a rich-text document
  model *and* serializes to clean Markdown (`**bold**`, `#` headings, `-` lists)
  with reliable round-tripping. Lexical's markdown support is younger; CodeMirror
  is a plain-text editor, not a rich-text engine.
- **Tauri** keeps the app small and native-feeling vs Electron's ~150MB.
- Markdown limitations are handled honestly: color is theme-level (markdown can't
  store it), underline serializes as inline `<u>` HTML (CommonMark passthrough) —
  see the mockup's tooltips.

## Layout

```
mockup/            Interactive HTML mockup (open mockup/index.html in a browser)
  screenshot-page-view.png
  screenshot-source-view.png
src/               (future) Tauri app: Rust core + TS/ProseMirror frontend
```

## Mockup features (verified working)

- Ribbon with Clipboard / Font / Paragraph / Insert / Editing groups + View tab
- Working contenteditable page: B/I/U, strike, code, headings, lists, quote,
  code block, HR, links, tables, date insert
- **Source toggle (Ctrl+M)**: serializes the page to Markdown, edits in source
  parse back to the page — round-trip verified for headings, bold, italic
- Ruler, zoom slider, live word/character counts, status bar
