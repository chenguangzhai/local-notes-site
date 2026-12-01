# 笔记库

## 在线网站

https://chenguangzhai.github.io/local-notes-site/

这是一个**纯云端只读笔记库**：支持目录浏览、全文搜索、Markdown 阅读与 `[[双链]]`。网站不请求本地文件权限，没有新建、编辑或保存入口。

本地编辑请使用 **Obsidian**。修改笔记后提交并推送到 GitHub 的 `main` 分支，等待 Actions 完成，再刷新在线网站即可看到更新。

> 注意：仓库代码、笔记、Git 历史以及 Pages 发布副本均公开。知道网址的人都可以阅读和保存。

## Pages 部署说明

- 工作流：仓库根 `.github/workflows/deploy-pages.yml`
- 构建脚本：仓库根 `note-site/scripts/build-pages.mjs`（网站源码与笔记目录平级，不在 `00-收件箱/` 内）
- 发布目录：Actions 生成的 `note-site/_site/`，该目录不提交到 Git
- 递归发布全仓库各目录的 `.md` 笔记，包括 `00-收件箱/`、`01-工程/`、`02-经验/` 和 `03-归档/`；仅排除 `README.md`、`AGENTS.md`、`CHANGELOG.md` 等结构性说明
- 不要求旧笔记具备完整 frontmatter，避免字段不完整的笔记被过滤
- `GITHUB_TOKEN` 由 GitHub Actions 自动提供，只用于读取仓库，不暴露给浏览器
- 页面使用 `notes.json` 加载发布快照，不需要后端服务器
