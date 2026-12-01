import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("导入、搜索、双链、编辑保存与刷新恢复", async ({ page }) => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "notes-smoke-"));
  fs.writeFileSync(path.join(fixture, "示例笔记.md"), [
    "---", "type: 测试", "tags: [STM32]", "created: 2026-12-01", "---", "",
    "# 示例笔记", "", "W25Q64 通过 SPI 读写。", "",
    "| 项目 | 值 |", "|---|---|", "| 时钟 | 9MHz |", "",
    "```mermaid", "flowchart TD", "  A[开始] --> B[完成]", "```", "",
    "关联：[[第二篇]]。",
  ].join("\n"));
  fs.writeFileSync(path.join(fixture, "第二篇.md"), "# 第二篇\n\n双链目标。\n");

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(pathToFileURL(path.join(site, "index.html")).href);
  await expect(page.getByRole("heading", { name: /让笔记回到/ })).toBeVisible();
  await page.locator("#folderInput").setInputFiles(fixture);
  await expect(page.locator("#noteCount")).toHaveText("2");
  await expect(page.locator("#noteContent")).toContainText("W25Q64");

  await page.locator("#searchInput").fill("第二篇");
  await expect(page.locator("#noteCount")).toHaveText("2/2"); // 示例笔记正文也引用了“第二篇”，符合全文搜索预期。
  await page.getByRole("button", { name: "第二篇", exact: true }).click();
  await expect(page.locator("#noteContent")).toContainText("双链目标");
  await page.locator("#searchInput").fill("");

  await page.getByRole("button", { name: "示例笔记", exact: true }).click();
  await expect(page.locator("#noteContent table")).toBeVisible();
  await expect(page.locator("#noteContent a.wikilink")).toHaveAttribute("data-note", "第二篇.md");
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  await page.locator("#editor").fill((await page.locator("#editor").inputValue()) + "\n新增保存测试。\n");
  await page.getByRole("button", { name: "保存笔记" }).click();
  await expect(page.locator("#noteContent")).toContainText("新增保存测试");
  await page.reload();
  await expect(page.locator("#noteContent")).toContainText("新增保存测试");

  await page.locator("#newNoteBtn").click();
  await page.locator("#newTitle").fill("新建测试笔记");
  await page.locator("#newForm button[type=submit]").click();
  await expect(page.locator("#editor")).toHaveValue(/新建测试笔记/);
  await page.getByRole("button", { name: "保存笔记" }).click();
  await expect(page.locator("#noteTitle")).toHaveText("新建测试笔记");
  await expect(page.locator("#noteCount")).toHaveText("3");
  await page.screenshot({ path: path.join(site, "test-results", "reader.png"), fullPage: true });
  expect(errors).toEqual([]);

  fs.rmSync(fixture, { recursive: true, force: true });
});

test("在线后端自动读取私有 GitHub 仓库且无需访问码", async ({ page }) => {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  test.skip(!token, "未提供 GitHub 令牌，跳过私有仓库读取测试");
  const child = spawn(process.execPath, ["server.js"], {
    cwd: path.join(site, "online"),
    env: { ...process.env, PORT: "0", GITHUB_TOKEN: token },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  try {
    const port = await new Promise((resolve, reject) => {
      let output = "";
      const timer = setTimeout(() => reject(new Error("后端启动超时")), 10000);
      child.stdout.on("data", (chunk) => {
        output += chunk.toString();
        const match = output.match(/listening on (\d+)/);
        if (match) { clearTimeout(timer); resolve(Number(match[1])); }
      });
      child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`后端提前退出：${code}`)); });
    });
    const api = await page.request.get(`http://127.0.0.1:${port}/api/notes`);
    expect(api.status(), await api.text()).toBe(200);
    await page.goto(`http://127.0.0.1:${port}`);
    await expect(page.locator("#noteCount")).toHaveText("6");
    await expect(page.locator("#noteContent table").first()).toBeVisible();
    await expect(page.locator("#editBtn")).toBeDisabled();
    await expect(page.locator("#accessCode")).toHaveCount(0);
    const blocked = await page.request.get(`http://127.0.0.1:${port}/.env`);
    expect(blocked.status()).toBe(404);
  } finally { child.kill(); }
});
