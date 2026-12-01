import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetch as proxyFetch, ProxyAgent } from "undici";

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;
const repo = process.env.GITHUB_REPO || "chenguangzhai/local-notes-site";
const branch = process.env.GITHUB_BRANCH || "main";
let token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
let cache = null;
// 显式读取 HTTPS_PROXY；未配置代理时直连，兼容本地与部署环境。
const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy;
const dispatcher = proxyUrl ? new ProxyAgent(proxyUrl) : undefined;

async function loadLocalEnv() {
  if (token) return;
  try {
    const text = await readFile(path.join(root, ".env"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
      if (!match) continue;
      const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
      if (match[1] === "GITHUB_TOKEN" || match[1] === "GH_TOKEN") token = value;
      if (match[1] === "GITHUB_REPO") process.env.GITHUB_REPO = value;
    }
  } catch { /* 部署平台可通过环境变量注入令牌，不要求存在 .env。 */ }
}

async function githubFetch(url) {
  const response = await proxyFetch(url, {
    dispatcher,
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "local-notes-site",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`GitHub API 请求失败（${response.status}）`);
  return response;
}

async function readNotes() {
  if (cache && Date.now() - cache.time < 30000) return cache.data;
  const tree = await (await githubFetch(`https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`)).json();
  // 只展示仓库根目录笔记，排除网站源码、README 和构建目录。
  const files = (tree.tree || []).filter((entry) => entry.type === "blob" && /\.md$/i.test(entry.path) && !entry.path.includes("/") && !/^readme\.md$/i.test(entry.path));
  const entries = await Promise.all(files.map(async (entry) => {
    const encoded = entry.path.split("/").map(encodeURIComponent).join("/");
    const response = await githubFetch(`https://raw.githubusercontent.com/${repo}/${branch}/${encoded}`);
    return [entry.path, await response.text()];
  }));
  cache = { time: Date.now(), data: Object.fromEntries(entries) };
  return cache.data;
}

const contentTypes = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  try {
    if (url.pathname === "/api/notes" && request.method === "GET") {
      if (!token) { response.writeHead(503, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify({ error: "服务器尚未配置 GitHub 令牌" })); return; }
      const notes = await readNotes();
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify({ notes }));
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") { response.writeHead(405).end(); return; }
    // 静态资源使用白名单，避免路径穿越读到 .env 或其他部署文件。
    const allowed = { "/": "index.html", "/index.html": "index.html", "/styles.css": "styles.css", "/app.bundle.js": "app.bundle.js" };
    const file = allowed[url.pathname];
    if (!file) { response.writeHead(404).end("Not found"); return; }
    const absolute = path.join(root, file);
    if (!(await stat(absolute)).isFile()) throw new Error("missing");
    const body = await readFile(absolute);
    response.writeHead(200, { "Content-Type": contentTypes[path.extname(file)], "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch (error) {
    console.error("GitHub request failed:", error.cause || error);
    response.writeHead(502, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify({ error: error.message || "服务暂时不可用" }));
  }
});

await loadLocalEnv();
server.listen(port, "0.0.0.0", () => console.log(`Notes site listening on ${server.address().port}`));
