import { test, expect } from "@playwright/test";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("云端笔记库只读、可搜索并支持双链", async ({ page }) => {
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
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const port = server.address().port;
    const notesResponse = await page.request.get(`http://127.0.0.1:${port}/notes.json`);
    expect(notesResponse.status()).toBe(200);
    const snapshot = await notesResponse.json();
    const publishedPaths = Object.keys(snapshot.notes);
    expect(publishedPaths.length).toBeGreaterThan(6);
    expect(publishedPaths.some((notePath) => notePath.startsWith("00-收件箱/"))).toBe(true);
    expect(publishedPaths.some((notePath) => notePath.startsWith("01-工程/"))).toBe(true);
    expect(publishedPaths.some((notePath) => notePath.startsWith("02-经验/"))).toBe(true);
    expect(publishedPaths.some((notePath) => notePath.startsWith("03-归档/"))).toBe(true);
    expect(publishedPaths).not.toContain("README.md");

    await page.goto(`http://127.0.0.1:${port}`);
    await expect(page).toHaveTitle("笔记库");
    await expect(page.locator(".brand strong")).toHaveText("笔记库");
    await expect(page.locator("#noteCount")).toHaveText(String(publishedPaths.length));
    await expect(page.locator("#loading")).toBeHidden();
    // 文件夹按钮的可访问名称包含折叠符号，因此用部分匹配；默认展开，无需点击。
    for (const folder of ["00-收件箱", "01-工程", "02-经验", "03-归档"]) {
      await expect(page.locator("#noteTree").getByRole("button", { name: new RegExp(folder) })).toBeVisible();
    }

    await page.getByRole("button", { name: "STM32F103C8T6 工程总览", exact: true }).click();
    await expect(page.locator("#breadcrumb")).toHaveText("01-工程/C8T6_裸机/STM32F103C8T6 工程总览.md");
    await expect(page.locator("#noteContent")).toContainText("STM32F103C8T6");

    await page.locator("#searchInput").fill("双链");
    await expect(page.locator("#noteCount")).toHaveText(/\d+\/\d+/);
    await page.locator("#searchInput").fill("");

    await page.getByRole("button", { name: "C8T6 BootLoader OTA 总览", exact: true }).click();
    const wikilink = page.locator("#noteContent a.wikilink[data-note]").first();
    await expect(wikilink).toHaveAttribute("data-note", /\.md$/);
    const linkedPath = await wikilink.getAttribute("data-note");
    await wikilink.click();
    expect(publishedPaths).toContain(linkedPath);
    await expect(page.locator("#breadcrumb")).toHaveText(linkedPath);

    // 本地文件、导入与编辑入口已从源码移除，而不是仅隐藏。
    for (const id of ["connectBtn", "importBtn", "folderInput", "newNoteBtn", "readBtn", "editBtn", "editorPane", "newDialog"]) {
      await expect(page.locator(`#${id}`)).toHaveCount(0);
    }
    await expect(page.locator(".sidebar-actions, .toolbar-actions")).toHaveCount(0);
    expect(errors).toEqual([]);

    const blocked = await page.request.get(`http://127.0.0.1:${port}/.env`);
    expect(blocked.status()).toBe(404);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
