import { marked } from "marked";
import DOMPurify from "dompurify";
import YAML from "yaml";

const $ = (id) => document.getElementById(id);
const state = {
  notes: new Map(),
  selected: "",
  search: "",
  mermaidPromise: null,
};

marked.use({
  gfm: true,
  breaks: false,
  extensions: [{
    name: "wikilink",
    level: "inline",
    start(src) { return src.indexOf("[["); },
    tokenizer(src) {
      const match = /^\[\[([^\]\n]+)\]\]/.exec(src);
      if (match) return { type: "wikilink", raw: match[0], text: match[1].trim() };
      return undefined;
    },
    renderer(token) {
      const [target, alias] = token.text.split("|").map((part) => part.trim());
      const name = target.replace(/\.md$/i, "").split("/").pop().split("#")[0];
      const found = findByName(name);
      const href = found ? `#${encodeURIComponent(found.path)}` : "#";
      const classes = `wikilink${found ? "" : " missing"}`;
      const label = alias || target;
      const title = found ? `打开 ${found.path}` : `未找到笔记：${name}`;
      return `<a class="${classes}" href="${href}" data-note="${escapeAttr(found?.path || "")}" title="${escapeAttr(title)}">${escapeHtml(label)}</a>`;
    },
  }],
});

const escapeHtml = (value = "") => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const escapeAttr = escapeHtml;

function splitFrontmatter(text) {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) return { meta: {}, body: normalized };
  const end = normalized.indexOf("\n---", 4);
  if (end === -1) return { meta: {}, body: normalized };
  try { return { meta: YAML.parse(normalized.slice(4, end)) || {}, body: normalized.slice(end + 4).replace(/^\n/, "") }; }
  catch { return { meta: {}, body: normalized }; }
}

function noteFromText(path, text) {
  const { meta, body } = splitFrontmatter(text);
  return { path, name: path.split("/").pop().replace(/\.md$/i, ""), text, body, meta };
}

function findByName(name) {
  const lower = name.toLowerCase();
  return [...state.notes.values()].find((note) => note.name.toLowerCase() === lower);
}

function filteredNotes() {
  const query = state.search.trim().toLowerCase();
  return [...state.notes.values()]
    .filter((note) => !query || `${note.name}\n${note.text}`.toLowerCase().includes(query))
    .sort((a, b) => a.path.localeCompare(b.path, "zh-CN"));
}

function renderTree() {
  const tree = $("noteTree");
  tree.replaceChildren();
  const notes = filteredNotes();
  $("noteCount").textContent = state.search ? `${notes.length}/${state.notes.size}` : state.notes.size;
  if (!notes.length) {
    const empty = document.createElement("p");
    empty.className = "no-results";
    empty.textContent = state.notes.size ? "没有匹配的笔记" : "云端暂无笔记";
    tree.append(empty);
    return;
  }

  const visibleFolders = new Set();
  for (const note of notes) {
    const parts = note.path.split("/");
    parts.pop();
    let prefix = "";
    for (const part of parts) { prefix = prefix ? `${prefix}/${part}` : part; visibleFolders.add(prefix); }
  }
  const folders = [...visibleFolders].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const collapsed = new Set([...tree.querySelectorAll(".tree-folder.collapsed")].map((el) => el.dataset.folder));

  const buildFolder = (path) => {
    const wrapper = document.createElement("div");
    wrapper.className = `tree-folder${collapsed.has(path) ? " collapsed" : ""}`;
    wrapper.dataset.folder = path;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "tree-folder-toggle";
    toggle.textContent = path.split("/").pop();
    toggle.addEventListener("click", () => wrapper.classList.toggle("collapsed"));
    const children = document.createElement("div");
    children.className = "tree-children";
    for (const child of folders.filter((folder) => folder.includes("/") && folder.slice(0, folder.lastIndexOf("/")) === path)) children.append(buildFolder(child));
    for (const note of notes.filter((item) => item.path.slice(0, item.path.lastIndexOf("/")) === path)) children.append(noteButton(note));
    wrapper.append(toggle, children);
    return wrapper;
  };

  for (const note of notes.filter((item) => !item.path.includes("/"))) tree.append(noteButton(note));
  for (const folder of folders.filter((path) => !path.includes("/"))) tree.append(buildFolder(folder));
}

function noteButton(note) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `tree-note${state.selected === note.path ? " active" : ""}`;
  button.title = note.path;
  const dot = document.createElement("span");
  dot.className = "note-dot";
  button.append(dot, document.createTextNode(note.name));
  button.addEventListener("click", () => { openNote(note.path); closeSidebar(); });
  return button;
}

function parseHashTarget() {
  try { return decodeURIComponent(location.hash.slice(1)); } catch { return ""; }
}

function openNote(path, updateHash = true) {
  const note = state.notes.get(path);
  if (!note) return;
  state.selected = path;
  if (updateHash) history.pushState(null, "", `#${encodeURIComponent(path)}`);
  renderTree();
  showReader(note);
  closeSidebar();
}

function showReader(note) {
  $("loading").hidden = true;
  $("emptyState").hidden = true;
  $("reader").hidden = false;
  $("noteTitle").textContent = note.name;
  $("breadcrumb").textContent = note.path;

  const meta = [];
  if (note.meta.type) meta.push(`<span class="meta-tag">${escapeHtml(String(note.meta.type))}</span>`);
  if (Array.isArray(note.meta.tags)) for (const tag of note.meta.tags) meta.push(`<span class="meta-tag">#${escapeHtml(String(tag))}</span>`);
  if (note.meta.created) meta.push(`<span>创建于 ${escapeHtml(String(note.meta.created))}</span>`);
  meta.push(`<span class="meta-path">${escapeHtml(note.path)}</span>`);
  $("noteMeta").innerHTML = meta.join("");

  $("noteContent").innerHTML = DOMPurify.sanitize(marked.parse(note.body), { USE_PROFILES: { html: true } });
  enhanceDiagrams($("noteContent"));
  window.scrollTo({ top: 0 });
}

async function enhanceDiagrams(container) {
  for (const code of [...container.querySelectorAll("code.language-mermaid")]) {
    const pre = code.parentElement;
    const diagram = document.createElement("div");
    diagram.className = "mermaid";
    diagram.textContent = code.textContent;
    pre.replaceWith(diagram);
    try {
      const mermaid = await loadMermaid();
      await mermaid.render(`diagram-${Math.random().toString(36).slice(2)}`, diagram.textContent, diagram);
    } catch {
      // 云端 CDN 不可用时保留源码，不让整篇笔记的阅读被阻断。
      diagram.textContent = `Mermaid 图（绘图库加载失败，显示源码）\n\n${code.textContent}`;
    }
  }
  for (const link of container.querySelectorAll("a.wikilink.missing")) link.addEventListener("click", (event) => event.preventDefault());
}

function loadMermaid() {
  if (!state.mermaidPromise) {
    state.mermaidPromise = new Promise((resolve, reject) => {
      if (window.mermaid) return resolve(window.mermaid);
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js";
      script.onload = () => {
        window.mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "default" });
        resolve(window.mermaid);
      };
      script.onerror = reject;
      document.head.append(script);
    });
  }
  return state.mermaidPromise;
}

function showEmpty() {
  $("loading").hidden = true;
  $("reader").hidden = true;
  $("emptyState").hidden = false;
  $("breadcrumb").textContent = "笔记库";
}

function closeSidebar() { $("sidebar").classList.remove("open"); $("overlay").hidden = true; }

async function init() {
  try {
    // 网站只读取 Actions 生成的静态快照；不请求文件权限，也不持有任何写能力。
    const response = await fetch("notes.json", { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || `服务返回 ${response.status}`);
    for (const [path, text] of Object.entries(payload.notes || {})) state.notes.set(path, noteFromText(path, text));
    if (!state.notes.size) throw new Error("云端快照中没有笔记");
    renderTree();
    const hash = parseHashTarget();
    const target = state.notes.has(hash) ? hash : [...state.notes.keys()].sort()[0];
    openNote(target, false);
  } catch (error) {
    showEmpty();
    $("emptyState").innerHTML = "";
    const title = document.createElement("h2");
    title.textContent = "暂时无法读取云端笔记";
    const detail = document.createElement("p");
    detail.textContent = error.message;
    const hint = document.createElement("p");
    hint.textContent = "请检查网络，或确认 GitHub Actions 已成功发布最新笔记。";
    const retry = document.createElement("button");
    retry.className = "retry-button";
    retry.type = "button";
    retry.textContent = "重新加载";
    retry.addEventListener("click", () => location.reload());
    $("emptyState").append(title, detail, hint, retry);
  }
}

$("searchInput").addEventListener("input", (event) => { state.search = event.target.value; renderTree(); });
$("menuBtn").addEventListener("click", () => { $("sidebar").classList.add("open"); $("overlay").hidden = false; });
$("overlay").addEventListener("click", closeSidebar);
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && document.activeElement.tagName !== "INPUT") { event.preventDefault(); $("searchInput").focus(); }
  if (event.key === "Escape") closeSidebar();
});
window.addEventListener("hashchange", () => {
  const path = parseHashTarget();
  if (state.notes.has(path) && path !== state.selected) openNote(path, false);
});

init();
