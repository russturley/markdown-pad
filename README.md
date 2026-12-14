# Markdown Pad

A first-class WYSIWYG document editor whose native format is **Markdown**, with the
familiar interface of classic Windows WordPad: menu bar, ribbon, ruler, white page,
status bar. One page, no split preview — you type, it renders, and the file on disk
stays clean, portable Markdown.

![Page view](mockup/screenshot-page-view.png)
![Source view](mockup/screenshot-source-view.png)

## Install

Grab the current installer from [Releases](../../releases):

- **Windows:** the latest `markdown-pad_*_x64_en-US.msi` (WiX) or
  `markdown-pad_*_x64-setup.exe` (NSIS) from Releases — installers register a
  **Markdown Pad document** file association for `.md`/`.markdown`; set it as
  the default app once in Windows Settings and double-clicked files open here
- **Linux:** build from source (`npm ci && npm run tauri build` in `app/`) or
  grab a `.deb`/`.AppImage` from CI artifacts
- **macOS:** not yet packaged — build from source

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

## Status (as of Dec 2026)

- ✅ v0.1 working: Tauri 2 shell + TipTap v3 + `@tiptap/markdown`; native window
  verified headless (Xvfb); markdown round-trip tested; commits `d2d6f18`, `02d4c36`
- ✅ Editor essentials (Nov–Dec 2026): recent files, safe close/dirty tracking,
  table context menus, task lists, external links, image paste, H4–H6, focus fixes
- ✅ **Find & Replace** (Dec 2026): docked WordPad-style panel; Ctrl+F / Ctrl+H /
  F3 / Shift+F3; match-case + whole-word; works in WYSIWYG and source view;
  Replace All is one undo step; matcher unit-tested (`test-findreplace.mjs`)
- ✅ **Print / PDF** (Dec 2026): Ctrl+P or ribbon Print → webview print dialog
  with print stylesheet (chrome hidden, `@page` 1in margins); Save-as-PDF via
  the print destination; source mode prints markdown as plain text
- ✅ **App icon** (Dec 2026): custom Markdown Pad tile (document + M + ↓),
  generated via `tauri icon` (`app/icon-source.png` kept as source)
- ✅ **New-document UX** (Dec 2026): removed the black focus ring that marked
  the editable area on empty documents (UA outline suppressed on
  `.ProseMirror`); the blinking caret is the affordance
- ✅ **OS file-open + single instance** (v0.1.1): double-clicked `.md`/`.markdown`
  files open in the app (launch arguments, forwarded when already running);
  installers register a Markdown Pad document association

## Roadmap

1. Windows/macOS packaging (needs a machine per platform; Linux bundles build here)
2. Image-handling polish (rules beyond `assets/` beside the doc if wanted)
3. Optional: find-in-match highlighting, regex mode, spell check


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
mockup/           Interactive HTML mockup (open mockup/index.html in a browser)
  screenshot-page-view.png
  screenshot-source-view.png
app/              Tauri 2 app: Rust core (app/src-tauri) + TS/TipTap frontend (app/src)
  src/findreplace.ts      find matcher (pure, unit-tested)
  test-roundtrip.mjs      markdown pipeline tests (jsdom headless)
  test-findreplace.mjs    matcher tests (`node --experimental-strip-types`)
```

## Mockup features (verified working)

- Ribbon with Clipboard / Font / Paragraph / Insert / Editing groups + View tab
- Working contenteditable page: B/I/U, strike, code, headings, lists, quote,
  code block, HR, links, tables, date insert
- **Source toggle (Ctrl+M)**: serializes the page to Markdown, edits in source
  parse back to the page — round-trip verified for headings, bold, italic
- Ruler, zoom slider, live word/character counts, status bar

## License

[MIT](LICENSE)
