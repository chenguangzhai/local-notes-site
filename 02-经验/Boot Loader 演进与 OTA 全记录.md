---
type: 参考
tags:
  - STM32
  - Bootloader
  - IAP
  - OTA
  - CAN
  - W25Q64
  - 整合笔记
created: 2026-12-01
---

# Boot Loader 演进与 OTA 全记录

> 本笔记整合库内 8 篇 boot loader 相关笔记，按演进线重排并去重；**原笔记全部保留不动**，各章注明来源，文末双链回链。通用设计铁律集中在 §6，跨代重复内容只在首次出现处展开。

## 1. 演进总览

三代工程在同一条演进线上：分层骨架 → 串口 IAP 完成态 → CAN 两级 OTA + 回滚。

| 代际 | 工程 | 升级通道 | 落盘方式 | 回滚能力 | 验证状态 |
|---|---|---|---|---|---|
| 起点 | C8T6 `Boot_Loader/`（分层模板） | 未实现 | — | — | 仅分层结构练习，boot 主循环只有 `Led_Fan()` |
| 第一代 | ZET6 `Boot_Loader/` | 串口（Python 上位机 + SWD 复位） | 直接写片内 Flash，攒 2KB 页 | 无 | 2026-11-20 真机跑通全自动 OTA |
| 第二代 | C8T6 `Boot_Loader_c8t6/` | CAN 125k（ZET6 上位机板） | 先片外 W25Q64，Boot 再搬运进片内 | 标志状态机 + 备份回滚（崩溃自动 / KEY2 人工） | 全链路实机验证，22444B / 4489 帧零丢帧 |

演进主线：**通道**从串口换 CAN；**落盘**从「直接写片内」改为「下载与执行分离」；**可靠性**新增标志状态机 + 备份回滚。BSP 分层与节拍抽象（`board.c`）三代同源。

阅读地图：§2 起点 → §3 第一代 → §4 第二代（总览 / Boot / CAN 会话 / W25Q 落盘 / 标志与回滚）→ §5 上位机与改造方向 → §6 跨代通用铁律 → §7 来源。

## 2. 起点：Boot_Loader 分层模板（C8T6）

> 来源：[[Boot_Loader 分层模板]] · 工程路径 `HAL/STM32F103C8T6/Boot_Loader/`

名为 Bootloader，实际是**分层工程结构练习**——内含 `Boot_Loader/` 与 `Recieve/` 两个工程，都采用 `Application(App/BSP/Middle)` 三层目录，IAP 跳转/Flash 升级逻辑**尚未实现**（boot 侧主循环只有 `Led_Fan()`）。

### 真正有价值的：`Application/BSP/board.c`

- **DWT 周期计数器微秒延时**：`CoreDebug->DEMCR |= TRCENA` 后使能 `DWT->CYCCNT`，不占定时器不占引脚；无符号减法比较，CYCCNT 回绕（约 59s @72MHz）不死循环
- `Board_Millis()` 节拍抽象：现用 HAL SysTick，注释明确「换节拍源只改这一个函数」，并提醒调用方用差值法判断（49.7 天回绕）

### 值得留意的点

- 想做真正的串口 IAP，这份代码帮不上，但 board.c 的 DWT 延时和分层目录约定可直接搬进新工程
- 比 [[template_c8t6 起步模板]] 更早的分层尝试；后续模板已吸收 BSP 思路
- ZET6 版（§3）是同一套分层骨架上真正实现了 IAP 跳转与串口升级的完成态

## 3. 第一代：ZET6 串口 IAP 升级系统

> 来源：[[ZET6 Boot_Loader IAP 升级系统]] · 工程路径 `HAL/STM32F103ZET6/Boot_Loader/`

**完整实现的串口 IAP/OTA 系统**，含四个子目录：`Boot_Loader/`（bootloader 本体）、`Application/`（App 模板）、`Tools/SerialAssist/`（工程专用上位机，Python）、`参考/`（Recieve 参考工程 + 原理图）。这是 §2 分层模板（C8T6 版只练分层结构、IAP 未实现）的完成态。2026-11-20 真机跑通**全自动 OTA**：选 bin → SWD 复位 → 分块发送 → 落盘对账 → 复位跳新固件，全程不碰板子。

### Flash 分区（F103xE 大容量，页 = 2KB）

- `0x08000000 ~ 0x08007FFF`：bootloader 32KB
- `0x08008000 ~ 0x0807FFFF`：App 480KB（`APP_ADDR`）
- 分区只在 `flash_app.h` 的宏里定义，改分区只改一处（但全工程要五处同步，见本节末）

### Bootloader 流程（`Boot_Loader/Core/Src/main.c`）

1. `PrintResetCause()`：读 RCC->CSR 打印复位来源（POR/PIN/SFT/IWDG…）并清标志——用来区分「按键抖动多次复位」和「固件循环重启」
2. App 有效（`Boot_Loader_AppValid`）时开 **OTA 等待窗口**（`OTA_WAIT_MS`）：窗口内收到串口数据 → 留下升级；无数据 → 跳转 App。App 无效（空片）则无限等待固件
3. 升级循环：`Uart_Read` → `Ota_Feed`（攒满 2KB 自动擦一页写一页）；2 秒无新数据（`OTA_IDLE_FLUSH_MS`）→ `Ota_Flush` 写出不足一页的尾巴，否则「固件总是少最后一段」

### 关键模块

- **`Boot_Loader.c`**：
  - App 有效性 = 读两个 32 位字：初始 SP 必须落在 SRAM 区（`0x200xxxxx`）、复位向量必须在 Flash 区且带 Thumb 位；空白 Flash 全 0xFF 天然过不了（三判据详表见 §4.2）
  - `JumpToApp` 七步清理（注释逐条解释了少一步的症状）：关总中断 → 停 SysTick → NVIC ICER/ICPR 全清 → `HAL_UART_AbortReceive` 停 DMA → 提前设 VTOR → `__set_MSP` 换栈 → 开中断跳转（逐步图解见 §4.2，C8T6 版多一步 SPI DeInit）
- **`ota_app`**：只管「攒页 + 落盘」，`Ota_Init/Feed/Flush` 三件套；写失败会**锁死**（不再碰 Flash，防止反复擦写耗光寿命），须重新 `Ota_Init`
- **`flash_app`**：最简擦/写（先擦后写、页首对齐、半字写入、奇数长度补 0xFF），明确警告别擦 0x08000000 起的 32KB boot 区

### Application 子工程（App 模板）

- **向量表重定位 `SCB->VTOR = APP_ADDR` 放在 `HAL_Init()` 之前**——注释说明：HAL_Init 开 SysTick 时若 VTOR 还指着 0x08000000，SysTick 会跑进 boot 的向量表
- 含 W25Q128 自检（SPI2、片选 PB12、JEDEC ID 0xEF4018、擦扇区 0 写读回验），为外部 Flash 暂存固件留的 BSP

### Tools/SerialAssist 专用上位机（替代 SSCOM）

Python tkinter + pyserial，专治通用串口助手做不了 OTA 的痛点：

- **复位必须走 SWD，不是 DTR**——本机 COM 口是 DAP-Link（`VID_1FC9`，`interface: cmsis-dap`）的 CDC 虚拟串口，DTR/RTS 不接 NRST，脉冲是空操作。改调 EIDE 自带 OpenOCD：`-f interface/cmsis-dap.cfg -f target/stm32f1x.cfg -c "init; reset run; shutdown"`，约 0.44s 一次干净单脉冲（日志只出一组 `[rst] PIN/SFT`，按键抖动会出 2~3 组）
- **发完不能立刻复位**：不足一页的 tail 要等 boot 的空闲超时（约 3.5s）才落盘，提前复位 `sum` 停在页边界（14336 ≠ 14868）。正确做法是轮询已落盘字节数 == 文件大小再复位
- 解析 `[ota] page/tail ... sum: N` 还原真实进度，文件大小 vs `sum` 自动对账；日志按 `[boot]/[ota]/[rst]/ok/FAIL` 着色
- 固件分块发送（实测稳定组合：块 256B + 延时 1ms）；丢数据报 `✗ 少 N B` 时把延时调到 2ms
- 配套决策：固件串口日志改**纯 ASCII**（源码 UTF-8 汉字 3 字节被 SSCOM 按 GBK 2 字节拆 → `寮曡剼` 乱码，注释保留中文不受影响）
- PyInstaller 打包 exe 的两个坑：`--hidden-import serial.tools.list_ports_windows` 漏了则端口列表永远为空且不报错；onefile 下 `__file__` 指向临时目录，配置路径必须用 `sys.executable` 所在目录，否则每次关窗配置丢失

### 值得留意的点

- 全部设计决策写在源码注释里（为什么攒满页再写：擦 20~40ms vs 写 1~2ms，每 256B 就擦一次会慢 8 倍且寿命砍 1/8）
- `board.c` 的 `Board_Millis` / `Timer_Timeout` 与 C8T6 版分层模板（§2）同源（BSP 分层 + 节拍抽象）
- OTA 完成后 boot 停在循环里等复位，不做自动跳转/软复位——目前由上位机补一次 SWD 复位；彻底做法是 boot 侧实现「收完 → 校验 → 主动跳转」
- 分区改动要**五处同步**（16K→32K 时的清单）：boot 链接脚本、`flash_app.h::BOOT_SIZE`、App 链接脚本、App `main.c::APP_ADDR`（必须与 ORIGIN 一致否则一进中断即 HardFault）、`.eide/eide.yml` 的 `baseAddr`（漏改按 bin 烧录会写错地址）；烧录顺序必须先 boot 后 App
- 真机验证时间线（14,868 B）：5.5s 落盘一致 → 6.0s 升级完成 → 9.1s `[boot] jump to app` + W25Q 五项全过——第一次证明写进去的固件真的能启动

## 4. 第二代：C8T6 CAN 两级 OTA

### 4.1 总览：三角色与端到端链路

> 来源：[[C8T6 BootLoader OTA 总览]] · 工程路径 `HAL/STM32F103C8T6/Boot_Loader_c8t6/`

STM32F103C8T6 的**两级 OTA 完整方案**——上位机经 CAN 下发固件，下位机先落盘外部 W25Q64，Boot 再搬运进片内 Flash，支持失败自动回滚与人工回滚。全链路已实机验证通过（握手、去重、分帧下发、落盘、搬运、确认、KEY2 回滚、崩溃自动回滚），端到端 22444B / 4489 帧零丢帧，CRC 在 reply / W25Q / 搬运后 / 源 bin 四处一致（`0x895B7C68`）。

这是第一代 ZET6 串口 IAP（§3）之后的第二代：通道换 CAN，落盘从「直接写片内」改为「先片外、后搬运」，新增标志状态机 + 备份回滚。与只练分层的起点（§2）在同一演进线上。

#### 三个角色

| 角色 | 工程 | 地址 | 职责 |
|---|---|---|---|
| **Boot** | `Recieve/` | `0x08000000`，20KB | 上电查标志 → 搬运/回滚 → 跳 App；纯 UART 救砖通道兜底 |
| **App** | `APP/` | `0x08005000`，44KB | KEY1 发起查询、去重、CAN 分帧收 bin 写 W25Q、KEY2 人工回滚、启动时确认+备份 |
| **上位机** | `host_computer_ZET6/` | 独立板 `0x08000000` | 串口收 bin 进槽 A → CAN 应答查询 → 从槽 A 分帧发送 |

Boot 与 App 的职责分界一句话：**App 只写片外（W25Q），片内 Flash 只有 Boot 摆弄**。App 链接在 `0x08005000`，自己擦写自己所在的 bank 必 HardFault——这是架构约束，不是习惯。

#### 端到端升级时序

```mermaid
sequenceDiagram
    participant U as 用户
    participant A as App (C8T6)
    participant Z as 上位机 (ZET6)
    participant B as Boot (下次上电)

    U->>A: 按 KEY1 (PA0)
    A->>Z: 0x10 QUERY (0x581)
    Z->>Z: 查槽 A 头是否完整
    Z-->>A: 0x11 REPLY (0x601): YES + len + crc32
    A->>A: Crc32_Flash(0x08005000, len) 去重
    Note over A: crc 一致 → 「已是当前固件」跳过下载
    A->>Z: 0x12 UPDATE_REQ (回显 len + crc)
    loop 每 16 帧一块 = 80B
        Z-->>A: 0x13 DATA ×16 (5B 数据/帧)
        A->>A: OtaW25q_Feed(80B) 擦写发生在回 ACK 之前
        A->>Z: 0x14 ACK (seq = 本块最后一帧)
    end
    A->>A: Finish：补尾扇区 + 回读逐字节比对 + 算 CRC + 写标志 PENDING
    A->>A: 复位
    B->>B: 读 PENDING → W25Q 0x100000 搬进片内 → CRC 校验 → 标志改 APPLIED
    B->>A: AppValid 通过 → 跳转 0x08005000
    A->>A: 标志是 APPLIED → 备份自身到 0x200000 → 擦标志（确认）
```

#### 数据流全景

```mermaid
flowchart LR
    subgraph ZET6["上位机 ZET6（独立板）"]
        RX["串口收 bin"] --> SLOT["W25Q 槽 A<br/>头 0x000000 / 数据 0x001000"]
    end
    SLOT -->|"CAN 0x13 分帧<br/>5B/帧 · 16帧/块ACK"| SESS
    subgraph C8T6["下位机 C8T6"]
        SESS["App 会话层<br/>去重 / 攒块 / ACK"] --> FW["W25Q 新固件区 0x100000"]
        FW --> FLAG["标志 PENDING<br/>W25Q 0x000000"]
        FLAG --> APPLY["Boot 搬运 + 校验"]
        APPLY --> IAP["片内 App 区 0x08005000"]
        IAP --> CONF["App 启动确认"]
        CONF --> BAK["备份区 0x200000<br/>最近一次确认过的固件"]
        BAK -.->|"崩溃/KEY2 回滚"| APPLY
    end
```

#### 分区布局（两块板各自的 W25Q，别混）

**片内 Flash（C8T6，64KB）**

| 区域 | 地址 | 大小 |
|---|---|---|
| Boot（`Recieve` 固件） | `0x08000000` | 20KB（`.ld` 限死） |
| App | `0x08005000` | 44KB（`APP_MAX` 上限） |

**W25Q64 @ C8T6 下位机（8MB）**

| 区域 | 地址 | 用途 |
|---|---|---|
| 更新标志 | `0x000000` | 4KB 独占扇区，20B `OtaUpdateFlag_t` |
| 新固件区 | `0x100000` ~ `0x1FFFFF` | 1MB，CAN 收到的 bin 落这里 |
| 备份区 | `0x200000`（头） / `0x201000`（数据） | 最近一次确认过的固件，回滚源 |
| 其余 | `0x300000` ~ | 闲置 |

**W25Q64 @ ZET6 上位机（8MB）**

| 区域 | 地址 | 用途 |
|---|---|---|
| 槽 A 头 | `0x000000` | 长度 + CRC32，**收齐校验后最后写** |
| 槽 A 数据 | `0x001000` 起，520192B | 串口收进来的待下发 bin |
| 槽 B | `0x080000` 起 | 预留双槽（头 4KB + 数据 508KB） |

两个板的地址空间是**两颗独立芯片**，`0x000000` 上放的东西不同（C8T6 是更新标志，ZET6 是槽 A 头）；工程文档附录把两张表合并过，回看时注意区分。

#### 异常分支（这套设计的真正价值）

- **App 在确认前崩溃**（掉电、跑飞、HardFault）：标志停在 `APPLIED`，下次开机 Boot 从备份区恢复旧固件。实机测过：装入 23128B 测试固件故意 HardFault → 自动恢复 22444B 正式版。
- **搬运失败**：标志保持 `PENDING`，下次上电重试，不跳半截固件。
- **KEY2(PA1) 人工回滚**：写 `APPLIED` 标志后复位，走 Boot 同一条恢复链路。注意语义：备份 = 「最近一次确认过的固件」，刚升级完按 KEY2 只是重搬同一份，**不能退回上一版**。
- **下载中断电**：固件区写坏了也只影响 W25Q 上的候选固件，片内正在跑的系统毫发无损——「下载与执行分离」是架构级安全。
- **无看门狗**：崩溃后仍需人工复位，Boot 在下次开机时才回滚。

#### 关键设计点

1. **两级搬运**：下载只碰片外，搬运在 Boot 里做完+校验才置 `APPLIED`——App 永远不会在自己运行时擦写自己。
2. **标志状态机**（`PENDING → APPLIED → 擦除`）是 Boot/App 的交接文书，详见 §4.5。
3. **块级 ACK 流控**（16 帧 × 5B = 80B/块）：块间静默窗正好容纳 W25Q 扇区擦写（最坏 400ms），FIFO 不会溢出，详见 §4.3。
4. **去重在下位机**：REPLY 带 len+crc，与片内比对一致就整场跳过，不碰 W25Q。
5. **CAN 配置**：125 kbit/s，PSC=16 / BS1=15TQ / BS2=2TQ，采样点 88.9%。改速率须三处同步（`.ioc` / `can.c` / `can_drv.h`，两侧都改）。

#### 硬件接线（下位机板）

| 外设 | 引脚 |
|---|---|
| W25Q64 | SPI1（PA5/PA6/PA7）+ PB0(CS) |
| CAN | PB8/PB9，收发器 STB(PB7) 必须拉低 |
| KEY1 / KEY2 | PA0 / PA1，按下保持低电平 |
| 串口 | 日志口 115200 |

### 4.2 Boot：上电决策、跳转与救砖

> 来源：[[C8T6 Boot 启动与跳转]] · 工程路径 `Boot_Loader_c8t6/Recieve`

Boot（`Recieve/` 工程，`0x08000000`，20KB）是整套 OTA 的执行者：上电先查更新标志决定搬不搬运，再决定跳不跳 App，全程留一条串口救砖通道。主链路在 `Boot_Loader.c` 的 `Boot_Loader_BootWindow()`，与第一代 ZET6（§3）的 Boot 同源，但多了「查标志→搬运」一段。

#### 上电决策树

```mermaid
flowchart TD
    A["上电: HAL_Init / 时钟 / GPIO / DMA / USART1 / SPI1"] --> B["Uart_Init() → Boot_Loader_Init()<br/>绑定 W25Q (SPI1+PB0), Ota_Init(0x08005000)"]
    B --> C{"OtaApply_CheckAndApply<br/>读 W25Q 标志"}
    C -->|"空片 EMPTY"| D{"AppValid(0x08005000)?"}
    C -->|"PENDING"| P["ApplyPending:<br/>W25Q 0x100000 → 片内, CRC 校验<br/>成功 → 标志改 APPLIED"]
    C -->|"APPLIED"| R["ApplyRollback:<br/>校验备份头+数据 CRC<br/>备份 0x201000 → 片内, 擦标志"]
    C -->|"BAD / 读失败"| E["打日志跳过搬运<br/>标 bad 不搬运, 不乱来"]
    P --> D
    R --> D
    E --> D
    D -->|"无效: 空片/向量表错"| F["停在 OTA: 等串口收 bin<br/>(return 1, 进主循环)"]
    D -->|"有效"| G{"3 秒窗口内<br/>串口有数据?"}
    G -->|"有"| H["进 OTA: 首包已喂 Ota_Feed<br/>主循环继续收 bin"]
    G -->|"没有"| I["Boot_Loader_JumpToApp(0x08005000)<br/>不返回"]
    I -.->|"向量表无效(理论不到)"| F
```

设计动机（源码注释原话的要点）：

- **为什么要有 3 秒窗口**（`OTA_WAIT_MS`）：无条件跳的话，App 写坏或跑飞后 Boot 再也醒不过来，只能拿 ST-Link 救。调大开机慢但从容，调小开机快但要手快。
- **为什么先查标志再判 App**：没有标志（`OTA_APPLY_NOFLAG`）就完全不碰 W25Q 和片内 Flash，省一次全量搬运——早期版本每次上电都从 W25Q 搬 16KB 的浪费就是这么修掉的。
- **搬运失败不堵死**：`apply failed` 只打日志，继续走窗口/跳转，让 `AppValid` 决定去留；连向量表都坏了就停在 OTA 等串口重传。

#### AppValid：什么算「看起来能跑」

只读 app 首两个 32 位字，不执行代码，对空白区也安全（`Boot_Loader_AppValid()`）：

| 判据 | 条件 | 拦住什么 |
|---|---|---|
| 初始 SP | `(sp & 0xFFFE0000) == 0x20000000` | SP 必须落在 SRAM |
| 复位向量 | `(rv & 0xFF000000) == 0x08000000` | 入口必须在 Flash |
| Thumb 位 | `rv & 1 == 1` | 缺 Thumb 位跳过去直接 HardFault |

全 0xFF 空片天然过不了——三个条件任一不满足就留在 OTA 等下载。（第一代 ZET6 用同一套判据，见 §3。）

#### JumpToApp：跳转前的七步清理

```mermaid
flowchart TD
    S["读 sp = [app_addr]<br/>rv = [app_addr+4]"] --> N1["1. __disable_irq 关总中断"]
    N1 --> N2["2. 停 SysTick: CTRL/LOAD/VAR 全清<br/>不清则 App 第一次 HAL_Delay 立刻超时"]
    N2 --> N3["3. NVIC: ICER[0] + ICPR[0] 全 1<br/>只关 SysTick 不够, USART1/DMA 还挂着"]
    N3 --> N4["4. HAL_UART_AbortReceive(huart1)<br/>停串口 DMA, 否则它继续往环缓冲灌数据"]
    N4 --> N5["4b. HAL_SPI_DeInit(hspi1)<br/>不 DeInit 就跳, App 重配 SPI 时在活的外设上改状态<br/>最坏第一次读 W25Q ID 就错, 像驱动坏了"]
    N5 --> N6["5. SCB->VTOR = app_addr<br/>App 的 SystemInit 不设 VTOR, 全靠这一句<br/>否则 App 中断全跑进 Boot 向量表"]
    N6 --> N7["6. __set_MSP(sp)<br/>这步之后不能再调用任何函数"]
    N7 --> N8["7. __enable_irq → entry()<br/>不开中断 App 的 SysTick 挂着, HAL_Delay 死等"]
    N8 --> E["while(1) 兜底<br/>(理论到不了)"]
```

核心洞见：**CPU 只是把 PC 指过去，Boot 留下的东西全都还在**——SysTick 还在数、DMA 脱离 CPU 独立搬运、VTOR 还指着 Boot、MSP 还是 Boot 的栈。少清一项，症状都是「跳过去能跑几秒然后莫名其妙死」。这是第一代 ZET6（§3）里同一套七步的 SPI1 版（参考工程是 SPI2，本板 W25Q64 挂 SPI1，DeInit 对象不同）。

#### 串口救砖通道（Boot 的 OTA 落盘）

App 无效或窗口期收到串口数据时，Boot 停在主循环收 bin，落盘走 `ota_app.c`（**写片内** Flash，与 App 侧写 W25Q 的 `ota_w25q` 是两套，对比见 §4.4）：

```mermaid
flowchart TD
    A["Boot_Loader_Getlen()<br/>Uart_Read 取 ≤512B"] --> B{"有数据?"}
    B -->|"有"| C["Ota_Feed: 攒进 s_page 1KB 页缓冲"]
    B -->|"无"| D{"页里有尾巴<br/>且距上次收数 >2s?"}
    D -->|"是"| E["Ota_Flush 写出尾页<br/>地址照样前进一整页"]
    D -->|"否"| F["返回 0"]
    C --> G{"s_fill 满 1KB?"}
    G -->|"是"| H["Ota_PushPage:<br/>Flash_ErasePage(页首) → Flash_Write<br/>越界(>FLASH_END)报 FULL 停下"]
    G -->|"否"| F
    H --> F
```

要点：

- **攒满一页才写**：擦一页 20~40ms、写才 1~2ms；每 256B 就擦一次会慢 8 倍、寿命砍到 1/8。
- **失败锁死**：`s_err` 非 0 后所有写入直接拒绝，直到重新 `Ota_Init`——写坏了还继续擦只会耗光 Flash 寿命（1 万次/页）。
- **不等 `Uart_FrameReady`**：OTA 是裸字节流，IDLE 单发信号会漏。
- 救砖路径**不写更新标志**（那套尾部记录/CRC 被裁掉了），bin 落进片内后靠 `AppValid` 放行——最短闭环只验证「能不能写进去」。

#### 片内 Flash 三条硬件铁律

1. 写前必须先擦（Flash 只能 1→0，变回 1 只能整页擦）。
2. 擦除最小单位 = 1KB 页（C8T6 中容量），必须给页首地址。（ZET6 大容量 F103xE 是 2KB 页，见 §3。）
3. 写按半字 = 2 字节，地址必须偶数；奇数长度补 0xFF 凑半字。

擦写期间 F1 单 bank 停 CPU 取指（20~40ms/页），但 UART DMA 仍在收——1KB 环缓冲在 115200 下约扛 460 字节，主机一口气灌 44KB 仍可能溢出，所以要分包慢发。

### 4.3 App：CAN 升级会话

> 来源：[[C8T6 App CAN 升级会话]] · 工程路径 `Boot_Loader_c8t6/APP`

App（`APP/` 工程）的 CAN 会话层负责升级的「下载段」：KEY1 发起查询、去重、分帧收数据落盘 W25Q、写标志、KEY2 人工回滚。代码集中在 `APP/Core/Src/main.c`，协议定义、块级流控、状态机都是在这里手写的（原设计的 ISO-TP/UDS 被砍成五种 opcode 的极简帧，差异见工程方案文档 §14.6）。

#### CAN 配置与 ID

| 项 | 值 |
|---|---|
| 速率 | **125 kbit/s**（PSC=16，BS1=15TQ，BS2=2TQ，SJW=1TQ，采样点 88.9%） |
| ID 方向 | `0x601` = 上位机→下位机，`0x581` = 下位机→上位机（UDS 惯例 `0x600/0x580 + node_id`） |
| 过滤器 | C8T6 只放行 `0x601`（精确匹配） |
| 引脚 | PB8/PB9，收发器 STB(**PB7**) 必须拉低 |

注意**发起方反转**：QUERY 是下位机在 `0x581` 上先发的，但方向约定没变——消息类型靠帧内 opcode 区分，两侧过滤器一行不用改。改速率必须三处同步：`.ioc` 的 `CAN.Prescaler` + `can.c` + `can_drv.h` 的 `CANDRV_EXPECT_BAUD`（少一处 `CanDrv_Init()` 返回 -6）。

#### 帧格式（全部 8 字节标准帧）

| opcode | 名称 | 方向 | 载荷 |
|---|---|---|---|
| `0x10` | QUERY | C8T6→ZET6 | `B1`=版本，`B2~B7` 保留 |
| `0x11` | REPLY | ZET6→C8T6 | `B1`=有/无(1/0)，`B2B3`=len(uint16 LE)，`B4~B7`=crc32(LE) |
| `0x12` | UPDATE_REQ | C8T6→ZET6 | 回显 len + crc（上位机校验一致才发，防槽 A 被中途覆盖发错版本） |
| `0x13` | DATA | ZET6→C8T6 | `B1B2`=seq(uint16 LE)，`B3~B7`=**5B 数据** |
| `0x14` | ACK | C8T6→ZET6 | `B1B2`=已收最后一帧 seq，`B3`=0 正常/非 0 中止 |

为什么每帧只装 5 字节：CAN 上限 8 字节，B0 给 opcode、B1B2 给 seq，剩下恰好 5B。分帧数 = `ceil(len/5)`（22444B → 4489 帧）。

#### 会话状态机（三态）

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> WAIT_REPLY: KEY1 按下, 0x10 QUERY 发送成功
    WAIT_REPLY --> IDLE: 0x11 REPLY=无 / 长度非法 / 去重命中<br/>/ 发 0x12 失败
    WAIT_REPLY --> RECEIVING: REPLY=YES 且不去重<br/>0x12 UPDATE_REQ 发出, 重置 OtaW25q
    RECEIVING --> IDLE: 收齐 → Finish → 写 PENDING<br/>ACK(末帧seq, err=0)
    RECEIVING --> IDLE: seq 跳变 / 写入失败 → ACK(err=1) 中止
    RECEIVING --> IDLE: 1.5s 收包超时 (上位机掉线)
    note right of IDLE
        串口喂数照常
        KEY1/KEY2 可用
    end note
    note right of RECEIVING
        屏蔽串口→W25Q 喂数
        KEY2 不响应
    end note
```

#### DATA 帧处理：块级 ACK 流控

```mermaid
flowchart TD
    A["CanDrv_RxPop 取一帧 (队列深8)"] --> B{"opcode=0x13 且 RECEIVING?"}
    B -->|"No"| Z["忽略"]
    B -->|"Yes"| C{"seq == 期望?"}
    C -->|"跳变/丢帧"| D["ACK(err=1) 让上位机立刻停<br/>不重传, 回 IDLE, 不把错数据写 Flash"]
    C -->|"Yes"| E["载荷 5B 拷进块缓冲<br/>expect_seq++, block_cnt++"]
    E --> F{"收齐? expect_seq >= 总帧数"}
    F -->|"Yes(优先)"| G["尾块按 s_ota_fed 裁剪后 Feed<br/>Boot_Loader_Finish → PENDING<br/>ACK(seq=expect_seq-1, err=Finish结果)"]
    F -->|"No"| H{"块满 16 帧?"}
    H -->|"Yes"| I["OtaW25q_Feed(80B) —— 擦写发生在<br/>此刻, 上位机正停着等 ACK, 总线静默<br/>然后 ACK(seq=expect_seq-1)"]
    H -->|"No"| J["等下一帧"]
```

设计要点，每条都是踩过或预判过的坑：

- **攒满一块（16 帧 = 80B）才 Feed**：`OtaW25q_Feed` 攒满 4KB 扇区会在内部擦写（最坏 400ms）。若每帧直接 Feed，擦写落在块中间时上位机还在连发，8 级接收队列必溢出。攒成一块再写，擦写天然落在「块间 ACK 静默窗」里——ZET6 等 ACK 超时 1.5s 就是为这 400ms 留的。
- **收齐与块满互斥，收齐优先**：最后一帧可能同时凑满 16 帧且收齐，两个分支各回一次 ACK 会被上位机误判。收齐的 ACK 放在 `Finish` **之后**，它才真正代表「落盘+校验+写标志全成功」。
- **ACK 的 seq 必须是 `expect_seq - 1`**（最后一帧的序号）。填成 expect_seq（帧数）会被上位机判成「上一块的迟到 ACK」而中止。
- **末帧裁剪用 `s_ota_fed`（已 Feed 字节数）算剩余，不能用 `OtaW25q_Total()`**：后者只统计已落盘整扇区，扇区内攒着的尾巴不算，会多算几百字节，把末帧的补 0 字节当真数据写进固件、CRC 必然对不上。
- **RECEIVING 期间只屏蔽「串口→W25Q 喂数」一条路**，日志 TX 照常；两路同时喂会交错写坏固件区。

#### 去重：不下载已经有的

收到 `0x11 REPLY(YES)` 后，先 `Crc32_Flash(0x08005000, len)` 与 REPLY 的 crc 比对（片内 XIP 直接解引用；W25Q 那种 SPI 外挂才不能这么读）。一致 → 打「已是当前固件，跳过下载」，整场结束，W25Q 一个字节都不碰。长度闸门：0 或 >44KB（`OTA_CAN_APP_MAX=45056`）直接拒收，防 CRC 越界读。

#### 按键：防抖 + 边沿锁存

KEY1(PA0)/KEY2(PA1) 浮空输入、按下为低。为什么不直接读电平：机械抖动几毫秒内反复跳变会发一串查询帧；按住不放电平持续为低，靠 `s_key*_fired` 锁存保证只触发一次，松开（电平变化）才解锁。稳定 50ms 才确认。下载中（RECEIVING）两个键都不响应，防状态机被打断。

KEY2 语义与实现见 §4.5——写 `APPLIED` 标志后复位，不在 App 里直接搬。（双 C8T6 改造中自锁开关会破坏这套边沿假设，见 §5。）

#### 实机数据

| 项 | 结果 |
|---|---|
| 端到端 | 22444B / crc `0x895B7C68` / 4489 帧，零丢帧 |
| 字节自洽 | `20480 + 1964 = 22444`（末帧裁剪生效） |
| 去重 | reply YES → 跳过下载，不碰 W25Q |
| 物理层 | 125k 飞线 `ESR=0x00000000`，TEC/REC/LEC 全 0 |

物理层排错经验（血泪版）：「对端报 tx OK + 本端一帧收」并不矛盾——CRC 过就会发 ACK，但自己驱动显性时读不回 RXD 会把整帧丢掉（`LEC=5` 几乎总指向收发器回读路径，本项目根因是坏的 VP230 模块）。飞线 125k 对边沿敏感，出现 `LEC≠0`/REC 上涨就回退 25k（PSC=80）。更多物理层经验见 §5。

驱动层：`can_drv.c/.h`（CubeMX 管位时序与模式，驱动只做过滤器/收发/读回校验/自测）。

### 4.4 W25Q 落盘与校验

> 来源：[[C8T6 W25Q 落盘与校验]] · 工程路径 `Boot_Loader_c8t6/APP/Application/BSP`

W25Q64 是两级 OTA 的中转站：CAN 收到的固件先落这里，Boot 再从这里搬进片内。它同时服务两个完全不同的写入场景——App 侧 `ota_w25q` 攒 **4KB 扇区**写片外新固件区，Boot 侧 `ota_app` 攒 **1KB 页**写片内 App 区。颗粒度差 4 倍是硬件决定的，也是两套落盘模块必须分开的原因。

#### 硬件与驱动要点（w25q.c）

| 项 | 值 |
|---|---|
| 接线 | SPI1（PA5/PA6/PA7）+ **PB0(CS)**；ZET6 板是 PA4(CS)，别抄混 |
| JEDEC ID | `0xEF4017`（W25Q64，8MB）；全 00 = MISO 被拉低/接线错，全 FF = 芯片没响应 |
| 擦除单位 | 4KB 扇区，典型 45ms、最坏 400ms |
| 写单位 | 256B 页，`W25q_Write` 内部自动切页 |
| SPI 时钟 | 9MHz（SPI1 挂 APB2 72MHz 分频 8） |

驱动绑定由 `W25q_Init(&hspi1, CS_Port, CS_Pin)` 显式完成，不依赖自检副作用。跳转 App 前必须 `HAL_SPI_DeInit`（见 §4.2）。

#### App 侧落盘：ota_w25q（写片外 0x100000）

```mermaid
flowchart TD
    A["OtaW25q_Feed(buf, len)"] --> B["拷进 s_sector 4KB 静态缓冲"]
    B --> C{"s_sector 满 4KB?"}
    C -->|"No"| D["返回 OK, 等更多数据"]
    C -->|"Yes"| E["PushSector(s_addr, s_sector):"]
    E --> F["1. W25q_EraseSector 4KB"]
    F --> G["2. W25q_Write (内部按 256B 切页)"]
    G --> H["3. VerifyBytes: 256B 分块回读<br/>与 s_sector 逐字节 memcmp<br/>记下第一个不一致偏移 s_bad_off"]
    H -->|"不一致"| I["VERIFY FAIL, 锁死 s_err<br/>只报一次, 不再碰 Flash"]
    H -->|"一致"| J["total += 4KB, addr += 4KB<br/>打一行 ok+verified"]
```

为什么逐字节回读（用户明确要求的验收口径）：此刻 `s_sector` 里还是原始数据（下次 Feed 才覆盖），只需额外 256B RAM 就能做到全量校验——不依赖 CRC 模块、不受 20KB RAM 限制。「不信自己写的」是这套落盘的基调。

#### Finish：收尾五件事

```mermaid
flowchart TD
    A["OtaW25q_Finish()"] --> B["1. 尾扇区只写实际字节数<br/>回读也只比实际字节 (剩下是擦除态0xFF,<br/>整扇区比会假失败)"]
    B --> C["2. 打印头 16 字节供肉眼核对<br/>向量表应是 0x2000xxxx / 0x0800xxxx"]
    C --> D["3. 从 W25Q 分块读回算 CRC32<br/>(边收边算只证明收到了什么,<br/>读回算才证明 Flash 里存的是什么)"]
    D --> E["4. OtaFlag_Write(total, crc, PENDING)<br/>失败只打日志: 数据已校验过,<br/>重发即可只补标志, 不必重传 bin"]
    E --> F["5. 返回 OK → 之后复位, Boot 来搬"]
```

#### 与 Boot 侧 ota_app 的对比

| | `ota_w25q`（App，写 W25Q） | `ota_app`（Boot，写片内） |
|---|---|---|
| 落点 | W25Q `0x100000` 新固件区 | 片内 `0x08005000` App 区 |
| 攒写单位 | 4KB 扇区（擦 45~400ms） | 1KB 页（擦 20~40ms） |
| 写粒度 | 256B 页写，内部自动切页 | 半字（2B）编程，奇数长度补 0xFF |
| 校验 | 逐字节回读 memcmp + Finish 算 CRC | 不校验（最短闭环，只验「写得进」） |
| 标志 | Finish 写 `PENDING` | 不写（救砖路径，靠 AppValid 放行） |
| 失败处理 | 锁死 `s_err`，重新 Init 才解锁 | 锁死 `s_err`，重新 `Ota_Init` 解锁 |

两条共同的设计铁律（跨代通用版见 §6）：

1. **攒满单位才擦写**——擦 45ms vs 写几 ms，来一点擦一次会慢十几倍、寿命砍到十几分之一。
2. **失败锁死**——写坏了还继续擦只会耗光 1 万次/页的擦写寿命；锁死 + 日志一次报清，好过刷屏。

#### W25Q 布局（C8T6 这颗芯片）

| 区域 | 地址 | 写入方 | 读取方 |
|---|---|---|---|
| 更新标志 | `0x000000` | App（写 PENDING）/ Boot（改 APPLIED、擦除） | Boot 每次上电 |
| 新固件区 | `0x100000` | App `ota_w25q` | Boot `CopyAndVerify` |
| 备份区 | `0x200000` / `0x201000` | App 确认时备份自身 | Boot 回滚 |
| 自检扇区 | `0x7FF000` | （自检代码已移除） | — |

ZET6 那颗芯片是另一套布局（槽 A/B），见 §5。

### 4.5 标志状态机与备份回滚

> 来源：[[C8T6 OTA 标志状态机与备份回滚]] · 工程路径 `Boot_Loader_c8t6/Recieve/Application/BSP/OTA`

Boot 与 App 是两段各自独立运行的固件，靠 W25Q `0x000000` 扇区里的一张 20 字节**更新标志**交接工作。标志带着 `state` 字段构成状态机，配上 `0x200000` 的备份区，就是整套 OTA 可靠性的全部来源。代码两侧各有一份**逐字相同**的副本（`ota_flag.c/.h`、`ota_backup.c/.h`），改一边必须同步另一边——不同步的症状只是「永远不搬运」，不报错、极难查。

#### 标志结构（OtaUpdateFlag_t，20 字节）

| 字段 | 含义 |
|---|---|
| `magic` | `0x54445055`（"UPDT" 小端），全 0xFF 空片不会命中 |
| `length` | 固件字节数（校验 1 ~ 1MB） |
| `crc32` | 固件区 `[0x100000, +length)` 的 CRC32 |
| `state` | `PENDING(1)` / `APPLIED(2)` |
| `self_crc` | **前 16 字节**的 CRC32，防「擦了还没写完」的半成品 |

`self_crc` 为什么要存在：擦标志→写标志之间断电，扇区里是写了一半的内容。光看 magic 会误判成有效标志，Boot 就会去搬一份可能不完整的固件；self_crc 认出这种半成品直接判 `BAD`。

#### 状态机全貌

```mermaid
stateDiagram-v2
    [*] --> EMPTY: 出厂 / 确认后 / 回滚后
    EMPTY --> PENDING: App 收齐 bin 校验通过<br/>OtaFlag_Write(len, crc, PENDING)
    PENDING --> APPLIED: Boot 搬运+CRC 校验通过<br/>OtaFlag_SetState(APPLIED)
    PENDING --> PENDING: 搬运失败 → 保持原样<br/>下次上电重试
    APPLIED --> EMPTY: App 启动确认<br/>OtaFlag_Erase()
    APPLIED --> EMPTY: App 确认前崩溃 → 下次开机<br/>Boot 回滚恢复旧固件后擦标志
    APPLIED --> APPLIED: 回滚失败(备份坏/校验不过)<br/>停在 Boot 等重传, 标志不动
    note right of PENDING
        有新固件待装
        Boot 职责: 搬运
    end note
    note right of APPLIED
        已装但未确认
        Boot 职责: 回滚
    end note
```

三方交接规则一句话版：**App 写 PENDING，Boot 用完改 APPLIED，App 活下来擦掉；App 没活下来，Boot 把 APPLIED 当成回滚指令。**

#### Boot 侧分流：OtaApply_CheckAndApply

```mermaid
flowchart TD
    A["OtaFlag_Read"] --> B{"成色?"}
    B -->|"EMPTY 全0xFF"| C["返回 NOFLAG, 什么都不碰"]
    B -->|"BAD: magic/self_crc/state/length 不对"| D["打日志跳过, 返回 ERR"]
    B -->|"OK"| E{"state?"}
    E -->|"PENDING"| F["ApplyPending"]
    E -->|"APPLIED"| G["ApplyRollback"]
```

**PENDING 分支（装新固件）**

```mermaid
flowchart TD
    A["1. 查备份是否可用(只打日志,<br/>备份动作在 App 确认时做)"] --> B["2. CopyAndVerify:<br/>W25Q 0x100000 → 片内 0x08005000"]
    B --> C["按 1KB 页: 读 W25Q → 擦页 → 写半字"]
    C --> D{"整段搬完<br/>Crc32_Flash == flag.crc32?"}
    D -->|"No"| E["返回 ERR, 标志保持 PENDING<br/>下次上电原样重试"]
    D -->|"Yes"| F["OtaFlag_SetState(APPLIED)<br/>等 App 确认"]
```

关键顺序：**搬完、校验过，才许改状态**。校验不过标志原地不动，重试成本只是一次搬运，绝不留下「写了半截还标成功」。

**APPLIED 分支（回滚）**

```mermaid
flowchart TD
    A["1. OtaBackup_ReadHeader<br/>magic=BAKU + self_crc 校验"] --> B{"头有效?"}
    B -->|"No"| C["stay in boot 等重传<br/>绝不拿半截备份覆盖片内"]
    B -->|"Yes"| D{"OtaBackup_VerifyData<br/>备份数据 CRC 全量比对"}
    D -->|"No"| C
    D -->|"Yes"| E["CopyAndVerify: 0x201000 → 片内"]
    E --> F{"恢复后 CRC 对?"}
    F -->|"No"| G["标志保持 APPLIED, 下次再试"]
    F -->|"Yes"| H["OtaFlag_Erase → rollback done"]
```

「备份坏了就不回滚」是刻意的 fail-safe：宁可停在 Boot 等串口重传，也不把不确定的数据写进唯一的可执行区。

#### 备份区：头必须最后写

备份区结构：`0x200000` 独占扇区放 16B `OtaBackupHeader_t`（magic/length/crc32/self_crc），`0x201000` 起放数据。写序是整套设计里最讲究的一段：

```mermaid
flowchart TD
    A["OtaBackup_SaveFromFlash(flash_addr, length)"] --> B["1. 按 length 擦够 4KB 扇区"]
    B --> C["2. 逐 256B: 片内 memcpy → W25q_Write<br/>同步累计 CRC"]
    C --> D["3. 从 W25Q 整段读回再算 CRC<br/>与写前算的比对 —— 不信自己写的"]
    D -->|"不一致"| E["返回 BAD, 不写头<br/>备份视为不存在"]
    D -->|"一致"| F["4. 擦头扇区 → 写头<br/>头存在 = 备份完整可用"]
```

**头存在 == 备份完整**，与 `ota_flag` 的「标志最后写」是同一个洞见：把「完整性凭证」放在最后一步，中途断电只会得到一个「不存在」的干净状态，不会得到一个「看起来存在但内容残缺」的陷阱。（ZET6 上位机槽 A 头同理，见 §5；通用表述见 §6。）

写成本：约 16KB 数据 + 1 头扇区，每个扇区擦 45ms，共约 225ms，只在升级确认时发生一次。

#### 备份语义与 KEY2 人工回滚

App 启动时（`APP/main.c`）的确认序列：

1. 标志是 `APPLIED` → 说明「我是刚装上的新固件，此刻能跑起来已经证明了自己」→ 把**当前片内固件**（长度取标志里的）备份到 `0x200000`。
2. 无论备份成败，擦标志 = 确认。

由此得到两个必须记住的语义：

- **备份 = 最近一次确认过的固件**，不是「上一版」。升级 v3 并确认后备份区就是 v3 自己；这时按 KEY2 只是把 v3 重搬一遍（用来验证回滚链路），**不会退回 v2**。要退上一版得改备份时机（在装新版前先备份旧版）。
- **KEY2(PA1) 的实现**（App 里不能直接搬——App 正在自己取指的 bank 上擦写必 HardFault）：先校验备份头+数据 CRC，过了才写标志 `APPLIED` 再 `HAL_NVIC_SystemReset()`，复用 Boot 已验证的回滚链路。备份坏则不写不复位——「fail-safe 优先于一定回滚」。

#### 实机验证记录

| 场景 | 结果 |
|---|---|
| 正常升级 | 22444B / crc `0x895B7C68`，四处 CRC 一致，`[app] confirmed` |
| KEY2 人工回滚 | `ROLLBACK: restoring 22444B` → crc 一致 → `rollback done` |
| 崩溃自动回滚 | 故意 HardFault 的 23128B 测试固件 → 下次开机恢复 22444B 正式版 |
| 首测偶发 | `[apply] flag BAD, skip` 重跑即好——判为 SWD 复位抢在标志写稳定前的时序，未改代码 |

已知边界：无看门狗，崩溃后需**人工复位**，Boot 在下次开机才回滚；这叫「崩溃自动回滚」，不叫「崩溃自动重启」。

## 5. 上位机与双 C8T6 改造方向

> 来源：[[ZET6 上位机与双C8T6 改造方向]] · 工程路径 `Boot_Loader_c8t6`（上位机 `host_computer_ZET6/`）

上位机现阶段是野火 ZET6 核心板（`host_computer_ZET6/`，Flash `0x08000000` 独占 512KB 芯片），职责：串口收 bin → W25Q 槽 A → CAN 应答查询 → 分帧发送。后续计划改为**两块同款 C8T6** 做 OTA（板 B 替代 ZET6），方案已写好（`双C8T6_改造方案.md`，2026-11-26 立项）但**代码未动**。

注意与 §3 区分：第一代的上位机是 PC 上的 Python 程序（SerialAssist），这里的上位机是**独立 ZET6 板**。

### ZET6 侧的数据路径

ZET6 的工作模式是「不跳 App、永远停在串口接收循环」——Boot 搬运、BKP 握手、试用确认这些机制在上一轮已全部删除，它就是个工具板。

```mermaid
flowchart LR
    A["串口助手发 bin<br/>带 OTAE 尾部, 工具自动收尾算 CRC"] --> B["Ota_Feed 攒 4KB 扇区<br/>写 W25Q 槽 A 数据区 0x001000"]
    B --> C{"收齐/尾部合法?"}
    C -->|"是"| D["Flush → 长度比对 → 回读算 CRC<br/>→ 写槽 A 头 (最后写)"]
    C -->|"否"| E["不写头, 槽保持不可用"]
    D --> F["CAN 收 0x10 QUERY<br/>查槽头 == OK?"]
    F --> G["回 0x11 REPLY: YES + len + crc"]
    G --> H["收 0x12 UPDATE_REQ 校验回显<br/>一致 → 从槽 A 边读边发 0x13 DATA<br/>每 16 帧停等 0x14 ACK, 超时 1.5s"]
```

关键细节：

- **槽头最后写**：擦数据 → 收完 → 回读算 CRC → CRC 对上才写头。「头存在 = 固件完整且校验过」，与下位机标志/备份头是同一个洞见（§4.5、§6）。
- **本次上电第一包数据才擦槽头**：没新数据时旧数据保留，供 CAN 发送；空闲路径与「尾部 CRC 对不上」互斥（收尾标志做锁），坏数据不会被 2 秒空闲自动扶正。
- **发送是边读边发**：槽 A 最大 508KB，RAM 放不下，`W25q_Read` 读 5B 发一帧；末帧不足 5B 补 0，下位机按 REPLY 的长度裁掉（§4.3）。
- **ACK 校验**：seq 必须是本块最后一帧，防止上一块迟到 ACK 被误认。

### ZET6 这颗 W25Q 的布局（槽 A/B）

```mermaid
flowchart TD
    A["0x000000 槽 A 头 4KB<br/>(32B 头, 独占扇区)"] --> B["0x001000 槽 A 数据 508KB<br/>实际容量 520192B"]
    B --> C["0x080000 槽 B 头 4KB"]
    C --> D["0x081000 槽 B 数据 508KB"]
    D --> E["0x100000 之后: 闲置/自检 0xFFF000"]
```

为什么头独占一个 4KB 扇区：另一种选择是头放数据前面省 4KB，但「头已写、数据没收完」的中间态只能靠写入顺序保证，一旦被打乱（重发、上位机中途退出）就出现「头说 100KB 实际 60KB」的自相矛盾。物理隔开后，写固件永远碰不到头、写头永远碰不到固件。8MB 的片子不必在意 4KB 成本。

注意：这颗芯片与下位机 C8T6 的 W25Q 布局**完全不同**（那边是 标志/新固件区/备份区，见 §4.1），两块板地址各自独立，别对着一张表混读——总览里两张表分开放就是为这个。

### 双 C8T6 改造要点（方案阶段，未实施）

两块板与现有下位机板硬件相同，但**按键是自锁开关**（按下保持低电平不弹起），这带来两处必须修的缺陷（都在 `APP/Core/Src/main.c` 按键逻辑）：

```mermaid
flowchart TD
    A["自锁开关保持低电平"] --> B["s_key2_prev 初值写死 1(未按下)"]
    B --> C["Boot 回滚后跳回 App, prev 重新初始化为 1<br/>按键仍是低 → 50ms 后再次判为按下"]
    C --> D["再次写 APPLIED + 复位 → 无限回滚循环<br/>备份区被反复擦写 —— 严重"]
    D --> E["修复: 初始化时读实际电平<br/>s_key2_prev = 当前 GPIO 读数"]
    A --> F["浮空输入: 弹起后引脚悬空<br/>电平不定, KEY2 误判代价 = 意外回滚"]
    F --> G["修复: PA0/PA1 改 GPIO_PULLUP<br/>(.ioc 同步改, 否则 CubeMX 覆盖)"]
```

其余差异一览：

| 项 | ZET6（现在） | 板 B 双 C8T6（将来） |
|---|---|---|
| W25Q CS | SPI1 + PA4 | SPI1 + **PB0** |
| CAN 收发器 | 板载 | 外置，**STB(PB7) 拉低**才工作 |
| 按键 | 无 | KEY1/KEY2 自锁，需上述两处加固 |
| 运行模式 | 独占 64KB，无 Boot | 同（工具板不需要搬运/回滚，ZET6 bin 约 19KB 放得下） |
| CAN 协议 | 0x10~0x14 / 5B 帧 / 16 帧 ACK / 125k | **零改动**，直接复用 |

移植清单（板 B）：复制工程 → 芯片改 C8T6 → W25Q CS 改 PB0 + STB 拉低 → 删掉 `ota_apply`/`ota_param` 等用不上的部分 → 编译验证。纪律：**未在硬件验证通过的东西，不叠新功能**；按键加固必须实机确认后再进联调。

### 物理层经验（两块板通用）

- 125k 飞线对边沿敏感：`LEC≠0` / REC 上涨就回退 25k（PSC=80），等正规接线再提速。
- 坏收发器的症状：对端报 tx OK 但本端一帧不收（`LEC=5` = 发显性读到隐性，指向 RXD 回读路径）；廉价 VP230 翻新件常见，换件即好。买 **TJA1051T/3**、备 2~3 块。
- VP230/SN65HVD230 是 3.3V 器件，**不要**因为怀疑供电不足去接 5V。

## 6. 跨代通用设计铁律

两代笔记里反复出现的同一批洞见，合并于此；具体实现细节见对应章节。

1. **AppValid 三判据**（两代同源）：只读首两个 32 位字——SP 落 SRAM、复位向量落 Flash、Thumb 位为 1；全 0xFF 空片天然过不了。不执行代码，对空白区安全。（§3、§4.2）
2. **跳转前七步清理**（两代同源，C8T6 多 SPI DeInit）：CPU 只是把 PC 指过去，Boot 留下的 SysTick/DMA/VTOR/MSP 全都还在；少清一项，症状都是「跳过去能跑几秒然后莫名其妙死」。`__set_MSP` 之后不能再调用任何函数。（§3、§4.2）
3. **VTOR 时机**：App 侧 `SCB->VTOR = APP_ADDR` 必须在 `HAL_Init()` 之前（否则 SysTick 跑进 boot 向量表）；Boot 侧跳转前也要提前设 VTOR（App 的 SystemInit 不设）。（§3、§4.2）
4. **攒满单位才擦写**：ZET6 攒 2KB 页、C8T6 片内攒 1KB 页、W25Q 攒 4KB 扇区、CAN 会话攒 16 帧块。擦 20~400ms vs 写 1~2ms，来一点擦一次慢 8~十几倍、寿命砍到几分之一；块级攒写还把擦写挪进 ACK 静默窗，防接收队列溢出。（§3、§4.2、§4.3、§4.4）
5. **失败锁死**：`s_err` 非 0 拒绝一切写入，重新 Init 才解锁——保护 1 万次/页的擦写寿命，日志一次报清好过刷屏。（§3、§4.2、§4.4）
6. **完整性凭证最后写**：ZET6 槽 A 头、C8T6 更新标志、备份头，全是「数据写完并回读校验过，才写头/标志」。中途断电只得到「不存在」的干净状态，不会得到「看起来存在但内容残缺」的陷阱；头再配 `self_crc` 认出「擦了还没写完」的半成品。（§4.5、§5）
7. **不信自己写的**：逐字节回读 memcmp（W25Q 落盘）、从 Flash 读回算 CRC（Finish/备份/搬运后）——边收边算只证明收到了什么，读回算才证明 Flash 里存的是什么。（§4.4、§4.5）
8. **下载与执行分离**（第二代架构级安全）：App 只写片外，片内只有 Boot 摆弄；App 擦写自己取指的 bank 必 HardFault。下载中断电只伤候选固件，不伤正在跑的系统。（§4.1）
9. **搬完校验过才改状态 + fail-safe**：校验不过标志原地不动（PENDING 重试 / APPLIED 再试）；备份坏了就不回滚，宁可停在 Boot 等串口重传，也不把不确定的数据写进唯一的可执行区。（§4.5）
10. **配置改动多处同步**：ZET6 分区五处（链接脚本×2 / `flash_app.h` / App `APP_ADDR` / `.eide` baseAddr）；CAN 速率三处（`.ioc` / `can.c` / `can_drv.h`，两侧都改）；`ota_flag`/`ota_backup` 两侧逐字相同的副本改一边必须同步另一边——漏改的症状往往不报错、极难查。（§3、§4.3、§4.5）
11. **救砖通道永远留着**：两代 Boot 都有「App 无效/窗口期收到串口数据 → 停在 OTA 收 bin」的兜底；C8T6 救砖走最短闭环（不写标志、不校验，靠 AppValid 放行）。（§3、§4.2）

## 7. 来源笔记

本笔记由以下 8 篇整合而成（2026-12-01），原文全部保留：

- [[Boot_Loader 分层模板]]（§2）
- [[ZET6 Boot_Loader IAP 升级系统]]（§3）
- [[C8T6 BootLoader OTA 总览]]（§4.1）
- [[C8T6 Boot 启动与跳转]]（§4.2）
- [[C8T6 App CAN 升级会话]]（§4.3）
- [[C8T6 W25Q 落盘与校验]]（§4.4）
- [[C8T6 OTA 标志状态机与备份回滚]]（§4.5）
- [[ZET6 上位机与双C8T6 改造方向]]（§5）

未纳入但相关：[[STM32F103C8T6 工程总览]] · [[STM32F103ZET6 工程总览]]（整库工程导航，非 boot loader 专题）。
