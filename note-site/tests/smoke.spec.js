import { test, expect } from "@playwright/test";
import http from "node:http";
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

test("Pages 静态快照无需访问码且保持只读", async ({ page }) => {
  const root = path.join(site, "_site");
  test.skip(!fs.existsSync(path.join(root, "notes.json")), "请先运行 npm run build:pages 生成静态快照");
  const server = http.createServer(async (request, response) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const file = path.join(root, pathname === "/" ? "index.html" : pathname);
    if (!file.startsWith(root)) { response.writeHead(403).end(); return; }
    try {
      const body = await fs.promises.readFile(file);
      const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json" };
      response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = server.address().port;
    const notesResponse = await page.request.get(`http://127.0.0.1:${port}/notes.json`);
    expect(notesResponse.status()).toBe(200);
    const snapshot = await notesResponse.json();
    const publishedPaths = Object.keys(snapshot.notes);
    // 不能写死笔记数量：新增或移动笔记后测试仍应验证递归发布与目录展示。
    expect(publishedPaths.length).toBeGreaterThan(6);
    expect(publishedPaths.some((notePath) => notePath.startsWith("00-收件箱/"))).toBe(true);
    expect(publishedPaths.some((notePath) => notePath.startsWith("01-项目/"))).toBe(true);
    expect(publishedPaths.some((notePath) => notePath.startsWith("03-资源/"))).toBe(true);
    expect(publishedPaths.some((notePath) => notePath.startsWith("04-归档/"))).toBe(true);
    expect(publishedPaths).not.toContain("README.md");
    expect(publishedPaths).not.toContain("AGENTS.md");
    expect(publishedPaths).not.toContain("CHANGELOG.md");
    await page.goto(`http://127.0.0.1:${port}`);
    await expect(page.locator("#noteCount")).toHaveText(String(publishedPaths.length));
    // 文件夹按钮的可访问名称包含折叠符号，因此用部分匹配；默认展开，无需点击。
    await expect(page.locator("#noteTree").getByRole("button", { name: /00-收件箱/ })).toBeVisible();
    await expect(page.locator("#noteTree").getByRole("button", { name: /01-项目/ })).toBeVisible();
    await expect(page.locator("#noteTree").getByRole("button", { name: /03-资源/ })).toBeVisible();
    await expect(page.locator("#noteTree").getByRole("button", { name: /04-归档/ })).toBeVisible();
    await page.getByRole("button", { name: "STM32F103C8T6 工程总览", exact: true }).click();
    await expect(page.locator("#breadcrumb")).toHaveText("03-资源/STM32F103C8T6 工程总览.md");
    await expect(page.locator("#noteContent")).toContainText("STM32F103C8T6");
    // 在线模式应彻底隐藏操作入口，而不是显示一排灰色禁用按钮。
    for (const id of ["connectBtn", "importBtn", "newNoteBtn", "emptyNewBtn", "readBtn", "editBtn"]) {
      await expect(page.locator(`#${id}`)).toBeHidden();
    }
    await expect(page.locator(".sidebar-actions")).toBeHidden();
    await expect(page.locator(".toolbar-actions")).toBeHidden();
    await expect(page.locator("#accessCode")).toHaveCount(0);
    const blocked = await page.request.get(`http://127.0.0.1:${port}/.env`);
    expect(blocked.status()).toBe(404);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
