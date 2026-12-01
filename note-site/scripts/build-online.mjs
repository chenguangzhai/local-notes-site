import { mkdir, copyFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(site, "online");
await mkdir(output, { recursive: true });

// 在线版改为后端读取私有仓库，不再生成或携带任何笔记明文、访问码或加密快照。
for (const file of ["index.html", "styles.css", "app.bundle.js", "server.js"]) {
  await copyFile(path.join(site, file), path.join(output, file));
}
await rm(path.join(output, "notes.enc.json"), { force: true });
await writeFile(path.join(output, "package.json"), `${JSON.stringify({
  name: "local-notes-online",
  version: "1.0.0",
  private: true,
  type: "module",
  scripts: { start: "node server.js" },
  engines: { node: ">=22" },
  dependencies: { undici: "^8.14.0" },
}, null, 2)}\n`, "utf8");
console.log("在线版已构建：静态页面 + GitHub 私有仓库读取后端。");
