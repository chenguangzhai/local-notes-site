import { pbkdf2Sync, createCipheriv, randomBytes } from "node:crypto";
import { readdir, readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const inbox = path.dirname(site);
const output = path.join(site, "online");
const passphrase = process.env.NOTES_ACCESS_CODE;

if (!passphrase || passphrase.length < 8) {
  console.error("请通过 NOTES_ACCESS_CODE 环境变量提供至少 8 位的访问码。");
  process.exit(1);
}

async function walk(directory, prefix = "") {
  const notes = {};
  const assets = {};
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === "note-site" || entry.name.startsWith(".")) continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = await walk(absolute, relative);
      Object.assign(notes, nested.notes);
      Object.assign(assets, nested.assets);
    } else if (entry.isFile()) {
      const data = await readFile(absolute);
      if (/\.md$/i.test(entry.name)) notes[relative] = data.toString("utf8");
      else assets[relative] = { mime: mimeType(entry.name), data: data.toString("base64") };
    }
  }
  return { notes, assets };
}

function mimeType(file) {
  const ext = path.extname(file).toLowerCase();
  return ({ ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml", ".pdf": "application/pdf" })[ext] || "application/octet-stream";
}

const snapshot = await walk(inbox);
const plaintext = Buffer.from(JSON.stringify({ version: 1, ...snapshot }), "utf8");
const salt = randomBytes(16);
const iv = randomBytes(12);
const key = pbkdf2Sync(passphrase, salt, 210000, 32, "sha256");
const cipher = createCipheriv("aes-256-gcm", key, iv);
const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
const encrypted = {
  version: 1,
  kdf: "PBKDF2-SHA256-210000",
  salt: salt.toString("base64"),
  iv: iv.toString("base64"),
  ciphertext: Buffer.concat([ciphertext, cipher.getAuthTag()]).toString("base64"),
};

await mkdir(output, { recursive: true });
for (const file of ["index.html", "styles.css", "app.bundle.js"]) await copyFile(path.join(site, file), path.join(output, file));
await writeFile(path.join(output, "notes.enc.json"), `${JSON.stringify(encrypted)}\n`, "utf8");
console.log(`在线快照已生成：${Object.keys(snapshot.notes).length} 篇笔记，${Object.keys(snapshot.assets).length} 个附件。`);
console.log("访问码未写入任何产物。");
