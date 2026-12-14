// Markdown Pad — editor core
// TipTap + first-party markdown serialization, WordPad chrome wiring,
// file open/save through Tauri commands.

import { Editor, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import TextAlign from "@tiptap/extension-text-align";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Extension } from "@tiptap/core";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import { Markdown } from "@tiptap/markdown";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { open, save, confirm } from "@tauri-apps/plugin-dialog";
import { findMatches, selectionMatchesQuery } from "./findreplace";
import type { FindOptions } from "./findreplace";

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;

let editor: Editor;
let sourceMode = false;
let currentPath: string | null = null;
let savedMarkdown = "";
let dirty = false;

const SIZES = [12, 13, 14, 15, 16, 18, 20];

/* ---------------- image handling ----------------
   Markdown stores a portable src (relative `assets/...` when the doc is saved,
   absolute path otherwise). Display goes through Tauri's asset protocol via a
   hidden `filePath` attr so the webview can render local files. */

const MarkdownImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      filePath: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-file-path"),
        renderHTML: () => ({}),
      },
    };
  },
  renderHTML({ node, HTMLAttributes }) {
    const { filePath, src } = node.attrs as { filePath: string | null; src: string };
    const display = filePath ? convertFileSrc(filePath) : src;
    return ["img", mergeAttributes(HTMLAttributes, { src: display })];
  },
});

function docDir(): string | null {
  if (!currentPath) return null;
  const parts = currentPath.replace(/\\/g, "/").split("/");
  return parts.slice(0, -1).join("/");
}

function resolveImagePaths() {
  const dir = docDir();
  if (!dir || !editor.view) return;
  const tr = editor.state.tr;
  let changed = false;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== "image") return;
    const src = node.attrs.src as string;
    if (
      src &&
      !/^(https?|asset|data):/i.test(src) &&
      !/^[a-zA-Z]:[\\/]/.test(src) &&
      !src.startsWith("/")
    ) {
      const abs = `${dir}/${src.replace(/^\.\//, "")}`;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, filePath: abs });
      changed = true;
    }
  });
  if (changed) editor.view.dispatch(tr);
}

async function insertImage() {
  const picked = await open({
    multiple: false,
    filters: [
      { name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"] },
    ],
  });
  if (!picked) return;
  const src = picked as string;
  const name = src.replace(/\\/g, "/").split("/").pop() as string;
  let mdSrc = src;
  let filePath = src;
  const dir = docDir();
  if (dir) {
    const dest = `${dir}/assets/${name}`;
    try {
      await invoke("copy_file", { src, dest });
      mdSrc = `assets/${name}`;
      filePath = dest;
      toast(`Copied to assets/ — markdown stays portable`);
    } catch (e) {
      toast("Copy failed — linking the original path instead");
    }
  } else {
    toast("Save the document to get a relative assets/ folder — linking full path for now");
  }
  (chain() as any).setImage({ src: mdSrc, alt: name, filePath }).run();
}

/** Saves a pasted clipboard image to the document's assets/ folder and inserts it. */
async function insertImageFile(file: File) {
  const dir = docDir();
  if (!dir) {
    toast("Save the document first — pasted images need an assets/ folder");
    return;
  }
  const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const name = `pasted-${stamp}.${ext}`;
  const dest = `${dir}/assets/${name}`;
  try {
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
    await invoke("write_image_file", { path: dest, contents: bytes });
    (chain() as any).setImage({ src: `assets/${name}`, alt: name, filePath: dest }).run();
    toast(`Pasted image saved to assets/${name}`);
  } catch (e) {
    toast(`Could not save pasted image: ${e}`);
  }
}

/* Clipboard images paste as files into assets/, same portability as the ribbon insert. */
const ImagePaste = Extension.create({
  name: "imagePaste",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handlePaste: (_view, event) => {
            const files = Array.from(event.clipboardData?.files ?? []).filter((f) =>
              f.type.startsWith("image/"),
            );
            if (!files.length) return false;
            event.preventDefault();
            for (const f of files) void insertImageFile(f);
            return true;
          },
        },
      }),
    ];
  },
});

/* ---------------- recent files ---------------- */

const RECENT_KEY = "markdownpad.recent";
const RECENT_MAX = 8;

function loadRecents(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x: unknown) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function rememberRecent(path: string) {
  const norm = path.replace(/\\/g, "/");
  let list = loadRecents().filter((p) => p.replace(/\\/g, "/") !== norm);
  list.unshift(path);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch {
    /* storage full — recents are best-effort */
  }
}

function renderRecentMenu() {
  const menu = $("recent-menu");
  menu.innerHTML = "";
  const browse = document.createElement("div");
  browse.className = "recent-browse";
  browse.textContent = "📂 Browse…";
  browse.addEventListener("click", () => {
    hideRecentMenu();
    openFile();
  });
  menu.appendChild(browse);

  const recents = loadRecents();
  if (recents.length) {
    const sep = document.createElement("div");
    sep.className = "recent-sep";
    menu.appendChild(sep);
    for (const p of recents) {
      const item = document.createElement("div");
      item.className = "recent-item";
      const rname = document.createElement("div");
      rname.className = "rname";
      rname.textContent = p.replace(/\\/g, "/").split("/").pop() as string;
      const rpath = document.createElement("div");
      rpath.className = "rpath";
      rpath.textContent = p;
      item.appendChild(rname);
      item.appendChild(rpath);
      item.addEventListener("click", () => {
        hideRecentMenu();
        openFileByPath(p);
      });
      menu.appendChild(item);
    }
  } else {
    const empty = document.createElement("div");
    empty.className = "recent-empty";
    empty.textContent = "No recent files yet";
    menu.appendChild(empty);
  }
}

function showRecentMenu() {
  renderRecentMenu();
  $("recent-menu").hidden = false;
}

function hideRecentMenu() {
  $("recent-menu").hidden = true;
}

/* ---------------- serialization ---------------- */

function toMarkdown(): string {
  return editor.getMarkdown();
}

function fromMarkdown(md: string) {
  editor.commands.setContent(md, { contentType: "markdown" });
}

/* ---------------- state / status bar ---------------- */

function fileName(): string {
  if (!currentPath) return "Untitled.md";
  const parts = currentPath.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1];
}

function refreshTitle() {
  const star = dirty ? " •" : "";
  const title = `${fileName()}${star} — Markdown Pad`;
  document.title = title;
  // Tauri v2: document.title does not propagate to the native window title
  try {
    getCurrentWindow().setTitle(title);
  } catch {
    /* permission missing — title bar stays static */
  }
  $("status-file").textContent = fileName() + (dirty ? " (unsaved)" : "");
}

function markDirty() {
  const md = toMarkdown();
  dirty = md !== savedMarkdown;
  refreshTitle();
  updateCounts();
}

function updateCounts() {
  const text = editor.getText().trim();
  const words = text ? text.split(/\s+/).length : 0;
  $("status-words").textContent = `${words.toLocaleString()} words`;
  $("status-chars").textContent = `${text.length.toLocaleString()} characters`;
}

/* ---------------- source toggle ---------------- */

function syncSourceFromEditor() {
  if (document.activeElement === $("source")) return;
  $("source").textContent = toMarkdown();
}

function commitSourceMode(): boolean {
  /* Parse the raw-source pane back into the editor and leave source mode.
     Returns false (staying in source mode) if the markdown doesn't parse. */
  try {
    fromMarkdown($("source").textContent || "");
  } catch (e) {
    toast("Could not parse markdown: " + e);
    return false;
  }
  sourceMode = false;
  document.body.classList.remove("source-mode");
  $("src-toggle-label").textContent = "Source";
  $("src-toggle-icon").textContent = "⌨";
  markDirty();
  resolveImagePaths();
  return true;
}

function toggleSource() {
  if (!sourceMode) {
    syncSourceFromEditor();
    sourceMode = true;
    document.body.classList.add("source-mode");
    $("src-toggle-label").textContent = "Page";
    $("src-toggle-icon").textContent = "📄";
    $("source").focus();
  } else {
    if (!commitSourceMode()) return;
    editor.commands.focus("end");
  }
}

/* ---------------- file operations ---------------- */

async function openFile() {
  const picked = await open({
    multiple: false,
    filters: [{ name: "Markdown", extensions: ["md", "markdown", "txt"] }],
  });
  if (!picked) return;
  await openFileByPath(picked as string);
}

async function openFileByPath(path: string) {
  if (dirty && !window.confirm(`Discard unsaved changes to ${fileName()}?`)) return;
  try {
    const contents = await invoke<string>("read_text_file", { path });
    fromMarkdown(contents);
    currentPath = path;
    savedMarkdown = toMarkdown();
    dirty = false;
    refreshTitle();
    updateCounts();
    rememberRecent(path);
    resolveImagePaths();
    editor.commands.focus("start");
    toast(`Opened ${fileName()}`);
  } catch (e) {
    toast(`Could not open: ${e}`);
  }
}

async function saveFileAs() {
  const path = await save({
    defaultPath: currentPath ?? "Untitled.md",
    filters: [{ name: "Markdown", extensions: ["md"] }],
  });
  if (!path) return;
  currentPath = path as string;
  await writeFile();
}

async function writeFile() {
  // Edits made in the raw-source pane only live in the textarea until
  // committed — save must not write stale editor content.
  if (sourceMode && !commitSourceMode()) {
    toast("Fix the markdown error before saving");
    return;
  }
  if (!currentPath) return saveFileAs();
  const md = toMarkdown();
  try {
    await invoke("write_text_file", { path: currentPath, contents: md });
  } catch (e) {
    toast(`Save failed: ${e}`);
    return;
  }
  savedMarkdown = md;
  dirty = false;
  refreshTitle();
  rememberRecent(currentPath);
  renderRecentMenu();
  toast(`Saved ${fileName()} — plain markdown, opens anywhere`);
}

function newDocument() {
  editor.commands.clearContent();
  currentPath = null;
  savedMarkdown = "";
  dirty = false;
  refreshTitle();
  updateCounts();
  editor.commands.focus("start");
  toast("New document");
}

/* ---------------- toast ---------------- */

let toastTimer: number | undefined;
function toast(msg: string) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove("show"), 2200);
}

/* ---------------- toolbar ---------------- */

function chain() {
  return editor.chain().focus();
}

function refreshButtonStates() {
  const active = (id: string, on: boolean) => $(id).classList.toggle("on", on);
  active("btn-bold", editor.isActive("bold"));
  active("btn-italic", editor.isActive("italic"));
  active("btn-underline", editor.isActive("underline"));
  active("btn-strike", editor.isActive("strike"));
  active("btn-code", editor.isActive("code"));
  active("btn-ul", editor.isActive("bulletList"));
  active("btn-ol", editor.isActive("orderedList"));
  active("btn-align-left", editor.isActive({ textAlign: "left" }));
  active("btn-align-center", editor.isActive({ textAlign: "center" }));
  active("btn-align-right", editor.isActive({ textAlign: "right" }));
  const para = $("para-style") as HTMLSelectElement;
  if (editor.isActive("blockquote")) para.value = "blockquote";
  else if (editor.isActive("codeBlock")) para.value = "pre";
  else if (editor.isActive("heading", { level: 1 })) para.value = "h1";
  else if (editor.isActive("heading", { level: 2 })) para.value = "h2";
  else if (editor.isActive("heading", { level: 3 })) para.value = "h3";
  else if (editor.isActive("heading", { level: 4 })) para.value = "h4";
  else if (editor.isActive("heading", { level: 5 })) para.value = "h5";
  else if (editor.isActive("heading", { level: 6 })) para.value = "h6";
  else para.value = "p";
}

function wireToolbar() {
  const on = (id: string, fn: () => void) => {
    const el = $(id);
    if (!el) {
      console.warn("missing toolbar element #" + id);
      return;
    }
    el.addEventListener("click", fn);
  };
  on("btn-bold", () => chain().toggleBold().run());
  on("btn-italic", () => chain().toggleItalic().run());
  on("btn-underline", () => chain().toggleUnderline().run());
  on("btn-strike", () => chain().toggleStrike().run());
  on("btn-code", () => chain().toggleCode().run());
  on("btn-ul", () => chain().toggleBulletList().run());
  on("btn-ol", () => chain().toggleOrderedList().run());
  on("btn-hr", () => chain().setHorizontalRule().run());
  on("btn-align-left", () => chain().setTextAlign("left").run());
  on("btn-align-center", () => chain().setTextAlign("center").run());
  on("btn-align-right", () => chain().setTextAlign("right").run());
  on("qat-undo", () => chain().undo().run());
  on("btn-undo2", () => chain().undo().run());
  on("qat-redo", () => chain().redo().run());
  on("btn-redo2", () => chain().redo().run());
  on("btn-table", () =>
    chain().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run()
  );
  on("btn-date", () => {
    const d = new Date().toLocaleDateString("en-US", {
      year: "numeric", month: "long", day: "numeric",
    });
    chain().insertContent(d).run();
  });
  on("btn-clear", () => chain().unsetAllMarks().clearNodes().run());
  on("btn-selectall", () => chain().selectAll().run());
  on("btn-source", toggleSource);
  on("qat-source", toggleSource);
  on("btn-save", writeFile);
  on("qat-save", writeFile);
  on("btn-saveas", saveFileAs);
  $("qat-open").addEventListener("click", (e) => {
    e.stopPropagation();
    const menu = $("recent-menu");
    if (menu.hidden) showRecentMenu();
    else hideRecentMenu();
  });
  document.addEventListener("click", (e) => {
    if (!($("recent-menu") as HTMLElement).hidden && !(e.target as HTMLElement).closest("#open-wrap")) {
      hideRecentMenu();
    }
  });
  on("qat-new", newDocument);
  on("btn-about", () =>
    toast("Markdown Pad v0.1 — WYSIWYG editing, markdown files on disk")
  );
  on("btn-ruler", () => document.body.classList.toggle("hide-ruler"));
  on("btn-statusbar", () => document.body.classList.toggle("hide-status"));
  on("btn-paste", async () => {
    try {
      const text = await navigator.clipboard.readText();
      chain().insertContent(text).run();
    } catch {
      toast("Use Ctrl+V to paste");
    }
  });
  on("btn-cut", () => document.execCommand("cut"));
  on("btn-copy", () => document.execCommand("copy"));

  $("btn-link").addEventListener("click", () => {
    const url = window.prompt("Link URL:", "https://");
    if (!url) return;
    chain().extendMarkRange("link").setLink({ href: url }).run();
  });

  $("btn-image").addEventListener("click", () => {
    insertImage();
  });

  $("para-style").addEventListener("change", (e) => {
    const v = (e.target as HTMLSelectElement).value;
    if (v === "p") chain().setParagraph().run();
    else if (v === "pre") chain().setCodeBlock().run();
    else if (v === "blockquote") chain().setBlockquote().run();
    else chain().toggleHeading({ level: Number(v[1]) as 1 | 2 | 3 | 4 | 5 | 6 }).run();
    editor.commands.focus();
  });

  const fontSelect = $("font-family") as HTMLSelectElement;
  const sizeSelect = $("font-size") as HTMLSelectElement;
  const applyTheme = () => {
    const page = $("page");
    page.style.fontFamily = fontSelect.value;
    page.style.fontSize = sizeSelect.value + "px";
  };
  fontSelect.addEventListener("change", () => {
    applyTheme();
    toast("Font is theme-level — markdown stores content, not styling");
  });
  $("btn-grow").addEventListener("click", () => stepSize(1));
  $("btn-shrink").addEventListener("click", () => stepSize(-1));
  sizeSelect.addEventListener("change", applyTheme);

  function stepSize(dir: number) {
    const cur = Number(sizeSelect.value);
    let i = SIZES.indexOf(cur);
    if (i < 0) i = SIZES.indexOf(15);
    i = Math.min(Math.max(i + dir, 0), SIZES.length - 1);
    sizeSelect.value = String(SIZES[i]);
    applyTheme();
  }

  /* ribbon tabs */
  const switchTab = (t: "home" | "view") => {
    document.body.classList.toggle("view-tab", t === "view");
    $("tab-home").classList.toggle("active", t === "home");
    $("tab-view").classList.toggle("active", t === "view");
  };
  $("tab-home").addEventListener("click", () => switchTab("home"));
  $("tab-view").addEventListener("click", () => switchTab("view"));

  /* zoom */
  const zoomInput = $("zoom") as HTMLInputElement;
  const applyZoom = () => {
    const v = Number(zoomInput.value);
    $("page").style.zoom = String(v / 100);
    $("source").style.zoom = String(v / 100);
    $("ruler").style.width = `${816 * (v / 100)}px`;
    $("status-zoom").textContent = `${v}%`;
  };
  zoomInput.addEventListener("input", applyZoom);
  $("zoom-in").addEventListener("click", () => {
    zoomInput.value = String(Math.min(Number(zoomInput.value) + 10, 200));
    applyZoom();
  });
  $("zoom-out").addEventListener("click", () => {
    zoomInput.value = String(Math.max(Number(zoomInput.value) - 10, 50));
    applyZoom();
  });

  /* source view edits parse back on toggle — handled in toggleSource */
  $("source").addEventListener("blur", () => {
    if (sourceMode) {
      try {
        fromMarkdown($("source").textContent || "");
        markDirty();
      } catch {
        /* keep page as-is; parse errors surface on toggle */
      }
    }
  });
}

/* ---------------- find & replace ---------------- */

function findOptions(): FindOptions {
  return {
    caseSensitive: ($("find-case") as HTMLInputElement).checked,
    wholeWord: ($("find-word") as HTMLInputElement).checked,
  };
}

interface FindHit { from: number; to: number }

/** All hits, in document order. WYSIWYG: per-text-node ProseMirror positions
    (matches never span formatting boundaries — same one-node rule WordPad uses
    for formatted runs). Source mode: offsets into the pane's textContent. */
function collectHits(): FindHit[] {
  const q = ($("find-input") as HTMLInputElement).value;
  const hits: FindHit[] = [];
  if (!q) return hits;
  const opts = findOptions();
  if (sourceMode) {
    const text = ($("source") as HTMLElement).textContent ?? "";
    for (const [s, e] of findMatches(text, q, opts)) hits.push({ from: s, to: e });
  } else {
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text) {
        for (const [s, e] of findMatches(node.text, q, opts)) {
          hits.push({ from: pos + s, to: pos + e });
        }
      }
      return true;
    });
  }
  return hits;
}

function showStatus(msg: string): void {
  $("find-status").textContent = msg;
}

/* Map character offsets inside el's textContent to a DOM Range (source pane). */
function selectOffsets(el: HTMLElement, start: number, end: number): void {
  const sel = window.getSelection();
  if (!sel) return;
  let walked = 0;
  let startNode: Text | null = null, startOff = 0;
  let endNode: Text | null = null, endOff = 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    const len = t.data.length;
    if (!startNode && walked + len >= start) { startNode = t; startOff = start - walked; }
    if (!endNode && walked + len >= end) { endNode = t; endOff = end - walked; break; }
    walked += len;
  }
  if (!startNode || !endNode) return;
  const range = document.createRange();
  range.setStart(startNode, Math.min(startOff, startNode.data.length));
  range.setEnd(endNode, Math.min(endOff, endNode.data.length));
  sel.removeAllRanges();
  sel.addRange(range);
  (startNode.parentElement ?? el).scrollIntoView({ block: "center" });
}

/* Offsets of an existing Range within el's textContent (inverse of the above). */
function selectionOffsets(el: HTMLElement, range: Range): [number, number] {
  let walked = 0, start = -1, end = -1;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    const len = t.data.length;
    if (start === -1 && n === range.startContainer) start = walked + range.startOffset;
    if (end === -1 && n === range.endContainer) end = walked + range.endOffset;
    walked += len;
  }
  return [Math.max(start, 0), Math.max(end, 0)];
}

function currentSourceSelection(): [number, number] {
  const sel = window.getSelection();
  const el = $("source") as HTMLElement;
  if (sel && sel.rangeCount) return selectionOffsets(el, sel.getRangeAt(0));
  return [0, 0];
}

function findNext(backwards = false): void {
  const q = ($("find-input") as HTMLInputElement).value;
  if (!q) { showStatus(""); return; }
  const hits = collectHits();
  if (!hits.length) { showStatus("No matches"); return; }
  let target: FindHit;
  if (sourceMode) {
    const [selStart, selEnd] = currentSourceSelection();
    target = backwards
      ? [...hits].reverse().find(h => h.to < selStart) ?? hits[hits.length - 1]
      : hits.find(h => h.from > selEnd) ?? hits[0];
  } else {
    const { from, to } = editor.state.selection;
    target = backwards
      ? [...hits].reverse().find(h => h.to < from) ?? hits[hits.length - 1]
      : hits.find(h => h.from > to) ?? hits[0];
  }
  selectHit(target);
  showStatus(`${hits.length} match${hits.length === 1 ? "" : "es"}`);
}

function selectHit(hit: FindHit): void {
  if (sourceMode) {
    selectOffsets($("source") as HTMLElement, hit.from, hit.to);
  } else {
    const { doc, tr } = editor.state;
    editor.view.dispatch(
      tr.setSelection(TextSelection.create(doc, hit.from, hit.to)).scrollIntoView(),
    );
  }
}

function replaceOne(): void {
  const q = ($("find-input") as HTMLInputElement).value;
  if (!q) return;
  const replacement = ($("replace-input") as HTMLInputElement).value;
  const opts = findOptions();
  if (sourceMode) {
    const el = $("source") as HTMLElement;
    const text = el.textContent ?? "";
    const [s, e] = currentSourceSelection();
    const current = text.slice(s, e);
    if (selectionMatchesQuery(current, q, opts) && s !== e) {
      el.textContent = text.slice(0, s) + replacement + text.slice(e);
      selectOffsets(el, s, s + replacement.length);
      findNext(false);
    } else {
      findNext(false);
      showStatus("No selection match — found next");
    }
  } else {
    const { state, view } = editor;
    const sel = state.selection;
    const current = sel.empty
      ? ""
      : state.doc.textBetween(sel.from, sel.to, "\n", "\n");
    if (selectionMatchesQuery(current, q, opts)) {
      view.dispatch(state.tr.insertText(replacement, sel.from, sel.to).scrollIntoView());
    }
    findNext(false);
  }
}

function replaceAllHits(): void {
  const q = ($("find-input") as HTMLInputElement).value;
  if (!q) return;
  const replacement = ($("replace-input") as HTMLInputElement).value;
  const opts = findOptions();
  if (sourceMode) {
    const text = ($("source") as HTMLElement).textContent ?? "";
    const hits = findMatches(text, q, opts);
    if (!hits.length) { showStatus("No matches"); return; }
    let out = "", last = 0;
    for (const [s, e] of hits) { out += text.slice(last, s) + replacement; last = e; }
    out += text.slice(last);
    ($("source") as HTMLElement).textContent = out;
    showStatus(`Replaced ${hits.length}`);
  } else {
    const hits = collectHits();
    if (!hits.length) { showStatus("No matches"); return; }
    // Replace back-to-front inside one transaction: later edits sit to the
    // right of every remaining hit, so raw positions stay valid — and the
    // whole batch is a single undo step.
    const { state, view } = editor;
    let tr = state.tr;
    for (let i = hits.length - 1; i >= 0; i--) {
      tr.insertText(replacement, hits[i].from, hits[i].to);
    }
    view.dispatch(tr);
    showStatus(`Replaced ${hits.length}`);
  }
}

function openFind(): void {
  const dlg = $("find-dialog");
  dlg.hidden = false;
  dlg.classList.add("open");
  let selText = "";
  if (sourceMode) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && !sel.isCollapsed) selText = sel.toString();
  } else if (!editor.state.selection.empty) {
    selText = editor.state.doc.textBetween(
      editor.state.selection.from, editor.state.selection.to, " ", " ",
    );
  }
  const inp = $("find-input") as HTMLInputElement;
  if (selText && !selText.includes("\n")) inp.value = selText;
  inp.focus();
  inp.select();
  findNext(false);
}

function closeFind(): void {
  const dlg = $("find-dialog");
  dlg.hidden = true;
  dlg.classList.remove("open");
  showStatus("");
  if (sourceMode) ($("source") as HTMLElement).focus();
  else editor.commands.focus();
}

function wireFindReplace(): void {
  const on = (id: string, fn: () => void) => {
    $(id).addEventListener("click", fn);
  };
  on("btn-find", openFind);
  on("btn-replace", openFind);
  on("find-close", closeFind);
  on("find-next", () => findNext(false));
  on("find-prev", () => findNext(true));
  on("replace-one", replaceOne);
  on("replace-all", replaceAllHits);
  $("find-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); findNext(e.shiftKey); }
  });
  $("replace-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); replaceOne(); }
  });
  for (const id of ["find-case", "find-word"]) {
    $(id).addEventListener("change", () => { if (!($("find-input") as HTMLInputElement).value) showStatus(""); else findNext(false); });
  }
  $("find-input").addEventListener("input", () => showStatus(""));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("find-dialog").hidden) {
      e.preventDefault();
      closeFind();
    } else if (e.key === "F3") {
      e.preventDefault();
      findNext(e.shiftKey);
    }
  });
}

/* ---------------- keyboard ---------------- */

function wireKeyboard() {
  document.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || e.shiftKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "m") {
      e.preventDefault();
      toggleSource();
    } else if (k === "s") {
      e.preventDefault();
      void writeFile();
    } else if (k === "o") {
      e.preventDefault();
      void openFile();
    } else if (k === "f") {
      e.preventDefault();
      openFind();
    } else if (k === "h") {
      e.preventDefault();
      openFind();
    } else if (k === "p") {
      e.preventDefault();
      window.print();
    }
  });
}

function inTable(): boolean {
  try {
    const { $from } = editor.state.selection;
    for (let d = $from.depth; d > 0; d--) {
      if ($from.node(d).type.name === "table") return true;
    }
  } catch {
    /* editor not ready */
  }
  return false;
}

function hideTableMenu() {
  $("table-menu").hidden = true;
}

// Right-click menu for tables in page view: column/row structure commands.
// Only intercepts the context menu while the cursor is inside a table;
// outside tables the default webview menu (cut/copy/paste) still appears.
function wireTableMenu() {
  const menu = $("table-menu");
  const actions: Array<[string, () => void]> = [
    ["ctx-col-left", () => chain().addColumnBefore().run()],
    ["ctx-col-right", () => chain().addColumnAfter().run()],
    ["ctx-row-above", () => chain().addRowBefore().run()],
    ["ctx-row-below", () => chain().addRowAfter().run()],
    ["ctx-col-del", () => chain().deleteColumn().run()],
    ["ctx-row-del", () => chain().deleteRow().run()],
    ["ctx-table-del", () => chain().deleteTable().run()],
  ];
  for (const [id, run] of actions) {
    $(id).addEventListener("click", () => {
      run();
      hideTableMenu();
    });
  }
  editor.view.dom.addEventListener("contextmenu", (e) => {
    if (!inTable()) return;
    e.preventDefault();
    menu.hidden = false;
    menu.style.left =
      Math.min(e.clientX, window.innerWidth - menu.offsetWidth - 8) + "px";
    menu.style.top =
      Math.min(e.clientY, window.innerHeight - menu.offsetHeight - 8) + "px";
  });
  document.addEventListener("mousedown", (e) => {
    if (!menu.hidden && e.target instanceof Node && !menu.contains(e.target)) {
      hideTableMenu();
    }
  });
  window.addEventListener("blur", hideTableMenu);
  window.addEventListener("scroll", hideTableMenu, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideTableMenu();
  });
}

/* ---------------- boot ---------------- */

const WELCOME_MD = `# Welcome to Markdown Pad

This document is a **real Markdown file**. What you see is the formatted page — but the file on disk is plain, portable Markdown that opens in *any* editor.

## Try it

1. Select some text and click **B**, *I*, or U in the ribbon
2. Change the paragraph dropdown to make this line a Heading 2
3. Press **Ctrl+M** to see the actual file contents
4. Press **Ctrl+S** to save it as a real .md file on disk

- Bold is stored as \`**double asterisks**\`
- Headings are stored as \`##\` hashes
- Links are stored as \`[text](url)\`

> Every word processor should have saved as plain text all along.

| Feature | WordPad | Markdown Pad |
| --- | --- | --- |
| Native file format | .doc / .rtf | **.md** |
| Opens anywhere | No | Yes |
`;

window.addEventListener("DOMContentLoaded", () => {
  editor = new Editor({
    element: $("page"),
    extensions: [
      // openOnClick would navigate the app webview to the link target —
      // links must open in the real browser via the click handler below.
      StarterKit.configure({ link: { openOnClick: false } }),
      MarkdownImage,
      TextAlign,
      TaskList,
      TaskItem.configure({ nested: true }),
      ImagePaste,
      Table.configure({ resizable: true }),
      TableRow,
      TableCell,
      TableHeader,
      Markdown,
    ],
    content: WELCOME_MD,
    contentType: "markdown",
    onUpdate: () => markDirty(),
    onSelectionUpdate: refreshButtonStates,
    onTransaction: refreshButtonStates,
  });

  // theme-level font controls
  const sizeSelect = $("font-size") as HTMLSelectElement;
  const page = $("page");
  page.style.fontFamily = "Calibri, Carlito, 'Segoe UI', sans-serif";
  page.style.fontSize = sizeSelect.value + "px";

  savedMarkdown = toMarkdown();
  (window as any).__editor = editor;

  // External links open in the real browser (plugin-opener), never in the webview.
  editor.view.dom.addEventListener("click", (e) => {
    const anchor = (e.target as HTMLElement).closest?.("a[href]");
    if (!anchor) return;
    const href = anchor.getAttribute("href") || "";
    if (!/^https?:\/\//i.test(href)) return;
    e.preventDefault();
    e.stopPropagation();
    void openUrl(href).catch((err) => toast(`Could not open link: ${err}`));
  });

  // Warn instead of discarding unsaved changes when the window closes.
  // IMPORTANT: window.confirm() here is a blocking native webview dialog and
  // deadlocks Tauri v2's close-requested flow — the X button hangs after
  // answering. Use the async plugin dialog, and destroy() (which bypasses
  // this handler entirely) once the user confirms.
  getCurrentWindow().onCloseRequested(async (event) => {
    if (!dirty) return;
    event.preventDefault();
    const ok = await confirm(`${fileName()} has unsaved changes. Close anyway?`, {
      title: "Markdown Pad",
      kind: "warning",
      okLabel: "Close without saving",
      cancelLabel: "Keep editing",
    });
    if (ok) {
      await getCurrentWindow().destroy();
    }
  });

  try {
    wireToolbar();
    wireTableMenu();
    wireKeyboard();
    wireFindReplace();
    $("btn-print").addEventListener("click", () => window.print());
    /* OS file-open: a double-clicked .md arrives as a launch argument on first
       start, or via the open-file event when already running (single-instance). */
    void invoke<string | null>("take_pending_open")
      .then((pending) => {
        if (pending) void openFileByPath(pending);
      })
      .catch(() => {
        /* backend without the command — ignore */
      });
    void listen<string>("open-file", (e) => {
      void openFileByPath(e.payload);
    }).catch(() => {
      /* event wiring is best-effort */
    });
    refreshTitle();
    updateCounts();
    refreshButtonStates();
    editor.commands.focus("end");
  } catch (e) {
    (window as any).__bootErr = String((e as Error)?.stack || e);
    console.error("boot error", e);
  }
});
