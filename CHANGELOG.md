---
type: 变更记录
---

# 变更记录

本文件记录知识库的**结构性改动**（配置、规则、目录布局、工具接入）。
笔记内容的日常增删不在此记录，那部分由 git 历史承担。

## 2026-11-19 09:40 — 初始化 Git 版本控制

### 问题（如有）

知识库此前无任何版本控制。WorkBuddy 与 Trae CN 两个客户端均通过 MCP 持有写入能力，其中默认工具集包含 `delete` 与 `move`；而 `AGENTS.md` 的写入约束只对加载了它的客户端有效，对未加载的进程等于不存在。结果是：笔记被改动后既无法追溯来源，也无法回滚，属于不可逆的风险敞口。

### 改动

- 仓库根 `git init -b main` — 建立仓库，主分支 `main`
- 仓库根 `git config` — 设置仓库级提交身份（`qinghan` / `qinghan@localhost`），不修改全局配置，避免影响其他项目
- `.gitignore` — 新增。排除 `.obsidian/workspace.json`（窗口布局，每次开关都重写）、`.trash/`（回收站）、系统生成文件与 WorkBuddy 运行时临时文件
- `.gitattributes` — 新增。强制文本文件使用 LF 行尾，避免 Obsidian / WorkBuddy / Trae 三方换行符不一致导致 diff 显示为"整篇重写"
- `CHANGELOG.md` — 新增本文件，作为结构性改动的记录入口

## 2026-11-19 09:48 — 修正悬空链接、规则收敛为单一真源

### 问题（如有）

`首页.md` 用双链写法指向 5 个文件夹（`[[00-Inbox]]` 等），但 Obsidian 双链只解析**笔记**、不解析**文件夹**，导致「未解析的链接」面板长期被 5 条噪音占据，把真正的待写想法 `[[待办：整理 Inbox]]` 淹没——面板失去可用性。
同时，`AGENTS.md` 与首页「给 AI 的说明」是两份重叠的写入规范，必然漂移；且 `AGENTS.md` 引用了 `wiki/`、`raw/`、`sources/` 三个本库**并不存在**的目录，属于规范与现实脱节。

### 改动

- `首页.md::目录约定` — 5 个文件夹链接由 `[[名称]]` 改为行内代码；表后补充「文件夹用代码、笔记用双链」的写法约定
- `首页.md::给 AI 的说明` — 删除 4 条写入规范，改为指向 `AGENTS.md` 的单行说明
- `AGENTS.md::写入规范` — 新增章节，合并原首页 4 条规范，补充「指向文件夹必须用行内代码」
- `AGENTS.md::读取范围` — 将不存在的 `wiki/` 改为实际目录 `03-Resources/`
- `AGENTS.md::操作边界` — 为 `raw/`、`sources/` 加注「尚未创建」；新增重命名导致双链静默失效的风险提示

### 验证

`mcp__obsidian__unresolved`：6 → 1。剩余 1 条为设计意图内的 `[[待办：整理 Inbox]]`。

## 2026-11-19 13:52 — 建立 AI 写入边界（Git 守门）

### 问题（如有）

需求是「AI 只能写 00-Inbox，其他目录只读，仅本人整理时可写入」。

实测后确认此目标在写入环节**无法用权限实现**：`obsidian-cli-mcp` 的 `create` / `edit` 接受任意 `path`，无目录白名单；它通过 IPC 让 Obsidian 进程落盘，而 Obsidian 拥有全库权限；而文件系统权限只认账户、不认程序（AI 与用户是同一 Windows 账户）。因此 NTFS 只读会同时挡住本人，却挡不住 MCP 通道。

### 改动

- `.githooks/pre-commit` — 新增。拒绝 `00-Inbox/` 之外的改动进入提交并列出文件；白名单覆盖 `AGENTS.md`、`CHANGELOG.md`、`首页.md`、`.workbuddy/`、`.trae/`、`.obsidian/`、`.githooks/`
- `git config core.hooksPath .githooks` — 钩子放入仓库内纳入版本控制，避免 `.git/hooks` 换机丢失、无法追溯
- `AGENTS.md::写入权限（硬边界）` — 新增章节：唯一可写区为 `00-Inbox/`，并说明边界实现原理与显式放行方式

### 验证

- 越界（`01-Projects/_hook_test.md`）：提交被拒，退出码 1
- 区内（`00-Inbox/_hook_ok.md`）：提交通过，退出码 0
- 两次测试提交均已撤销，HEAD 回到 `f559c94`，工作区干净

## 2026-11-19 13:54 — 首页增加每周检查提醒

### 问题（如有）

`.githooks/pre-commit` 只在 `git commit` 那一刻生效。若 AI 写入了 `00-Inbox/` 之外的文件却没有提交，钩子不会响，唯一痕迹是 `git status` 里的一行未提交改动。缺少一个把「检查」固化为周期动作的入口，闸门在无人观察的时段等于不存在。

### 改动

- `首页.md::每周检查` — 新增章节。给出三步可执行流程（`git status --short` → `git diff` → 显式放行提交），并说明「闸门有效的前提是有人在看」

## 2026-11-19 14:02 — 撤销结构重置，恢复 PARA 目录并拍平 Get_ready

### 问题（如有）

13:5x 曾将全部笔记移入 `00-Inbox`、清空 `01~04`，作为「重置」过渡态。该状态使 `00-Inbox` 从「待处理入口」变成「唯一容器」，笔记在视觉上全部平级，无法通过位置判断处理进度。决定撤销这次重置。

### 改动

- `git revert 542e80b`（无提交方式）— 10 篇笔记由 `00-Inbox` 回到 `01-Projects/Get_ready/` 与 `03-Resources/`；`首页.md`、`AGENTS.md`、`CHANGELOG.md` 同步回到重置前版本，规则与实际目录重新对齐
- `01-Projects/Get_ready/*.md` → `01-Projects/` — 拍平项目层。`Get_ready` 只是「当前项目」这一层语义，而 `01-Projects` 已经表达了它，多一层目录不增加信息
- `02-Areas/`、`04-Archives/` — 重建。二者原本为空，而 git 不跟踪空目录，回退无法自动还原，故加 `.gitkeep` 占位
- 待办：`00-Inbox` 现仅剩 `第一篇笔记.md`，恢复到「入口」语义

### 验证

`mcp__obsidian__unresolved`：仍为 1（`[[待办：整理 Inbox]]`）。回退与拍平共移动 10 篇、涉及 51 个双链，全部解析正常——再次印证双链按文件名寻址、与路径无关。

## 2026-11-19 14:05 — 全部笔记集中到 00-Inbox，保留空目录作为整理目标

### 问题（如有）

需要把散落在各目录的笔记集中到 `00-Inbox` 统一处理，但**不删除目录本身**。上一轮重置（`542e80b`）的教训是：目录一旦删掉，`首页.md`、`AGENTS.md` 的目录规则立刻指向虚空，且 git 无法还原空目录——规则与现实脱节比没有规则更危险。

### 改动

- `01-Projects/*.md`、`03-Resources/*.md` 共 10 篇 → `00-Inbox/`（平铺，无子目录）。`00-Inbox` 现含 11 篇，即全库全部笔记
- `01-Projects/`、`02-Areas/`、`03-Resources/`、`04-Archives/` 四个目录**全部保留**，各自以 `.gitkeep` 占位，使空目录仍受版本控制
- `首页.md::目录约定` — 增补「当前状态」说明，标注笔记已集中、目录暂空，避免规则与现状再次错位

### 验证

`mcp__obsidian__vault`：files 14 / folders 5，四个目录全部存在。
`mcp__obsidian__unresolved`：仍为 1。10 篇 51 个双链随移动全部保持解析。

### 与 542e80b 的差别

同是「全部进 Inbox」，但这次目录保留，因此 `首页.md` 与 `AGENTS.md` 的目录规则依然成立，无需改写成「不依赖目录名」的抽象表述。**差别不在笔记去哪，而在规则还准不准。**

## 2026-11-19 14:37 — 修复 Inbox 诊断出的链接与配置缺陷

### 问题（如有）

对 `00-Inbox/` 全部笔记做整理诊断（用户要求「只修问题，暂不动文件夹」）时发现三项与笔记内容无关的缺陷：

1. `[[待办：整理 Inbox]]` 自 09:48 起是全库唯一悬空链接。它本是设计意图内的占位，但长期悬空会让「未解析链接」面板失去信号价值——该面板只应出现真正需要新建的笔记。
2. `00-Inbox/未命名.base` 是 40 字节空壳（仅 `views: - type: table / name: 视图`），git 未跟踪，`orphans` 报告为孤立项。
3. `.gitignore` 排除了 `.obsidian/workspace.json`，却漏了同类的 `.obsidian/graph.json`；后者打开图谱视图即被重写，已处于未跟踪状态。

同时 `首页.md` 的「当前状态」仍写 11 篇，与新增笔记后的实际数量脱节——正是本文件 14:05 条目所警惕的「规则与现实脱节」。

### 改动

- `00-Inbox/待办：整理 Inbox.md` — 新建（经 MCP `create`，走 Obsidian 进程落盘）。把本轮诊断出、但用户决定**暂缓执行**的整理项固化下来：PARA 归位映射表与判据、移动不断链的四条证据、`attachmentFolderPath` 配置缺陷、`type` 与标签收敛项、以及「写入边界当前覆盖全库」的规则副作用
- `00-Inbox/未命名.base` — 删除。走系统回收站（可恢复），未使用 MCP `delete`
- `.gitignore` — Obsidian 段新增 `.obsidian/graph.json`，并注明其与 `workspace.json` 同类
- `首页.md::当前状态` — 11 篇 → 12 篇，时间戳更新，并补一行指向 [[待办：整理 Inbox]]

### 未改动（需用户本人在 Obsidian 界面操作）

`.obsidian/app.json` 的 `attachmentFolderPath` 指向 `03-Resources/attachments`——该目录不存在，且落在 `AGENTS.md` 的只读区，一旦粘贴图片，附件会进 AI 写不进去的位置。**不由 AI 外部编辑**：Obsidian 运行中持有配置的内存副本，外部改动会在其退出或任意设置变更时被静默覆盖。已记入待办笔记第三节。

### 验证

- `mcp__obsidian__unresolved`：1 → **0**
- `mcp__obsidian__orphans`：3 → **2**（余 `AGENTS.md`、`CHANGELOG.md`，均为结构性文件，本就不应被笔记引用）
- `git status --short`：仅 ` M .gitignore`、` M 首页.md`、`?? 00-Inbox/待办：整理 Inbox.md`；`.obsidian/graph.json` 已不再出现，证明排除生效
- 三处改动全部落在 `.githooks/pre-commit` 的 `ALLOWED` 白名单内（`^00-Inbox/`、`\.gitignore$`、`首页\.md$`），**本次提交无需 `VAULT_ALLOW_OUTSIDE=1`**

## 2026-11-19 14:50 — PARA 归位：Inbox 清空，写入边界恢复生效

### 问题（如有）

14:05 把全部笔记集中到 `00-Inbox/` 后，该目录从「待处理入口」退化为「唯一容器」，产生两个后果：

1. 无法通过位置判断笔记的处理进度，11 篇视觉上全部平级
2. `AGENTS.md` 的「AI 唯一可写区 = `00-Inbox/`」等于覆盖全库，`.githooks/pre-commit` 失去越界目标——闸门虽在，却拦不到任何东西

### 改动

11 篇笔记经 MCP `move`（Obsidian 进程落盘）归位，**零重命名**：

- `00-Inbox/` → `01-Projects/Get_ready/`（6 篇）：`Get_ready 项目总览`、`Get_ready 修改日志`、`备赛要点与引脚约束`、`ESP8266 AT 状态机`、`Modbus RTU 主站`、`template_c8t6 起步模板`
- `00-Inbox/` → `03-Resources/`（4 篇）：`UART 串口 DMA 工程`、`BH1750 光照驱动`、`C8T6_WIFI_Damo 参考工程`、`Obsidian 双向链接`
- `00-Inbox/` → `04-Archives/`（1 篇）：`第一篇笔记`（双链验证示例，使命已完成）
- `01-Projects/Get_ready/` — 新建目录。建子文件夹而非平铺，是为了赛后整体移入 `04-Archives`
- `02-Areas/` — 保持为空（`.gitkeep` 占位）。没有笔记真正属于「无截止日期的长期领域」，不硬塞假结构
- `首页.md::当前状态`、`::核心笔记` — 同步归位结果，避免规则与现实脱节
- `00-Inbox/待办：整理 Inbox.md` — 第一、二、五节标记为已完成，并补记 `move` 的 `ENOENT` 坑

判据依据 `首页.md` 自己的 PARA 定义，以及各篇笔记的自述（BH1750「独立源码，尚未并入任何主工程」、C8T6_WIFI_Damo「当驱动库反复取用」「只读，不许修改」、UART 的教训不随比赛结束失效）。

### 验证

- `mcp__obsidian__unresolved`：**0**。移动时全库 97 条双链跨 4 个目录全部保持解析，无一需要改写
- `git status`（暂存后）：11 篇全部识别为 `R`（rename），而非「删除+新增」→ 内容字节级未变，`git log --follow` 可继续追溯每篇历史
- 暂存区已 `git reset` 还原，工作区未受影响
- 钩子实测：`git diff --cached --name-only` 过滤 `ALLOWED` 后余 11 个目标路径，提交将被拒 → **本次需 `VAULT_ALLOW_OUTSIDE=1` 由本人放行**

### 踩到的坑

MCP `move` 的 `to` 传文件夹时**不会自动创建中间目录**，目标不存在直接报 `ENOENT: no such file or directory, rename`。首次移动 `01-Projects/Get_ready/` 因此失败（未产生半截状态），手动建目录后重试成功。

### 与 14:05 的关系

14:05 的集中是为了统一诊断，本次归位是诊断后的落地。两步都保留目录本身，因此 `首页.md` 与 `AGENTS.md` 的目录规则全程成立，无需改写成「不依赖目录名」的抽象表述。**差别不在笔记去哪，而在规则还准不准。**

## 2026-11-19 15:09 — 修复附件路径配置，收敛 type 孤例

### 问题（如有）

归位后暴露两项遗留：

1. `.obsidian/app.json` 的 `attachmentFolderPath` 指向 `03-Resources/attachments`。该目录不存在，且归位后 `03-Resources/` 已是 `AGENTS.md` 定义的只读区——一旦粘贴图片，附件会落进 AI 写不进去的位置，配置与写入边界互相矛盾
2. `type` 字段 10 种值中，`驱动` 是全库孤例（仅 `BH1750 光照驱动`）。同为驱动层的 `Modbus RTU 主站` 记 `模块`，二者无区分标准

### 改动

- `.obsidian/app.json::attachmentFolderPath` — `03-Resources/attachments` → `00-Inbox/attachments`，与「AI 唯一可写区」对齐
- `03-Resources/BH1750 光照驱动.md::type` — `驱动` → `模块`（经 MCP `property_set`，`tags`/`created`/`source` 与正文未动）。`type` 由 10 种收敛为 9 种
- `00-Inbox/待办：整理 Inbox.md` — 第三、四节标记关闭，本篇由「待办」转为整理记录
- `首页.md::当前状态`、`::核心笔记` — 同步

### 决定不做

- **标签精简**：原拟删 5 个与文件夹名或 `type` 字面重复的标签（`#Get_ready` ×2、`#模板`、`#参考工程`、`#Inbox`）。核完数据后判断收益过小——12 篇的库，标签面板有无重复项不影响使用，等规模上百篇再收敛。已记入待办笔记第四节备查
- **`第一篇笔记` 的 `type: 笔记 → 示例`**：撤回。该篇已移入 `04-Archives/`，而 `首页.md` 定义该目录为「只读归档，不再修改」，改它违反库自身规则

### 验证

- 重启后读回 `app.json`：`attachmentFolderPath` 保持 `00-Inbox/attachments`，**未被 Obsidian 内存副本覆盖**
- `mcp__obsidian__vault`：files 15，索引重建正常
- `mcp__obsidian__unresolved`：**0**。frontmatter 改动不触及双链，符合预期
- 读回 `BH1750 光照驱动.md` 前 14 行：`type: 模块` 已生效，`tags`/`created`/`source` 与正文完整无损

### 纠正一条先前的错误判断

14:37 条目与待办笔记原先都写「必须在 Obsidian 界面里改 `app.json`，外部编辑会被运行中的 Obsidian 用内存副本覆盖」。实测证明该判断过于绝对：外部编辑 + MCP `restart` + 读回验证，配置正常生效。

真正的约束不是「不能外部改」，而是「**改完必须立刻重启并读回验证**」。风险窗口在编辑到重启之间——若此间在界面动了任何设置，Obsidian 会用内存副本覆盖外部改动，且静默无提示。

## 2026-11-19 19:36 — 收件箱 11 篇 STM32 蒸馏笔记归位 03-资源

### 问题（如有）

15:17 清空后的 `00-收件箱/` 又积了 11 篇新笔记（3 篇 MOC 总览 + 8 篇参考工程），来自对 `HAL/STM32F103C8T6_RTOS`、`HAL/STM32F103ZET6`、`HAL/STM32F407VET6` 三条工程线的蒸馏。收件箱再次偏离「待处理入口」语义，需归位。

### 改动

- `00-收件箱/*.md`（11 篇）→ `03-资源/`（平铺，**零重命名**）。判据：全部为 `type: 参考` / `type: MOC`，是已完成学习工程的固定知识，与既有 `STM32F103C8T6 工程总览` 同类同目录；无截止日期不进 `01-项目`，`02-领域` 维持「不硬塞」，仍被反复引用不进 `04-归档`
- `首页.md::当前状态` — 同步实况：`03-资源` 4→23 篇，`00-收件箱` 仅剩 `.gitkeep`
- `首页.md::核心笔记` — 新增 3 篇总览 MOC 条目
- **本次提交同时固化「目录英文名 → 中文名」重命名**：`00-Inbox`→`00-收件箱` 等五个目录的重命名此前未提交，git 旧路径显示 `D`、新目录显示 `??`

### 验证

- 移动前实测全库 34 篇文件名唯一；双链 100% 按文件名解析，移动不断链（第三次实证）
- 五个目录 `.gitkeep` 全部就位，`00-收件箱` 清空不触发目录消失

### 放行方式

改动位于 `00-收件箱/` 之外，提交需 `VAULT_ALLOW_OUTSIDE=1 git commit` 显式放行。

## 2026-11-19 15:17 — 归档整理记录，00-Inbox 清空并补 .gitkeep

### 问题（如有）

`00-Inbox/待办：整理 Inbox.md` 的五节条目已全部关闭，它已从「待办」变成本轮整理的记录，继续留在 Inbox 与「待处理入口」的语义矛盾。

但清空 `00-Inbox/` 会触发一个隐蔽后果：**git 不跟踪空目录**。该目录此前靠笔记本身被跟踪，因此没有 `.gitkeep`（其余四个目录在 14:05 已补）。一旦清空，目录从版本控制中消失，换机 clone 后不存在——而 `AGENTS.md` 的「AI 唯一可写区」、`.obsidian/app.json` 的 `newFileFolderPath` 与 `attachmentFolderPath` 都指向它。这与 14:05 条目记录过的坑同源。

### 改动

- `00-Inbox/.gitkeep` — **先于移动创建**（0 字节，与其余四个目录一致）。顺序重要：先补占位再清空，全程不存在「目录已空且无占位」的窗口
- `00-Inbox/待办：整理 Inbox.md` → `04-Archives/` — 经 MCP `move`，零重命名
- `首页.md::当前状态` — 改为实况：`00-Inbox` 已清空、`04-Archives` 2 篇，并写明五个目录为何都需要 `.gitkeep`
- `首页.md::核心笔记` — 该条标注已归档

### 验证

- `mcp__obsidian__unresolved`：**0**。`首页.md`（2 处）与 `第一篇笔记`（1 处）指向本篇的双链均为名字式，随移动保持解析
- 目录实测：`00-Inbox` 0 篇 / `01-Projects` 6 篇 / `02-Areas` 0 篇 / `03-Resources` 4 篇 / `04-Archives` 2 篇，共 12 篇；五个 `.gitkeep` 全部就位

## 2026-12-01 09:38 — 新增本地 Markdown 笔记网站

### 问题（如有）

用户希望把 `00-收件箱/` 中的笔记放到浏览器里阅读，并支持新增和编辑；同时必须继续遵守知识库“仅 `00-收件箱/` 可写”的边界。

### 改动

- `00-收件箱/note-site/index.html` — 新增纯静态网站入口，包含目录、搜索、阅读、编辑、新建和保存界面；无需服务器，双击即可打开
- `00-收件箱/note-site/app.js` — 实现文件夹授权、Markdown 渲染、YAML 元信息、`[[双链]]`、全文搜索、新建、编辑与保存；目录模式写回原 `.md`，导入模式保存到 IndexedDB
- `00-收件箱/note-site/styles.css` — 新增响应式阅读界面，适配桌面与移动端，并支持系统深色模式
- `00-收件箱/note-site/package.json` — 新增构建与测试配置；依赖打包为 `app.bundle.js`，日常打开无需 Node.js 或联网
- `00-收件箱/note-site/tests/smoke.spec.js` — 新增浏览器冒烟测试，覆盖导入、搜索、双链、编辑保存、刷新恢复和新建笔记

### 注意事项

- 网站只连接用户选择的文件夹，不扫描整个知识库；默认使用路径为 `00-收件箱/`
- 直接写回磁盘使用 Chrome / Edge 的 File System Access API；其他浏览器使用导入模式，保存到浏览器缓存而非原文件
- Mermaid 图首次渲染需联网加载绘图库，离线时保留源码，不影响正文、搜索与编辑
- 测试过程中修复“新建笔记误覆盖当前选中笔记”的问题：新增 `state.isNew` 区分新建与编辑路径

### 验证

- `npm run build`：构建通过，产物 `app.bundle.js` 约 186 KB
- `npm test -- --workers=1 --reporter=line`：1 项浏览器测试通过，无页面脚本异常
- 浏览器阅读界面截图检查：目录、元信息与正文布局正常，无遮挡

## 2026-12-01 09:55 — GitHub 私有备份与加密在线快照

### 问题（如有）

用户希望将网站与笔记备份到 GitHub，并拥有访问码保护的在线阅读网站；在线笔记不能以明文暴露，同时继续遵守只上传网站与收件箱的范围。

### 改动

- `00-收件箱/note-site/app.js` — 新增在线模式：HTTP/HTTPS 环境加载 `notes.enc.json`，通过 PBKDF2-SHA256（210000 次）与 AES-256-GCM 在浏览器解密；在线模式禁用新建与编辑，本地模式功能不变
- `00-收件箱/note-site/index.html` — 新增访问码解锁界面；在线状态不显示或保存访问码
- `00-收件箱/note-site/styles.css` — 新增解锁界面样式
- `00-收件箱/note-site/scripts/build-online.mjs` — 新增加密快照构建脚本，从 `00-收件箱/` 收集 Markdown 与附件，随机生成 salt/iv，并只输出加密数据
- `00-收件箱/note-site/online/` — 新增在线部署产物：静态页面、脚本、样式和 `notes.enc.json`，不包含 Markdown 明文或访问码
- `00-收件箱/note-site/tests/smoke.spec.js` — 新增在线解密测试，覆盖错误访问码拒绝、正确访问码读取及只读状态

### 云端与验证

- GitHub 私有仓库：`chenguangzhai/local-notes-site`，默认分支 `main`
- 通过 `git subtree split --prefix=00-收件箱` 生成独立同步分支，未把其他笔记目录或完整知识库历史推送到云端
- 私有仓库保存网站源码与收件箱明文备份；公开部署目录仅保存加密快照
- `npm run build` 与 `npm test`：2 项浏览器测试全部通过
- 部署目录检索确认：不含访问码与已检查的笔记明文
- 访问码仅由用户持有，未写入仓库、日志或工作记忆；忘记后无法从加密快照恢复正文

### 部署结果

- 2026-12-01 10:04：加密在线版部署成功，平台验证可访问；正式链接由发布工具返回
- 部署目录：`00-收件箱/note-site/online/`；公开内容仅含静态网站与加密快照

## 2026-12-01 10:28 — 配置 GitHub Pages 静态发布

### 问题（如有）

用户希望仓库保持私有，由 GitHub Actions 将笔记生成静态网页发布，并在仓库中写入网站链接。

### 改动

- `00-收件箱/note-site/app.js` — 在线模式改为读取同源 `notes.json`，加载 Actions 生成的静态快照；保持只读，不再依赖私有仓库后端
- `00-收件箱/note-site/scripts/build-pages.mjs` — 新增 Pages 构建脚本，读取私有仓库根目录中带 `type`、`tags`、`created` 元信息的笔记，输出网站与 `notes.json`；排除结构说明文件，并添加 `noindex`
- `00-收件箱/.github/workflows/deploy-pages.yml` — 新增 Pages 工作流，推送 `main` 后自动构建并发布
- `00-收件箱/note-site/package.json` — 新增 `build:pages` 命令
- `00-收件箱/note-site/tests/smoke.spec.js` — 在线测试改为验证静态快照无需访问码、保持只读且不暴露 `.env`
- `00-收件箱/README.md` — 写入目标 Pages 地址、部署方式与“发布副本公开”的提醒

### 部署结果

- 用户确认将仓库改为公开，以使用当前套餐支持的 GitHub Pages
- `npm run build:pages` 成功生成 6 篇笔记的静态站点；`npm test` 两项测试全部通过
- GitHub Actions 工作流运行成功，Pages 已启用并发布
- 正式网址：https://chenguangzhai.github.io/local-notes-site/
- 线上 `notes.json` 验证为 6 篇笔记；Chrome 实测目录加载、表格渲染和只读状态正常，无页面脚本错误
- 仓库 `README.md` 已写入正式网址；仓库代码、笔记、Git 历史与 Pages 发布副本均公开
- 部署过程中 GitHub 令牌补充了 `workflow` 权限；未将令牌写入仓库或网站文件

## 2026-12-01 12:35 — 上传完整笔记库

### 改动

- 用户确认不删除任何仓库，将整个笔记库上传到 `chenguangzhai/local-notes-site`
- 重新上传 00 至 04 目录及根目录的全部 Markdown 正文，修复此前部分中文路径文件在云端为空的问题
- 同步最新的 `CHANGELOG.md`；保留现有网站源码与 GitHub Actions 工作流
- 经用户确认，从公开仓库移除 `.workbuddy/memory/2026-11-19.md` 与 `.trae/mcp.json` 两个非笔记文件，本地文件保留
- 清理上传过程中误入的 `note-site/node_modules/` 依赖文件

### 验证

- GitHub 仓库现有 41 篇 Markdown，空文件 0，`.workbuddy`、`.trae`、`node_modules` 路径均为 0
- 最新 Actions 发布成功；在线网站显示 7 篇根目录笔记（含“首页”），阅读功能正常

## 2026-12-01 17:41 — 在线网站递归发布全仓库笔记

### 问题（如有）

Pages 构建脚本只收录仓库根目录的 Markdown，导致 `01-项目/`、`03-资源/`、`04-归档/` 等子目录中的笔记无法在在线网站显示；同时 frontmatter 字段筛选会漏掉旧笔记或字段不完整的笔记。

### 改动

- `00-收件箱/note-site/scripts/build-pages.mjs::Pages 构建入口` — 移除根目录限制，递归读取 GitHub 仓库全部 `.md`；仅按文件名排除 `README.md`、`AGENTS.md`、`CHANGELOG.md`，不再要求完整 frontmatter
- `00-收件箱/note-site/tests/smoke.spec.js::Pages 静态快照测试` — 改为验证三个主要子目录均被发布、目录树可见、子目录笔记可打开，并不再写死笔记总数
- `00-收件箱/README.md::Pages 部署说明` — 同步全仓库递归发布规则与结构性文件排除范围

### 验证

- `npm run build:pages`：成功生成 38 篇笔记的静态快照
- `npm run build`：前端 bundle 构建通过
- `npm test -- --workers=1 --reporter=line`：2 项浏览器测试通过

## 2026-12-01 17:59 — 收件箱笔记真正归位并校验链接

### 问题（如有）

早期 subtree 上传把 `00-收件箱/` 的内容展开到 GitHub 仓库根目录，导致收件箱笔记与项目、资源目录平级；用户确认真正归位，避免后续新增笔记继续出现路径混乱。

### 改动

- GitHub 仓库根目录 7 篇笔记（`首页` 与 6 篇 C8T6/ZET6 OTA 笔记）→ `00-收件箱/`，文件名和正文不变；本地 `首页.md` 同步移入 `00-收件箱/`
- `00-收件箱/note-site/tests/smoke.spec.js::Pages 静态快照测试` — 新增 `00-收件箱/` 快照路径与目录树断言，防止回归
- `00-收件箱/README.md::在线网站` — 明确收件箱笔记存放于 `00-收件箱/`，与本地结构一致

### 链接处理

- 全库相关引用均为 `[[笔记名]]`，按文件名解析，移动不断链；在线页面自动生成 `#00-收件箱/笔记名.md` 形式的新路径
- 网站源码无硬编码根目录笔记路径；旧根目录 hash 链接不再适用，新链接以发布后的页面地址为准

### 验证

- 本地与 GitHub 的 7 篇笔记移动前内容哈希一致
- `npm run build:pages`、`npm run build`、2 项 Playwright 测试通过
- 线上 `notes.json` 验证 38 篇笔记，`00-收件箱/` 7 篇，结构性文件不发布

## 2026-12-01 18:07 — 在线只读模式隐藏无效操作按钮

### 问题（如有）

在线页面已经只读，但仍显示“GitHub Pages 自动发布 / 导入文件夹 / 阅读 / 编辑 / 新建笔记”等灰色禁用按钮，占据界面且造成可操作的错觉。

### 改动

- `00-收件箱/note-site/app.js::afterLoad` — 在线模式改为隐藏连接、导入、阅读、编辑和新建按钮，并隐藏整个侧栏操作区与工具栏操作区；本地目录与导入模式不受影响
- `00-收件箱/note-site/tests/smoke.spec.js::Pages 静态快照测试` — 断言所有只读模式无效控件及其容器均不可见，替代原先的禁用状态断言

### 验证

- `npm run build`、`npm run build:pages`、2 项 Playwright 测试通过
- GitHub Actions 发布后线上页面不再显示灰色操作按钮

## 2026-12-01 18:15 — 网站改为纯云端只读笔记库

### 问题（如有）

用户本地已用 Obsidian 编辑笔记，网站只需要云端远程阅读。此前前端虽在线隐藏了操作按钮，但源码仍保留文件夹授权、导入、编辑、保存和浏览器缓存等本地模式，属于无用复杂度。

### 改动

- `00-收件箱/note-site/app.js` — 重写为纯云端阅读器；移除本地目录扫描、文件夹授权、导入、IndexedDB、新建、编辑、保存、脏状态与本地恢复，只保留 `notes.json` 加载、目录、搜索、Markdown 渲染、`[[双链]]`、Mermaid 与错误重试
- `00-收件箱/note-site/index.html` — 标题与品牌改为“笔记库”；移除连接/导入、阅读/编辑、新建、编辑器、新建对话框和欢迎操作区；加入云端加载提示及“本地编辑请使用 Obsidian”说明
- `00-收件箱/note-site/styles.css` — 删除本地操作按钮、编辑器、对话框、旧欢迎页与解锁界面样式，保留阅读和响应式目录样式
- `00-收件箱/note-site/tests/smoke.spec.js` — 删除本地导入与编辑保存测试；改为验证云端目录、搜索、双链、只读状态，并断言本地编辑控件从未进入 DOM
- `00-收件箱/README.md` — 改为纯云端只读说明，明确本地编辑使用 Obsidian

### 验证

- `npm run build`、`npm run build:pages`、1 项 Playwright 测试通过
- 构建顺序固定为先 `npm run build` 再 `npm run build:pages`，避免 Pages 快照复制旧 bundle

## 2026-12-01 — 目录重构：五层 PARA → 四层（收件箱 / 工程 / 经验 / 归档）

### 问题（如有）

笔记几乎全是「一个工程一套记录」，五层 PARA 中「项目 vs 资源」的区分与实际用法脱节：8 篇 boot loader 参考笔记归属反复纠结；`02-领域/` 长期为空；跨工程复用的设计铁律与排错经验没有固定去处。

### 改动

- 目录移动（PowerShell `Move-Item -LiteralPath`，预检目标冲突后整体执行，不改任何文件名）：
  - `01-项目/` → `01-工程/`（Get_ready 6 篇随目录平移）
  - `03-资源/` 23 篇 → `01-工程/参考与驱动/`
  - `00-收件箱/` 6 篇 C8T6/ZET6 OTA 笔记 → `01-工程/参考与驱动/`
  - `00-收件箱/Boot Loader 演进与 OTA 全记录.md` → `02-经验/`（跨工程综述，经验区首篇）
  - `02-领域/` → `02-经验/`；`04-归档/` 2 篇 → `03-归档/`
- `AGENTS.md` — 读取范围与只读目录清单更新为 `01-工程/`、`02-经验/`、`03-归档/`；写入硬边界不变（AI 唯一可写区仍为 `00-收件箱/`）
- `00-收件箱/首页.md` — 目录约定表改为四层；当前状态与核心笔记的目录标注同步更新
- `00-收件箱/README.md` — Pages 发布目录清单同步为四层
- `.githooks/pre-commit` — 无需改动：白名单只放行 `00-收件箱/` 与结构性文件，新目录名不在白名单内，越界闸门语义不变

### 验证

- 全部移动仅改路径不改文件名，`[[笔记名]]` 按名字解析，双链不受影响
- `note-site/scripts/build-pages.mjs` 递归扫描全仓库 `.md`，无写死旧目录名；`.obsidian/app.json` 的新建笔记目录仍指向 `00-收件箱`，均无需改动
- 本次改动涉及收件箱之外，提交需 `VAULT_ALLOW_OUTSIDE=1 git commit -m "..."` 显式放行

## 2026-12-01 — Bootloader 专题独立成文件夹；网站源码移至仓库根

### 问题（如有）

8 篇 boot loader 笔记散在 `01-工程/参考与驱动/` 的 29 篇里，专题不突出；网站源码 `note-site/` 与发布工作流 `.github/` 藏在 `00-收件箱/` 内，与笔记混放。另发现：工作流原位置 `00-收件箱/.github/` 不被 GitHub Actions 识别（只认仓库根 `.github/workflows/`），云端发布实际从未生效。

### 改动

- 新建 `01-工程/Bootloader_OTA/`，8 篇 boot loader 笔记（分层模板 / ZET6 IAP / C8T6 五篇 / 上位机改造方向）从 `参考与驱动/` 移入；`参考与驱动/` 余 21 篇
- `00-收件箱/note-site/` → 仓库根 `note-site/`（含 node_modules、测试与构建脚本，整体平移）
- `00-收件箱/.github/` → 仓库根 `.github/`，发布工作流回到 Actions 可识别的位置
- `note-site/scripts/build-pages.mjs` — `repositoryRoot` 相对路径由 `../..` 改为 `..`（目录上移一层）
- `note-site/tests/smoke.spec.js` — 目录断言由旧五层名更新为四层新名（上一轮重构的遗留），面包屑断言改为 `01-工程/参考与驱动/` 路径
- `00-收件箱/首页.md`、`00-收件箱/README.md` — 目录约定、当前状态与网站路径说明同步

### 验证

- 移动不改文件名，双链全部有效；`Bootloader_OTA/` 8 篇、仓库根 `note-site/` 与 `.github/workflows/deploy-pages.yml` 均核验到位
- 新位置 `npm run build` 通过（esbuild 177.5kb）；`build:pages` 与 Playwright 冒烟需 GITHUB_TOKEN 与静态快照，留待推送后由 Actions 验证
- 本次改动涉及收件箱之外，提交需 `VAULT_ALLOW_OUTSIDE=1 git commit -m "..."` 显式放行

## 2026-12-01 18:54 — 同步四层目录重构并排除本地客户端数据

### 问题（如有）

用户确认按当前目录结构上传全部笔记，旧目录仅保留在 Git 历史中；本地 WorkBuddy 记忆与应用元数据不应进入公开仓库。

### 改动

- `.gitignore` — 排除 `.workbuddy/` 与 `.wbapp_*.genie`，本地文件保留但不再纳入版本控制
- Git 索引 — 移除此前已跟踪的 `.workbuddy/memory/2026-11-19.md`，仅停止跟踪，不删除本地文件
- 全库 — 同步 `01-工程/`、`02-经验/`、`03-归档/` 与网站源码到当前布局；推送 `main` 后由 Actions 验证 Pages 发布

### 注意事项

- 本次为用户明确授权的整库同步，提交使用 `VAULT_ALLOW_OUTSIDE=1` 放行收件箱之外的改动
- 仓库与 Pages 发布副本仍为公开状态，所有已上传笔记可被访问者阅读和保存
- 同步检查发现 `.trae/mcp.json` 仍被旧提交跟踪；沿用客户端配置不上公开仓库的惯例，加入 `.gitignore` 并仅从索引移除，本地文件保留
