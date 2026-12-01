# 本地笔记与在线网站

## 在线网站

https://encrypted-notes-47202.app.workbuddy.host/?sharecode=VXKXV2OVRA

网站通过后端读取本 GitHub 私有仓库中的 Markdown 笔记，无需访问码。在线版本为只读，新增或修改笔记后推送到 `main` 分支，刷新网站即可看到更新。

## 本地编辑

本地网站入口：`note-site/index.html`。使用 Chrome / Edge 打开后，选择 `00-收件箱/` 文件夹，即可阅读、搜索、新建、编辑并保存 `.md` 文件。

## 部署说明

- 在线部署目录：`note-site/online/`
- 后端通过 `GITHUB_TOKEN` 读取私有仓库，令牌保存在被 Git 忽略的 `.env` 中
- 网站接口仅允许读取仓库根目录的 `.md` 文件，不暴露令牌或 `.env`
