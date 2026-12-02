// Headless round-trip test for Markdown Pad's markdown pipeline (jsdom + TipTap).
// Mirrors the app's extension set: StarterKit(link openOnClick:false), TaskList,
// TaskItem(nested), Markdown. Verifies: task lists parse/serialize/toggle,
// H4-H6 round-trip, links round-trip, raw HTML survives.
import { JSDOM } from "jsdom";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import { Markdown } from "@tiptap/markdown";

const dom = new JSDOM(`<!DOCTYPE html><body><div id="page"></div></body>`, {
  url: "https://localhost/",
  pretendToBeVisual: true,
});
for (const key of [
  "window", "document", "HTMLElement", "HTMLInputElement", "Element",
  "Node", "NodeList", "DocumentFragment", "DOMParser", "XMLSerializer", "MutationObserver",
  "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "CustomEvent",
  "MouseEvent", "KeyboardEvent", "InputEvent", "ClipboardEvent", "Event", "Text", "CSS",
]) {
  if (dom.window[key] !== undefined) {
    try { globalThis[key] = dom.window[key]; }
    catch { Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true }); }
  }
}
globalThis.getSelection = () => dom.window.getSelection();

const editor = new Editor({
  element: dom.window.document.getElementById("page"),
  extensions: [
    StarterKit.configure({ link: { openOnClick: false } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Markdown,
  ],
  content: "",
  contentType: "markdown",
});

let pass = 0, fail = 0;
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${extra ? " — " + extra : ""}`); }
}

// 1. task lists: parse -> schema -> serialize -> toggle
editor.commands.setContent("- [x] done task\n- [ ] open task", { contentType: "markdown" });
let json = editor.getJSON();
let tl = json.content?.find((n) => n.type === "taskList");
check("taskList parsed from - [x]/- [ ] markdown", !!tl);
const items = tl?.content ?? [];
check("checked item stored checked", items[0]?.attrs?.checked === true, JSON.stringify(items[0]?.attrs));
check("unchecked item stored unchecked", items[1]?.attrs?.checked === false);
let md = editor.getMarkdown();
check("serialize back to [x]/[ ]", /\[x\] done task/.test(md) && /\[ \] open task/.test(md), JSON.stringify(md));

// toggle: click the checkbox input in the DOM
const box = editor.view.dom.querySelector('input[type="checkbox"]');
let toggled = null;
if (box) {
  box.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  json = editor.getJSON();
  tl = json.content?.find((n) => n.type === "taskList");
  toggled = tl?.content?.[0]?.attrs?.checked;
}
check("clicking checkbox toggles state (x -> unchecked)", toggled === false, `checked=${toggled}`);
md = editor.getMarkdown();
check("serialization follows the toggle ([ ] done task)", /\[ \] done task/.test(md), JSON.stringify(md));

// nested task items
editor.commands.setContent("- [ ] parent\n    - [x] child step", { contentType: "markdown" });
json = editor.getJSON();
tl = json.content?.find((n) => n.type === "taskList");
const parentLi = tl?.content?.[0];
const nestedTl = parentLi?.content?.find((n) => n.type === "taskList");
check("nested task item parses (nested: true)", !!nestedTl && nestedTl.content?.[0]?.attrs?.checked === true);
check("nested task serializes indented", /\[ \] parent\n\s+- \[x\] child step/.test(editor.getMarkdown()), JSON.stringify(editor.getMarkdown()));

// 2. H4-H6 round-trip
editor.commands.setContent("#### Fourth\n\n##### Fifth\n\n###### Sixth", { contentType: "markdown" });
json = editor.getJSON();
const levels = (json.content ?? []).filter((n) => n.type === "heading").map((n) => n.attrs?.level);
check("H4/H5/H6 parse to heading levels 4/5/6", JSON.stringify(levels) === "[4,5,6]", JSON.stringify(levels));
check("H4-H6 serialize back as ####/#####/######", /#### Fourth/.test(editor.getMarkdown()) && /###### Sixth/.test(editor.getMarkdown()));

// 3. links round-trip
editor.commands.setContent('See [the docs](https://example.com/x) here.', { contentType: "markdown" });
check("link markdown round-trips", /\[the docs\]\(https:\/\/example\.com\/x\)/.test(editor.getMarkdown()), JSON.stringify(editor.getMarkdown()));
const anchor = editor.view.dom.querySelector("a[href]");
check("link renders as anchor with href", anchor?.getAttribute("href") === "https://example.com/x");

// 4. raw HTML survives
editor.commands.setContent('Keep <u>underline</u> and <br>breaks.', { contentType: "markdown" });
check("raw HTML nodes survive round-trip", /<u>underline<\/u>/.test(editor.getMarkdown()), JSON.stringify(editor.getMarkdown()));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
