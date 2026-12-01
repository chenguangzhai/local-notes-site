import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.resolve(site, "../..");
const output = path.join(site, "_site");
const repository = process.env.GITHUB_REPOSITORY;
const branch = process.env.GITHUB_REF_NAME || "main";

if (!repository) throw new Error("缺少 GITHUB_REPOSITORY，无法读取私有仓库笔记。");

const headers = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "notes-pages-builder",
};

async function githubJson(endpoint) {
  const response = await fetch(`https://api.github.com/repos/${repository}${endpoint}`, { headers });
  if (!response.ok) throw new Error(`GitHub API ${response.status}: ${await response.text()}`);
  return response.json();
}

// 发布目录只包含网站与 notes.json，不复制 .git、仓库 Markdown 或其他私有源码。
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of ["index.html", "styles.css", "app.bundle.js"]) {
  await copyFile(path.join(site, file), path.join(output, file));
}

const tree = await githubJson(`/git/trees/${encodeURIComponent(branch)}?recursive=1`);
const markdownFiles = (tree.tree || []).filter((entry) =>
  entry.type === "blob" &&
  /\.md$/i.test(entry.path) &&
  !entry.path.includes("/") &&
  entry.path.toLowerCase() !== "readme.md"
);

const notes = {};
for (const entry of markdownFiles) {
  const blob = await githubJson(`/git/blobs/${entry.sha}`);
  if (blob.encoding !== "base64") throw new Error(`无法解码笔记：${entry.path}`);
  const text = Buffer.from(blob.content, "base64").toString("utf8");
  // 只发布符合本库规范的笔记，排除 AGENTS、CHANGELOG、README 等根目录说明文件。
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text.replace(/^\uFEFF/, ""));
  if (!frontmatter || !/^type\s*:/m.test(frontmatter[1]) || !/^tags\s*:/m.test(frontmatter[1]) || !/^created\s*:/m.test(frontmatter[1])) continue;
  notes[entry.path] = text;
}
if (!Object.keys(notes).length) throw new Error("仓库根目录没有可发布的 .md 笔记，已停止发布以避免覆盖为空。");

await writeFile(path.join(output, "notes.json"), `${JSON.stringify({
  repository,
  branch,
  generatedAt: new Date().toISOString(),
  notes,
}, null, 2)}\n`, "utf8");

// 保留显式 noindex，避免公开快照被搜索引擎收录；网址本身仍可被转发和访问。
const htmlPath = path.join(output, "index.html");
const html = await readFile(htmlPath, "utf8");
if (!html.includes('name="robots"')) {
  await writeFile(htmlPath, html.replace("</head>", '  <meta name="robots" content="noindex, nofollow">\n</head>'), "utf8");
}
console.log(`已生成 ${Object.keys(notes).length} 篇笔记的 Pages 静态站点。`);
