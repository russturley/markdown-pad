# Markdown Pad

A first-class WYSIWYG document editor whose native format is **Markdown**, with the
familiar interface of classic Windows WordPad: menu bar, ribbon, ruler, white page,
status bar. One page, no split preview — you type, it renders, and the file on disk
stays clean, portable Markdown.

## Project scope

Build a real cross-platform desktop app (Windows/macOS/Linux) that replaces the
WordPad workflow for plain-text people:

- **Native format is `.md`** — CommonMark + GFM; files open in any other editor
- **True WYSIWYG**: rich-text editing with clean markdown serialization and
  verified round-tripping (headings, bold/italic/underline, lists, quotes,
  code, tables, links, images)
- **WordPad interface**: ribbon toolbar (Clipboard/Font/Paragraph/Insert/File),
  ruler, white page canvas, status bar with live counts, zoom
- **Source toggle** (Ctrl+M) to see/edit the raw markdown, parse back on return
- **Real file handling**: open/save dialogs, dirty tracking, autosave, recent files
- Theme-level fonts (markdown stores content, not styling)

## Status (as of Nov 2026)

- ✅ v0.1 working: Tauri 2 shell + TipTap v3 + `@tiptap/markdown`; native window
  verified headless (Xvfb); markdown round-trip tested; commits `d2d6f18`, `02d4c36`
- ⏸ **Paused until ~Nov 19–25, 2026**: release build needs ~2–3GB disk; this box
  is at 96% full. Waiting on the Qotom SATA storage upgrade (cable delivery
  Nov 19–25 — see `~/qotom-storage-upgrade/`). Resume right after the LVM extend.

## Next steps (on resume)

1. Release build (`cargo build --release`) → installable .deb
2. Recent-files menu, autosave, find & replace
3. Windows/macOS packaging + app icon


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
