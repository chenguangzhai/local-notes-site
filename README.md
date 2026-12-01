# 本地笔记与在线网站

## 在线网站

https://chenguangzhai.github.io/local-notes-site/

仓库已改为公开。每次推送笔记到 `main` 后，GitHub Actions 会自动生成静态网页并发布到 GitHub Pages，无需访问码，在线版本只读。收件箱笔记实际存放在 `00-收件箱/`，与本地目录结构一致。

> 注意：仓库代码、笔记、Git 历史以及 Pages 发布副本均公开。知道网址的人都可以阅读和保存。

## 本地编辑

本地网站入口：`note-site/index.html`。使用 Chrome / Edge 打开后，选择 `00-收件箱/` 文件夹，即可阅读、搜索、新建、编辑并保存 `.md` 文件。

修改本地笔记后，提交并推送到 GitHub 的 `main` 分支，等待 Actions 完成，再刷新在线网站即可看到更新。

## Pages 部署说明

- 工作流：`.github/workflows/deploy-pages.yml`
- 构建脚本：`note-site/scripts/build-pages.mjs`
- 发布目录：Actions 生成的 `note-site/_site/`，该目录不提交到 Git
- 递归发布全仓库各目录的 `.md` 笔记，包括 `00-收件箱/`、`01-项目/`、`02-领域/`、`03-资源/` 和 `04-归档/`；仅排除 `README.md`、`AGENTS.md`、`CHANGELOG.md` 等结构性说明
- 不要求旧笔记具备完整 frontmatter，避免字段不完整的笔记被过滤
- `GITHUB_TOKEN` 由 GitHub Actions 自动提供，只用于读取私有仓库，不暴露给浏览器
- 页面使用 `notes.json` 加载发布快照，不需要后端服务器
