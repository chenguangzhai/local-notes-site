import { marked } from "marked";
import DOMPurify from "dompurify";
import YAML from "yaml";

const $ = (id) => document.getElementById(id);
const state = {
  mode: null, // "directory" = 可写回磁盘；"import" = 浏览器内保存
  root: null,
  rootName: "00-收件箱",
  notes: new Map(),
  assets: new Map(), // 图片等非 Markdown 文件单独索引，避免把附件误当成笔记。
  folders: new Set([""]),
  selected: "",
  editing: false,
  isNew: false, // 新建期间不能沿用当前选中笔记，否则保存会覆盖原文件。
  dirty: false,
  search: "",
  db: null,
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
  if (!normalized.startsWith("---\n")) return { meta: {}, body: normalized, hasMeta: false };
  const end = normalized.indexOf("\n---", 4);
  if (end === -1) return { meta: {}, body: normalized, hasMeta: false };
  const raw = normalized.slice(4, end);
  try { return { meta: YAML.parse(raw) || {}, body: normalized.slice(end + 4).replace(/^\n/, ""), hasMeta: true }; }
  catch { return { meta: {}, body: normalized, hasMeta: false }; }
}

function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function findByName(name) {
  const lower = name.toLowerCase();
  return [...state.notes.values()].find((note) => note.name.toLowerCase() === lower);
}

function noteFromText(path, text, handle = null, file = null) {
  const { meta, body, hasMeta } = splitFrontmatter(text);
  return { path, name: path.split("/").pop().replace(/\.md$/i, ""), text, body, meta, hasMeta, handle, file, savedText: text };
}

function relativePath(handle) {
  const parts = [];
  let current = handle;
  while (current && current !== state.root) { parts.unshift(current.name); current = current.parent || null; }
  return parts.join("/");
}

async function scanDirectory(directory, prefix = "") {
  for (const entry of directory.values()) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === "directory") {
      state.folders.add(path);
      await scanDirectory(entry, path);
    } else if (entry.kind === "file") {
      const file = await entry.getFile();
      if (/\.md$/i.test(entry.name)) state.notes.set(path, noteFromText(path, await file.text(), entry, file));
      else state.assets.set(path, file); // 保留附件供 Markdown 中的相对图片路径使用。
    }
  }
}

async function openDatabase() {
  if (state.db) return state.db;
  state.db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("local-notes-site", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("kv");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return state.db;
}

async function idbSet(key, value) {
  try {
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(value, key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch { /* 隐私模式禁止 IndexedDB 时，当前会话仍可正常使用。 */ }
}

async function idbGet(key) {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const request = db.transaction("kv").objectStore("kv").get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch { return undefined; }
}

async function connectDirectory(restore = false) {
  if (!window.showDirectoryPicker) {
    toast("当前浏览器不支持文件夹授权，请使用 Chrome / Edge，或选择“导入文件夹”。", true);
    return;
  }
  let handle;
  try {
    if (restore) {
      handle = await idbGet("rootHandle");
      if (!handle) return connectDirectory(false);
      if ((await handle.requestPermission({ mode: "readwrite" })) !== "granted") return connectDirectory(false);
    } else {
      handle = await window.showDirectoryPicker({ mode: "readwrite" });
    }
  } catch (error) {
    if (error.name !== "AbortError") toast(`无法打开文件夹：${error.message}`, true);
    return;
  }
  await loadDirectory(handle);
  await idbSet("rootHandle", handle);
}

async function loadDirectory(handle) {
  state.mode = "directory";
  state.root = handle;
  state.rootName = handle.name;
  state.notes.clear();
  state.assets.clear();
  state.folders = new Set([""]);
  await scanDirectory(handle);
  afterLoad();
  toast(`已连接 ${state.notes.size} 篇笔记`);
}

async function importFolder(fileList) {
  const files = [...fileList];
  if (!files.some((file) => /\.md$/i.test(file.name))) { toast("所选文件夹中没有 .md 笔记", true); return; }
  state.mode = "import";
  state.root = null;
  state.rootName = "导入的收件箱";
  state.notes.clear();
  state.assets.clear();
  state.folders = new Set([""]);
  for (const file of files) {
    const path = file.webkitRelativePath ? file.webkitRelativePath.split("/").slice(1).join("/") : file.name;
    if (!path) continue;
    const segments = path.split("/");
    segments.pop();
    let prefix = "";
    for (const segment of segments) { prefix = prefix ? `${prefix}/${segment}` : segment; state.folders.add(prefix); }
    if (/\.md$/i.test(file.name)) state.notes.set(path, noteFromText(path, await file.text(), null, file));
    else state.assets.set(path, file);
  }
  afterLoad();
  toast(`已导入 ${state.notes.size} 篇笔记；此模式保存到浏览器缓存`);
}

function afterLoad() {
  $("welcome").hidden = true;
  $("sourceName").textContent = state.rootName;
  $("storageHint").textContent = state.mode === "directory" ? "保存会写回原 .md 文件" : state.mode === "cloud" ? "在线加密快照 · 只读模式" : "导入模式：保存到浏览器，可另外导出";
  if (state.mode === "cloud") {
    // 在线快照没有写回渠道，明确禁用编辑与本地文件按钮，避免用户误以为已同步。
    $("connectBtn").disabled = true;
    $("connectBtn").textContent = "在线只读";
    $("importBtn").disabled = true;
    $("newNoteBtn").disabled = true;
    $("emptyNewBtn").disabled = true;
    $("editBtn").disabled = true;
  }
  renderTree();
  const hash = decodeURIComponent(location.hash.slice(1));
  const target = state.notes.has(hash) ? hash : [...state.notes.keys()].sort()[0];
  if (target) openNote(target, false);
  else showEmpty();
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
    empty.textContent = state.notes.size ? "没有匹配的笔记" : "连接文件夹后，这里会列出笔记";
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
    const childFolders = folders.filter((folder) => folder.includes("/") && folder.slice(0, folder.lastIndexOf("/")) === path);
    for (const child of childFolders) children.append(buildFolder(child));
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

async function openNote(path, updateHash = true) {
  const note = state.notes.get(path);
  if (!note) return;
  if (state.dirty && !confirm("当前编辑尚未保存，确定放弃改动吗？")) return;
  state.selected = path;
  state.editing = false;
  state.isNew = false;
  state.dirty = false;
  if (updateHash) history.pushState(null, "", `#${encodeURIComponent(path)}`);
  renderTree();
  showReader(note);
  closeSidebar();
  localStorage.setItem("lastNote", path);
}

function showReader(note) {
  $("welcome").hidden = true;
  $("emptyState").hidden = true;
  $("editorPane").hidden = true;
  $("reader").hidden = false;
  $("noteTitle").textContent = note.name;
  $("breadcrumb").textContent = note.path;
  $("readBtn").disabled = true;
  $("editBtn").disabled = state.mode === "cloud";
  setSaveStatus("");
  const meta = [];
  if (note.meta.type) meta.push(`<span class="meta-tag">${escapeHtml(String(note.meta.type))}</span>`);
  if (Array.isArray(note.meta.tags)) for (const tag of note.meta.tags) meta.push(`<span class="meta-tag">#${escapeHtml(String(tag))}</span>`);
  if (note.meta.created) meta.push(`<span>创建于 ${escapeHtml(String(note.meta.created))}</span>`);
  meta.push(`<span class="meta-path">${escapeHtml(note.path)}</span>`);
  $("noteMeta").innerHTML = meta.join("");
  const rendered = marked.parse(note.body);
  $("noteContent").innerHTML = DOMPurify.sanitize(rendered, { USE_PROFILES: { html: true } });
  enhanceDiagrams($("noteContent"));
  window.scrollTo({ top: 0 });
}

async function enhanceDiagrams(container) {
  const blocks = [...container.querySelectorAll('code.language-mermaid')];
  for (const code of blocks) {
    const pre = code.parentElement;
    const diagram = document.createElement("div");
    diagram.className = "mermaid";
    diagram.textContent = code.textContent;
    pre.replaceWith(diagram);
    try {
      const mermaid = await loadMermaid();
      await mermaid.render(`diagram-${Math.random().toString(36).slice(2)}`, diagram.textContent, diagram);
    } catch {
      // Mermaid CDN 不可用时保留源码，不让整篇笔记的阅读被阻断。
      diagram.textContent = `Mermaid 图（离线时显示源码）\n\n${code.textContent}`;
    }
  }
  for (const link of container.querySelectorAll("a[data-note]")) {
    link.addEventListener("click", (event) => {
      if (!link.dataset.note) { event.preventDefault(); toast(`未找到笔记：${link.textContent}`, true); }
    });
  }
  for (const image of container.querySelectorAll("img")) {
    const src = image.getAttribute("src") || "";
    if (!src || /^(https?:|data:|file:)/i.test(src)) continue;
    const note = state.notes.get(state.selected);
    const target = normalizePath(src.startsWith("/") ? src.slice(1) : `${parentPath(note.path)}/${src}`);
    const asset = state.assets.get(target) || state.assets.get(src.split("/").pop());
    if (asset?.file) image.src = URL.createObjectURL(asset.file);
  }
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

function parentPath(path) {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

function normalizePath(path) {
  const result = [];
  for (const segment of path.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") result.pop(); else result.push(segment);
  }
  return result.join("/");
}

function enterEditor(isNew = false) {
  if (state.mode === "cloud") return;
  if (!state.notes.size && !isNew) return;
  const note = state.notes.get(state.selected);
  $("reader").hidden = true;
  $("welcome").hidden = true;
  $("emptyState").hidden = true;
  $("editorPane").hidden = false;
  $("editorTitle").textContent = isNew ? "新建笔记" : note.name;
  $("breadcrumb").textContent = isNew ? `${state.rootName} / 新笔记` : note.path;
  $("editor").value = isNew ? `---\ntype: 笔记\ntags: []\ncreated: ${today()}\n---\n\n# ${$("newTitle")?.value || "未命名笔记"}\n\n` : note.text;
  $("readBtn").disabled = false;
  $("editBtn").disabled = true;
  state.editing = true;
  state.isNew = isNew;
  state.dirty = false;
  updateEditorStats();
  $("editor").focus();
  window.scrollTo({ top: 0 });
}

function updateEditorStats() {
  const text = $("editor").value;
  $("editorStats").textContent = `${text.length} 字符 · ${text.split(/\n/).length} 行`;
  if (state.editing) setSaveStatus(state.dirty ? "未保存" : "");
}

function setSaveStatus(text, error = false) {
  $("saveStatus").textContent = text;
  $("saveStatus").classList.toggle("error", error);
}

function safeFileName(title) {
  return title.trim().replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-").replace(/[. ]+$/g, "").slice(0, 100) || "未命名笔记";
}

async function resolveFolderHandle(relative) {
  let handle = state.root;
  if (!handle || !relative) return handle;
  for (const part of relative.split("/")) handle = await handle.getDirectoryHandle(part, { create: true });
  return handle;
}

async function saveNote() {
  if (!state.editing) return;
  const existing = state.isNew ? null : state.notes.get(state.selected);
  const text = $("editor").value;
  if (!text.trim()) { toast("笔记内容不能为空", true); return; }
  $("saveBtn").disabled = true;
  try {
    let path = existing?.path;
    let handle = existing?.handle;
    let file = existing?.file;
    if (state.mode === "directory") {
      if (!existing) {
        const folder = $("newFolder").value || "";
        const title = $("newTitle")?.value.trim() || "未命名笔记";
        const fileName = `${safeFileName(title)}.md`;
        path = folder ? `${folder}/${fileName}` : fileName;
        let index = 2;
        while (state.notes.has(path.toLowerCase()) || state.notes.has(path)) path = folder ? `${folder}/${safeFileName(title)}-${index++}.md` : `${safeFileName(title)}-${index++}.md`;
        const directory = await resolveFolderHandle(folder);
        handle = await directory.getFileHandle(path.split("/").pop(), { create: true });
      }
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
      file = await handle.getFile();
    } else {
      if (!existing) {
        const folder = $("newFolder").value || "";
        const title = $("newTitle")?.value.trim() || "未命名笔记";
        path = folder ? `${folder}/${safeFileName(title)}.md` : `${safeFileName(title)}.md`;
        if (state.notes.has(path)) path = path.replace(/\.md$/, `-${Date.now()}.md`);
      }
      file = new File([text], path.split("/").pop(), { type: "text/markdown" });
      const relative = file.webkitRelativePath || file.name;
      Object.defineProperty(file, "webkitRelativePath", { value: relative });
    }
    const note = noteFromText(path, text, handle, file);
    state.notes.set(path, note);
    // 导入模式把文本副本放入 IndexedDB，保证刷新后仍能恢复（不是磁盘写回）。
    if (state.mode === "import") {
      const snapshot = {};
      for (const item of state.notes.values()) snapshot[item.path] = item.text;
      await idbSet("importedSnapshot", snapshot);
    }
    state.selected = path;
    state.isNew = false;
    state.dirty = false;
    history.pushState(null, "", `#${encodeURIComponent(path)}`);
    renderTree();
    showReader(note);
    toast(state.mode === "directory" ? `已保存到 ${path}` : "已保存到浏览器缓存；可再次编辑并导出 Markdown");
  } catch (error) {
    setSaveStatus("保存失败", true);
    toast(`保存失败：${error.message}`, true);
  } finally { $("saveBtn").disabled = false; }
}

function showEmpty() {
  $("welcome").hidden = true;
  $("reader").hidden = true;
  $("editorPane").hidden = true;
  $("emptyState").hidden = false;
  $("breadcrumb").textContent = state.rootName;
}

function openNewDialog() {
  if (!state.mode) { toast("请先选择收件箱文件夹", true); return; }
  if (state.mode === "directory") $("newFolder").innerHTML = [...state.folders].sort().map((folder) => `<option value="${escapeAttr(folder)}">${escapeHtml(folder || "00-收件箱（根目录）")}</option>`).join("");
  else $("newFolder").innerHTML = '<option value="">导入笔记（根目录）</option>';
  $("newTitle").value = "";
  $("newDialog").showModal();
  $("newTitle").focus();
}

function closeSidebar() { $("sidebar").classList.remove("open"); $("overlay").hidden = true; }
function toast(message, error = false) {
  $("toast").textContent = message;
  $("toast").className = `toast show${error ? " error" : ""}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $("toast").className = "toast"; }, error ? 6000 : 3500);
}

$("connectBtn").addEventListener("click", () => connectDirectory(false));
$("welcomeConnect").addEventListener("click", () => connectDirectory(false));
$("importBtn").addEventListener("click", () => $("folderInput").click());
$("welcomeImport").addEventListener("click", () => $("folderInput").click());
$("folderInput").addEventListener("change", (event) => importFolder(event.target.files));
$("searchInput").addEventListener("input", (event) => { state.search = event.target.value; renderTree(); });
$("newNoteBtn").addEventListener("click", openNewDialog);
$("emptyNewBtn").addEventListener("click", openNewDialog);
$("editBtn").addEventListener("click", () => enterEditor());
$("readBtn").addEventListener("click", () => { if (state.dirty && !confirm("当前编辑尚未保存，确定放弃改动吗？")) return; const note = state.notes.get(state.selected); if (note) openNote(note.path, false); });
$("cancelEditBtn").addEventListener("click", () => { if (!state.dirty || confirm("确定放弃未保存的改动吗？")) { const note = state.notes.get(state.selected); if (note) openNote(note.path, false); else showEmpty(); } });
$("saveBtn").addEventListener("click", saveNote);
$("editor").addEventListener("input", () => { state.dirty = true; updateEditorStats(); });
$("editor").addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); saveNote(); }
  if (event.key === "Tab") {
    event.preventDefault();
    const editor = event.target;
    editor.setRangeText("  ", editor.selectionStart, editor.selectionEnd, "end");
    state.dirty = true;
    updateEditorStats();
  }
});
$("newForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const title = $("newTitle").value.trim();
  if (!title) return;
  $("newDialog").close();
  enterEditor(true);
});
$("cancelNewBtn").addEventListener("click", () => $("newDialog").close());
$("menuBtn").addEventListener("click", () => { $("sidebar").classList.add("open"); $("overlay").hidden = false; });
$("overlay").addEventListener("click", closeSidebar);
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName) && !$("newDialog").open) { event.preventDefault(); $("searchInput").focus(); }
  if (event.key === "Escape") closeSidebar();
});
window.addEventListener("beforeunload", (event) => { if (state.dirty) { event.preventDefault(); event.returnValue = ""; } });
window.addEventListener("hashchange", () => { const path = parseHashTarget(); if (state.notes.has(path) && path !== state.selected) openNote(path, false); });

async function restore() {
  if (await idbGet("rootHandle")) {
    // 不自动弹权限框；用户点击连接时恢复句柄并请求授权。
    $("connectBtn").textContent = "恢复连接";
    $("storageHint").textContent = "点击“恢复连接”继续使用上次文件夹";
  }
  const snapshot = await idbGet("importedSnapshot");
  if (!snapshot || state.mode) return;
  state.mode = "import";
  state.rootName = "导入的收件箱";
  for (const [path, text] of Object.entries(snapshot)) {
    const segments = path.split("/"); segments.pop();
    let prefix = "";
    for (const segment of segments) { prefix = prefix ? `${prefix}/${segment}` : segment; state.folders.add(prefix); }
    state.notes.set(path, noteFromText(path, text, null, new File([text], path.split("/").pop(), { type: "text/markdown" })));
  }
  afterLoad();
}

function decodeBase64(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function deriveKey(passphrase, salt) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 210000, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}

async function initCloud() {
  $("app").hidden = true;
  $("unlockScreen").hidden = false;
  $("accessCode").focus();
  $("unlockForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("unlockBtn").disabled = true;
    $("unlockError").textContent = "";
    try {
      const response = await fetch("notes.enc.json", { cache: "no-store" });
      if (!response.ok) throw new Error("加密快照不存在或暂时无法读取");
      const encrypted = await response.json();
      if (encrypted.version !== 1) throw new Error("快照格式不受支持");
      const key = await deriveKey($("accessCode").value, decodeBase64(encrypted.salt));
      const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decodeBase64(encrypted.iv) }, key, decodeBase64(encrypted.ciphertext));
      const snapshot = JSON.parse(new TextDecoder().decode(plaintext));
      state.mode = "cloud";
      state.rootName = "在线笔记";
      for (const [assetPath, asset] of Object.entries(snapshot.assets || {})) {
        const bytes = decodeBase64(asset.data);
        state.assets.set(assetPath, new File([bytes], assetPath.split("/").pop(), { type: asset.mime }));
      }
      for (const [path, text] of Object.entries(snapshot.notes)) {
        const segments = path.split("/"); segments.pop();
        let prefix = "";
        for (const segment of segments) { prefix = prefix ? `${prefix}/${segment}` : segment; state.folders.add(prefix); }
        state.notes.set(path, noteFromText(path, text));
      }
      $("app").hidden = false;
      $("unlockScreen").hidden = true;
      afterLoad();
    } catch {
      $("unlockError").textContent = "访问码不正确，或加密快照无法读取。";
      $("accessCode").select();
    } finally { $("unlockBtn").disabled = false; }
  });
}

if (location.protocol === "http:" || location.protocol === "https:") initCloud();
else restore();
