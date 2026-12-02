---
type: 参考
tags:
  - 参考工程
  - STM32
  - Bootloader
  - OTA
  - CAN
  - W25Q64
  - C8T6
created: 2026-12-02
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6\Boot_Loader_c8t6\工程架构与流程详解.md
---

# 双C8T6 OTA 工程架构与流程详解

> **库内定位**：本文是工程仓库文档《工程架构与流程详解.md》的全文归档（截至 2026-12-02），记录**双 C8T6 改造已落地**的最新状态。库内此前的 [[C8T6 BootLoader OTA 总览]] 与 [[ZET6 上位机与双C8T6 改造方向]] 仍停留在 ZET6 上位机时代（改造标注「未实施」），以本文为最新事实。分主题细读见 [[C8T6 Boot 启动与跳转]]、[[C8T6 OTA 标志状态机与备份回滚]]、[[C8T6 App CAN 升级会话]]、[[C8T6 W25Q 落盘与校验]]；演进脉络见 [[Boot Loader 演进与 OTA 全记录]]，待办见 [[Bootloader 下一步待办总览]]。

---

# STM32F103C8T6 BootLoader OTA — 工程架构与流程详解

> **文档定位**：本文描述仓库 `chenguangzhai/Bootloader_OTA` 的 `main` 分支截至 **2026-12-02** 的真实实现。
> 所有技术结论均来自当前源码，而非早期设计草案。
>
> **配套文档**：
> - `README.md` — 快速入门与架构总览（注：其中「工程结构」表仍保留 ZET6 时代的旧表述，以本文为准）
> - `OTA_CAN_升级方案.md` — 设计演进全过程，其中 §14 是 2026-11-26 的实现快照
> - `双C8T6_改造方案.md` — 2026-11-26 写的移植方案，当时标注「未实施」，已于 12-02 落地
> - `CHANGELOG.md` — 逐次改动与实机验证的原始记录

---

## 目录

1. [项目概述](#1-项目概述)
2. [系统架构](#2-系统架构)
3. [工程目录结构](#3-工程目录结构)
4. [硬件与引脚](#4-硬件与引脚)
5. [存储布局](#5-存储布局)
6. [通信协议](#6-通信协议)
7. [完整升级流程](#7-完整升级流程)
8. [状态机与状态流转](#8-状态机与状态流转)
9. [构建、验证与工具](#9-构建验证与工具)
10. [实机验证记录](#10-实机验证记录)
11. [关键设计决策](#11-关键设计决策)
12. [已知边界与未验证项](#12-已知边界与未验证项)
13. [代码索引](#13-代码索引)

---

## 1. 项目概述

### 1.1 它解决什么问题

一套运行在两颗 STM32F103C8T6 上的 OTA（Over-The-Air）固件升级系统：

- 待升级的固件通过**串口**送入一块独立的「上位机板 B」；
- 板 B 把固件存进自己的外部 W25Q64，再通过 **CAN 总线**分帧发给下位机；
- 下位机把固件写进自己的 W25Q64，置更新标志并复位；
- 下位机的 BootLoader 上电时把新固件搬到片内 Flash，校验后跳转运行；
- 若新固件在确认前崩溃，Boot 自动从备份区恢复。

**一句话链路**：

```
PC 串口 → 板B W25Q 槽A → CAN 125k 分帧 → 下位机 W25Q → 更新标志 → Boot 搬运 → 新 App
```

### 1.2 当前状态

| 维度 | 状态 |
|---|---|
| 源码 | 完整，三个角色（板 B / 下位机 App / 下位机 Boot）齐全 |
| 编译 | `verify_build.py` 全绿（板 B 38 文件 FAIL 0 / LINK rc=0） |
| 实机 | **2026-12-02 端到端跑通**：25632B / 5127 帧 / CRC `0x75B92202` 四次一致、零丢帧 |
| 收尾 | 复位跳转日志已见；**搬运本身的独立日志未捕获**，需专门确认（见 §12） |
| 仓库 | `chenguangzhai/Bootloader_OTA`，默认分支 `main` |

### 1.3 角色一览

| 角色 | 工程 | 运行地址 | 是否 Boot | 职责 |
|---|---|---|---|---|
| 上位机板 B | `host_computer_C8T6/` | `0x08000000` | 否（独占 64KB） | 收固件、存槽 A、应答查询、分帧下发 |
| 下位机 App | `APP/` | `0x08005000` | — | 按键发起、去重、收帧落盘、置标志、回滚 |
| 下位机 Boot | `Recieve/` | `0x08000000` | 是（20KB） | 检查标志、备份、搬运、校验、跳转、串口救砖 |
| 归档上位机 | `host_computer_ZET6/` | `0x08000000` | 否 | 历史平台，作为板 B 的移植参考保留 |

---

## 2. 系统架构

### 2.1 架构图

```mermaid
flowchart TB
    subgraph PC["PC 侧"]
        U["串口助手 2.0<br/>发送 bin（可带 OTAE 尾部）"]
    end

    subgraph HOST["上位机板 B · host_computer_C8T6 · 0x08000000"]
        direction TB
        H1["USART1 115200 接收<br/>512B 缓冲 · 流式解析"]
        H2["外部 W25Q64 槽 A<br/>头 4KB + 数据 508KB · CS=PB0"]
        H3["CAN 查询应答 / 分帧下发<br/>16 帧一块 · ACK 流控"]
        H1 --> H2 --> H3
    end

    subgraph BUS["CAN 总线 · 125 kbit/s · NORMAL"]
        B1["0x601 上位机发 / 下位机收<br/>0x581 下位机发 / 上位机收<br/>opcode 0x10~0x14"]
    end

    subgraph DEV["下位机 · 两颗Flash"]
        direction TB
        D1["APP @0x08005000<br/>KEY1查询 / CRC去重 / 收帧攒块"]
        D2["外部 W25Q64<br/>新固件 0x100000 · 备份 0x200000"]
        D3["标志 PENDING → APPLIED"]
        D4["Boot @0x08000000<br/>备份 → 搬运 → 校验 → 跳转"]
        D1 --> D2 --> D3 --> D4
    end

    U -->|"UART 115200"| H1
    H3 <-->|"0x601 / 0x581"| B1
    B1 <--> D1
```

### 2.2 分层设计：为什么这样切

系统的复杂度不在"功能多"，而在**状态分散在三颗芯片/三段程序里**。分层是为了让每一层的失败都能被单独定位：

| 层 | 边界 | 失败时的表现 | 排查入口 |
|---|---|---|---|
| 串口注入 | PC → 板 B | 槽 A 无数据 / 长度不符 | `[recv] 开始接收`、扇区写入日志 |
| 落盘 + 槽头 | 板 B 内部 | CAN 查询恒回 NO | `[ota] 自动收尾`、槽头 CRC |
| CAN 会话 | 板 B ↔ App | `reply NO` / ACK 报错 / 超时 | `[can] query`、`[ota] 下发中止` |
| 下位机落盘 | App 内部 | 收齐但 CRC 不符 | `[wota] sector ... verified` |
| 搬运跳转 | Boot 内部 | 复位后仍是旧固件 | `[apply] flag`、`[boot] jump` |

**核心设计原则**：每一层只信任**上一层验过的数据**。例如槽头最后写（写头 = 数据完整且校验通过），下位机只认槽头里的长度/CRC，不重新解释原始数据。

### 2.3 数据流与所有权

理解"谁拥有数据"比理解函数更重要：

| 数据 | 生产者 | 消费者 | 载体 |
|---|---|---|---|
| 固件 bin | PC | 板 B | UART 字节流 |
| 槽 A 数据 + 槽头 | 板 B | 板 B（CAN 发送） | 板 B 自己的 W25Q |
| REPLY（len + CRC） | 板 B 从槽头读 | 下位机 App | CAN `0x11` |
| DATA 帧 | 板 B 从 W25Q 边读边发 | 下位机 App | CAN `0x13` |
| 新固件副本 | 下位机 App | Boot | 下位机 W25Q `0x100000` |
| 更新标志 | 下位机 App 写 PENDING / Boot 改 APPLIED / App 擦除 | Boot + App | 下位机 W25Q `0x000000` |
| 备份固件 | Boot（搬新固件前备份当前片内） | Boot（回滚时） | 下位机 W25Q `0x200000` |

> **注意**：两块板各有独立的 W25Q64，地址空间互不冲突。上位机用 `ota_app/ota_slot`（槽 A 在 `0x000000`/`0x001000`），下位机用 `ota_w25q`（新固件在 `0x100000`）——**两套落盘协议不能混用**。

---

## 3. 工程目录结构

### 3.1 顶层目录

| 目录 | 角色 | 说明 |
|---|---|---|
| `host_computer_C8T6/` | **上位机板 B**（当前主线） | ZET6 上位机逻辑移植到 C8T6，独占 64KB，`0x08000000` |
| `APP/` | **下位机 App** | 业务固件 + CAN OTA 会话层，`0x08005000` |
| `Recieve/` | **下位机 Boot** | 上电 3s 窗口、标志检查、备份/搬运/回滚、串口救砖 |
| `host_computer_ZET6/` | 归档上位机 | 原始平台，板 B 的移植参考；仍可编译 |
| `Tools/` | 工具 | 串口助手 1.0/2.0 源码与 exe、`verify_build.py`、CRC 工具 |
| `*.md` | 文档 | 本文、README、设计方案、改造方案、CHANGELOG |

### 3.2 单个工程的内部层次

四个固件工程结构一致：

```
<工程>/
├── Core/
│   ├── Src/main.c              # 主循环与业务逻辑入口
│   ├── Src/gpio.c can.c spi.c usart.c dma.c   # CubeMX 生成的外设初始化
│   ├── Src/stm32f1xx_it.c      # 中断入口（CAN RX0、USART 等）
│   └── Inc/main.h stm32f1xx_hal_conf.h
├── Application/
│   ├── App/Boot_Loader/        # 会话/搬运封装
│   └── BSP/
│       ├── Board/              # 毫秒计时、延时
│       ├── CAN/                # can_drv：过滤器、ID、发送、接收队列
│       ├── CRC/                # crc32：片内 XIP 与通用缓冲两套口径
│       ├── Flash/              # 片内 Flash 页擦写（Boot 侧）
│       ├── OTA/                # ota_app / ota_slot / ota_w25q / ota_flag / ota_backup / ota_apply / ota_param / ota_log
│       ├── UART/               # uart_app：环形缓冲 + Uart_Printf
│       └── W25Q/               # w25q：SPI 驱动、扇区擦、页写、读回
├── Drivers/                    # STM32 HAL + CMSIS
├── .ioc / .eide/eide.yml       # CubeMX 配置 / EIDE 构建配置
├── STM32F103XX_FLASH.ld        # 链接脚本
└── startup_stm32f103xb.s       # 启动文件（ZET6 是 xb→xe）
```

### 3.3 三个工程各自用到的 BSP 模块

| 模块 | 板 B | 下位机 App | 下位机 Boot |
|---|---|---|---|
| `Board` | ✓ | ✓ | ✓ |
| `CAN/can_drv` | ✓ | ✓ | — |
| `CRC/crc32` | ✓ | ✓ | ✓ |
| `Flash/flash_app` | ✓（未用于写片内） | — | ✓ |
| `OTA/ota_app` + `ota_slot` | ✓ | — | — |
| `OTA/ota_param` + `ota_log` | ✓ | — | — |
| `OTA/ota_w25q` | — | ✓ | — |
| `OTA/ota_flag` + `ota_backup` | — | ✓ | ✓ |
| `OTA/ota_apply` | — | — | ✓ |
| `UART/uart_app` | ✓ | ✓ | ✓ |
| `W25Q/w25q` | ✓ | ✓ | ✓ |

> 板 B 在移植时删掉了从 App 带过来的 `ota_w25q.*` / `ota_backup.*` / `ota_flag.*`：它不需要 Boot 搬运、不需要回滚、不写片内 Flash。

### 3.4 仓库分支

| 分支 | 说明 |
|---|---|
| `main` | 当前开发主线（双 C8T6） |
| `ZET6` | 旧 main 的归档快照 |
| `legacy/ZET6-main`、`legacy/ZET6-can-upgrade` | 已删除的独立 ZET6 仓库的完整历史 |
| `UART` | **冻结**，保持原样，不在其上提交/合并/删除 |

tags：`v1.0.0`、`v2.0.0`、`v2.1`。

---

## 4. 硬件与引脚

### 4.1 两块板的共同硬件

| 项 | 规格 |
|---|---|
| MCU | STM32F103C8T6，64KB Flash / 20KB RAM |
| 外部 Flash | W25Q64，8MB，JEDEC ID `0xEF4017` |
| SPI | SPI1，APB2 72MHz / 分频 8 → 9MHz（ZET6 同为 8） |
| CAN | PB8/PB9，外置收发器，**STB = PB7 必须拉低** |
| 串口 | USART1（PA9/PA10），115200 8N1 |
| 终端电阻 | 120Ω，总线两端 |

### 4.2 引脚分配

| 外设 | 下位机（APP + Boot） | 上位机板 B | 说明 |
|---|---|---|---|
| W25Q CS | PB0 | PB0 | ZET6 是 PA4，移植时改过 |
| SPI1 CLK/DO/DI | PA5 / PA6 / PA7 | 同 | 一致 |
| CAN RX/TX | PB8 / PB9 | 同 | 一致 |
| CAN STB | PB7（拉低） | PB7（拉低） | 外置收发器使能 |
| KEY1（查询） | PA0，按下低 | 无 | 自锁开关 |
| KEY2（回滚） | PA1，按下低 | 无 | 自锁开关 |
| 日志串口 | USART1 115200 | USART1 115200 | 板 B 同时也是固件入口 |

### 4.3 从 ZET6 移植到板 B 的实际改动

| 项 | ZET6 | 板 B | 修改位置 |
|---|---|---|---|
| W25Q 片选 | PA4 `W25Q128_CS_*` | PB0 `W25Q_CS_*` | `main.c` 的 `W25q_Init()` 实参 |
| CAN 收发器 | 板载、无 STB 控制 | 外置、PB7 拉低 | `gpio.c` + `.ioc` |
| 芯片型号 | STM32F103ZET6（512KB/64KB） | STM32F103C8T6（64KB/20KB） | `.ioc`、启动文件、链接脚本、`.eide` define `STM32F103xB` |
| 按键 | 无 | 有，但板 B 不用 | 业务层保持 ZET6 版本 |
| 串口 API | `UART_LOG` 枚举 | 同（整套沿用 ZET6 的 `uart_app.*`） | 不要混用 App 新版 `UART1` API |

> **不可混用**：上位机与下位机的 `can_drv.c` 宏名相同但语义相反。上位机过滤 `0x581`、发送 `0x601`；下位机过滤 `0x601`、发送 `0x581`。移植板 B 时必须用 ZET6 那份。

### 4.4 CAN 物理层的经验教训

这部分是历史踩坑的浓缩，写在此处是为了避免重复排查：

- 曾经"对端报 tx OK、本端一帧不收"，根因是 C8T6 外接的 VP230 收发器**回读路径损坏**：能收、能驱动总线并被对端 ACK，但自己驱动显性时读不回自身 RXD，每帧 `LEC=5`、REC 冲到 255。飞线换到另一块板的收发器后立刻正常。
- 判别手段：看 CAN `ESR` 寄存器的 **LEC**（Last Error Code），不能只看 `RF0R`/FIFO。
- 125k 飞线已验证连续 5127 帧零丢帧；若出现 `LEC≠0` / REC 上涨，回退 25k（PSC=80）。
- 速率改动必须**三处同步**：`.ioc` 的 `CAN.Prescaler`、`Core/Src/can.c` 的 `hcan.Init.Prescaler`、`can_drv.h` 的 `CANDRV_EXPECT_BAUD`。少一处 `CanDrv_Init()` 返回 -6。
- 漏调 `MX_CAN_Init()` 会返回 -2。

---

## 5. 存储布局

### 5.1 片内 Flash（下位机，64KB）

| 区域 | 起始 | 大小 | 说明 |
|---|---|---|---|
| Boot | `0x08000000` | 20KB | 上电窗口 + 搬运 + 回滚 + 串口救砖 |
| App | `0x08005000` | 44KB（最大 45056B） | 业务固件 |

上位机板 B 独占 64KB，从 `0x08000000` 起，**没有 Boot、没有回滚**。

### 5.2 W25Q64（8MB，两块板各自独立）

**上位机板 B 的布局**（`ota_slot.*`）：

| 区域 | 起始 | 大小 | 说明 |
|---|---|---|---|
| 槽 A 头 | `0x000000` | 4KB | `OtaSlotHeader_t`：长度 + CRC32 + 标志 |
| 槽 A 数据 | `0x001000` | 508KB（至 `0x07FFFF`） | 串口收到的 bin |
| 槽 B 头 | `0x080000` | 4KB | 保留（未用于当前流程） |
| 槽 B 数据 | `0x081000` | 508KB | 保留 |
| 自检扇区 | `0x7FF000` | 4KB | W25Q 自检 |

**下位机的布局**（`ota_w25q.*` / `ota_flag.*` / `ota_backup.*`）：

| 区域 | 起始 | 大小 | 说明 |
|---|---|---|---|
| 更新标志 | `0x000000` | 4KB | magic `0x54445055`（'UPDT'）+ 长度 + CRC + state |
| 新固件区 | `0x100000` | 1MB | CAN 收到的数据，`Boot` 的搬运源 |
| 备份头 | `0x200000` | 4KB | `OtaBackupHeader_t` |
| 备份数据 | `0x201000` | 约 1MB | 备份的"最近一次确认过的固件" |
| 自检扇区 | `0x7FF000` | 4KB | W25Q 自检 |

> 两套布局在地址上部分重叠，但位于**不同芯片**上，不构成冲突。绝不能把一份 `ota_slot` 的头写进下位机的 `0x000000`。

### 5.3 更新标志的状态机

```
空片/擦除  ──写 PENDING──▶  PENDING  ──Boot搬运成功、改 APPLIED──▶  APPLIED  ──App确认、擦除──▶  空片
                              │                                        │
                              └────────搬运用 W25Q → 片内 Flash ────────┘
                                                                       │
                                             App 未确认就崩溃 → Boot 下次开机从备份恢复
```

| state | 值 | 含义 |
|---|---|---|
| PENDING | 1 | 新固件已就位，Boot 应备份旧固件 + 搬运 |
| APPLIED | 2 | 已搬运但 App 尚未确认，Boot 应执行回滚 |

---

## 6. 通信协议

### 6.1 CAN 物理层

| 项 | 值 |
|---|---|
| 速率 | 125 kbit/s |
| 位时序 | PSC=16 / BS1=15TQ / BS2=2TQ / SJW=1TQ |
| 采样点 | 88.9%（889‰） |
| 帧类型 | 11 位标准帧，**全部 8 字节** |
| 模式 | NORMAL（两端） |

### 6.2 CAN ID：名字相同、方向相反

两个工程都定义了 `CANDRV_ID_REQ`（`0x600 + 1 = 0x601`）和 `CANDRV_ID_RSP`（`0x580 + 1 = 0x581`），**但语义互逆**：

| 工程 | `CANDRV_ID_REQ` (0x601) | `CANDRV_ID_RSP` (0x581) |
|---|---|---|
| 上位机板 B | **发送** QUERY/UPDATE_REQ 之外的 REPLY 和 DATA | **接收** QUERY / UPDATE_REQ / ACK |
| 下位机 App | **接收** REPLY / DATA | **发送** QUERY / UPDATE_REQ / ACK |

> 换句话说：0x601 永远是上位机→下位机方向，0x581 永远是下位机→上位机方向；发起方是**下位机**（KEY1 触发 QUERY）。

### 6.3 操作码与帧格式（8 字节标准帧）

| opcode | 名称 | 方向 | 载荷 |
|---|---|---|---|
| `0x10` | QUERY | 下 → 上 | B1=协议版本 `0x01`，B2~B7 保留 |
| `0x11` | REPLY | 上 → 下 | B1=YES/NO；B2B3=长度（uint16 LE）；B4~B7=CRC32（LE） |
| `0x12` | UPDATE_REQ | 下 → 上 | B1=协议版本；B2B3=长度；B4~B7=CRC32（回显，上位机校验一致才发） |
| `0x13` | DATA | 上 → 下 | B1B2=seq（uint16 LE）；B3~B7=5 字节数据 |
| `0x14` | ACK | 下 → 上 | B1B2=已正确收到的最后 seq；B3=0 正常/非 0 错误；B4~B7 保留 |

**无效数据**：协议版本固定 `0x01`。REPLY 的长度只取 16 位——当前固件约 25KB，够用。

### 6.4 流控

| 参数 | 值 | 理由 |
|---|---|---|
| 每帧有效数据 | 5B | 8 字节帧中 1B opcode + 2B seq，剩 5B |
| 每块大小 | 16 帧 = 80B | 攒满才写 Flash，给下位机留出擦写空窗 |
| 块间流控 | 上位机发满 16 帧停下等 ACK | 下位机写 Flash 最坏 400ms |
| ACK 超时 | 1500ms | 覆盖擦写 + 传输余量 |
| 帧间延时 | 1ms | 让下位机主循环有时间取队列 |
| RECEIVING 收包超时 | 1500ms | 上位机中途掉线时释放会话 |
| 查询/发送超时 | 100ms | 对端掉线时不阻塞主循环 |

**末帧裁剪**：最后一帧不足 5B 时上位机补 0 发送；下位机按 REPLY 里的长度裁掉填充，不把补 0 写进固件。裁剪必须用"已 Feed 字节数 `s_ota_fed`"算，不能用"已落盘整扇区字节数 `OtaW25q_Total()`"——后者漏算扇区内攒着的尾巴，会把补 0 当真数据写进去。

### 6.5 串口协议（PC → 板 B）

```
[固件二进制流 ...] [OTAE 尾部 12B]
```

尾部结构（`ota_param.h`）：`magic 'OTAE' (0x4541544F)` + `length` + `crc32`，共 12 字节，由串口助手 2.0 自动附加。

**兜底：空闲自动收尾**：串口助手若没识别出协议、不发 OTAE 尾部，板 B 在 **2 秒无新数据**后自行：Flush 尾部 → 从 W25Q 分块读回算 CRC → 写槽头。代价是 CRC 由板 B 自己算，只能证明落盘稳定，证明不了串口传输无丢字节；传一半断线也会被当成完整固件。

**`s_tail_seen` 互斥**：一旦收到过 OTAE（无论校验成功与否），就锁死空闲自动收尾。否则"尾部 CRC 不对 → FinishOta 提前返回 → 2 秒空闲又把坏数据写成有效槽"，等于把失败静默改成成功。

---

## 7. 完整升级流程

### 7.1 时序图

```mermaid
sequenceDiagram
    autonumber
    participant U as 串口助手
    participant H as 板B 上位机
    participant D as 下位机 App
    participant B as 下位机 Boot

    Note over U,H: 阶段一：固件注入
    U->>H: bin 字节流（+ OTAE 尾部）
    H->>H: 擦槽A头 → Ota_Feed 攒扇区写数据区
    H->>H: Flush → 读回CRC → 写槽头（长度+CRC）

    Note over H,D: 阶段二：查询与去重
    D->>H: KEY1 → 0x10 QUERY @0x581
    H->>D: 0x11 REPLY @0x601（YES + len + crc）
    D->>D: 与片内 App CRC 比对
    alt 已是当前固件
        D-->>H: 跳过下载，会话结束
    else 新固件
        D->>H: 0x12 UPDATE_REQ @0x581（回显 len+crc）
        H->>H: 校验回显与槽头一致

        Note over H,D: 阶段三：分帧下发与落盘
        loop 5127 帧 / 每16帧一块
            H->>D: 0x13 DATA @0x601（seq + 5B）
            D->>D: 攒 80B → OtaW25q_Feed → 擦写 W25Q
            D->>H: 0x14 ACK @0x581（最后 seq，err=0）
        end
        D->>D: 末块裁剪 → Finish 回读校验 → 算CRC
        D->>D: 写 PENDING 标志 → 复位
    end

    Note over B,D: 阶段四：搬运与确认
    B->>B: 读 PENDING → 备份当前片内到 0x200000
    B->>B: 从 0x100000 搬到 0x08005000 → 校验
    B->>B: 标志改 APPLIED → 3s 窗口 → 跳转新 App
    D->>D: 读到 APPLIED → 擦标志 → update confirmed
```

### 7.2 阶段一：板 B 收固件

1. 第一包数据到达：`OtaSlot_EraseHeader(槽A)` 让旧内容失效，`Ota_Init(0x001000)` 设置写入起点。
2. `HandleRx()` 在每个接收块里**滑动扫描** OTAE magic（因为尾部可能和最后一段数据合并在同一包里）；扫到就锁 `s_tail_seen`。
3. `Ota_Feed()` 按 4096B 扇区攒写，日志逐扇区打印累计字节数。
4. 收尾：`Ota_Flush()` 写出 RAM 尾巴 → `OtaSlot_VerifyData()` **读回**校验 → `OtaSlot_WriteHeader()` 最后写头。
5. 没有尾部时走 2 秒空闲自动收尾（见 §6.5）。

> 为什么头最后写？写头这个动作本身就是"这份数据完整且校验通过"的提交点。CAN 查询只读头，不读数据区。

### 7.3 阶段二：查询、去重与确认

1. KEY1(PA0) 按下 → 50ms 防抖 + 边沿锁存（按住只发一帧）→ 发 `0x10 QUERY`。
2. 板 B 读槽 A 头：`OTA_SLOT_OK` → 回 YES + 长度 + CRC；否则回 NO。
3. 下位机只在 `WAIT_REPLY` 态接受 REPLY，防止滞留旧 REPLY 把空闲板子拽进下载态。
4. **长度闸门**：0 或 > 45056B 直接拒收，防止 CRC 越界读、写爆 W25Q。
5. **CRC 去重**：`Crc32_Flash(0x08005000, len)` 与 REPLY 的 CRC 比对，一致则打「已是当前固件，跳过下载」。
6. 不一致 → 回显长度+CRC 发 `0x12 UPDATE_REQ` → `Boot_Loader_Init()` 重置 W25Q 写入起点 → 进入 `RECEIVING`。
7. 板 B 校验回显与槽头完全一致才启动发送——防止查询和请求之间槽被重传覆盖，导致下位机拿 A 的 CRC 校验 B 的内容。

### 7.4 阶段三：分帧下发与落盘

- 板 B 每圈主循环**最多发一帧**（否则期间取不到 ACK 和串口数据，等价于卡死）。
- 从槽 A 用 `W25q_Read` 边读边发（508KB 不可能全进 RAM），seq 填 B1B2，5B 数据填 B3~B7。
- 发满 16 帧 → 进 `wait_ack` → 等 `0x14 ACK`。**收齐那一帧也要等 ACK**（收尾 ACK），否则状态机永远停在 SENDING。
- 下位机侧：DATA 帧只在 `RECEIVING` 态处理；seq 不连续立刻回带 err 的 ACK 并放弃（不实现重传，靠重跑一轮）。
- 收满 16 帧 → 一次性 `OtaW25q_Feed(80B)`（擦写发生在这里）→ 回 ACK。
- **收齐与块满互斥**：最后一帧可能同时满足两个条件，若各回一次 ACK，上位机会把第二个误认成"下一块已确认"。收齐优先，ACK 在 `Finish()` 之后发，真正代表"落盘+校验+写标志全成功"。
- `Boot_Loader_Finish()`：`OtaW25q_Finish()` 补尾扇区 + 逐字节回读比对 + 算 CRC + 写 PENDING 标志。

### 7.5 阶段四：复位、搬运与跳转

1. 下位机复位，Boot 运行 `OtaApply_CheckAndApply(0x08005000)`：
   - 标志为空 → 跳过搬运；
   - 标志为 BAD → 打 `[apply] flag BAD, skip`；
   - 标志为 PENDING → 先备份当前片内 App 到 `0x200000`，再 `CopyAndVerify(0x100000 → 0x08005000)`（逐页擦、逐页写、读回算 CRC 比对），成功后标志改 APPLIED；
   - 标志为 APPLIED → 说明上轮搬运后 App 未确认，执行回滚（`0x201000 → 0x08005000`），成功后擦标志。
2. `Boot_Loader_AppValid()` 检查栈顶（应为 `0x2000xxxx`）、复位向量（应在 Flash 且有 Thumb 位）。
3. `Boot_Loader_BootWindow()`：3 秒串口窗口，期间收到数据则进入串口 OTA 模式；否则跳转。
4. `Boot_Loader_JumpToApp()` 跳转前必须清理：关总中断、停 SysTick、关 NVIC 并使挂起清零、停 UART DMA、`HAL_SPI_DeInit(&hspi1)`、设 `SCB->VTOR`、换 MSP、开中断再跳。少清一项，症状都是"跳过去能跑几秒然后莫名死"。

### 7.6 阶段五：确认与回滚

- App 启动后读到 APPLIED → 擦标志 → `[app] update confirmed`，OTA 闭环完成。
- KEY2(PA1) 人工回滚：写 APPLIED + 复位 → Boot 从备份恢复。
- **备份语义**：备份的是"最近一次确认过的固件"，刚升级完按 KEY2 只是把同一份重搬一遍，**不能退回上一版**。
- **自动回滚 ≠ 崩了自动重启**：项目无看门狗，崩溃后需人工复位，Boot 在下次开机时恢复。

---

## 8. 状态机与状态流转

### 8.1 下位机 App（`APP/Core/Src/main.c`）

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> WAIT_REPLY: KEY1 且 QUERY 发送成功
    WAIT_REPLY --> IDLE: REPLY NO / 长度非法 / 去重命中 / 发送 UPDATE_REQ 失败
    WAIT_REPLY --> RECEIVING: REPLY YES + 去重未命中 + UPDATE_REQ 已发
    RECEIVING --> IDLE: 收齐 Finish / seq 错 / 写失败 / 收包超时 1.5s
```

| 状态 | 允许的 CAN 处理 |
|---|---|
| IDLE | 只处理 KEY1 / KEY2；忽略滞留 REPLY 与 DATA |
| WAIT_REPLY | 只接受 `0x11 REPLY` |
| RECEIVING | 只接受 `0x13 DATA`；KEY1/KEY2 均不响应 |

### 8.2 上位机板 B（`host_computer_C8T6/Core/Src/main.c`）

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> SENDING: 收到 UPDATE_REQ 且回显匹配槽头
    SENDING --> SENDING: 发一帧 / 收有效 ACK 放行下一块
    SENDING --> IDLE: 收齐 ACK / ACK 报错 / 等 ACK 超时 / 发帧失败
```

关键点：`s_tx_st == SENDING` 时主循环仍然每圈取干净 CAN 队列（队列深度只有 8，压着不取会把 ACK 挤掉）；发送推进与接收分发分离，避免两处同时取队列互相吞帧。

---

## 9. 构建、验证与工具

### 9.1 工具链（不在 PATH，需绝对路径）

| 用途 | 路径 |
|---|---|
| 编译/链接 | `C:/Users/qinghan/.eide/tools/gcc_arm/bin/` |
| 烧录/回读/寄存器 | `C:/Users/qinghan/.eide/tools/st_cube_programer/bin/STM32_Programmer_CLI.exe` |

构建系统是 **EIDE**（`<工程>/.eide/eide.yml`），`Application` 下新增 `.c` 会自动收录。

### 9.2 编译验证（不生成 bin）

```bash
python Tools/verify_build.py APP                  # 下位机 App
python Tools/verify_build.py Recieve              # 下位机 Boot
python Tools/verify_build.py host_computer_C8T6   # 板 B 上位机
```

脚本只做编译验证，不调 objcopy 生成烧录文件。**固件 bin 由使用者自行编译**。

板 B 最后一次验证：38 文件 FAIL 0 / LINK rc=0；`verify.elf` text 23596B + data 96B / bss 8560B，64KB Flash、20KB RAM 均够。

### 9.3 烧录地址

| 固件 | 地址 |
|---|---|
| 下位机 Boot (`Recieve`) | `0x08000000` |
| 下位机 App (`APP`) | `0x08005000` |
| 上位机板 B | `0x08000000`（独立板） |

### 9.4 串口助手（Tools/2.0）

- Windows GUI，免装 Python 的可执行文件在 [GitHub Releases](https://github.com/chenguangzhai/Bootloader_OTA/releases)。
- 2.0 支持双串口 A/B，可同时接下位机与上位机。
- 自动附加 OTAE 尾部；SWD 复位依赖调试器（DAP-Link / ST-Link）与 EIDE 自带 OpenOCD，串口 DTR 无效。
- 未代码签名，Windows 首次运行需「更多信息 → 仍要运行」。

---

## 10. 实机验证记录

### 10.1 2026-12-02 端到端数据（当前基线）

| 项 | 值 |
|---|---|
| 固件大小 | 25632 B |
| 总帧数 | 5127（25632 ÷ 5 = 5126.4，向上取整） |
| CRC32 | `0x75B92202` |
| 上位机槽 A 写入 | 6 个 4096B 扇区 + 尾部 1056B |
| CAN 参数 | 125000 bps NORMAL，采样点 88.8% |
| 下位机落盘 | 6 个扇区 `ok+verified` + 尾部 `ok+verified` |
| 结果 | `[ota] 收齐 5127 帧，Finish=0，total=25632B` |

### 10.2 CRC 四次一致的意义

`0x75B92202` 在日志中出现四次且完全一致：

| 出现位置 | 计算者 | 证明什么 |
|---|---|---|
| 板 B `[ota] 自动收尾：槽 A 已保存` | 板 B，从 W25Q 读回 | 串口数据已正确落盘 |
| 板 B `[can] reply YES sent` | 板 B，从槽头读 | 槽头与数据区一致 |
| 下位机 `[can] reply YES` | 下位机收到后回显 | CAN 查询未损坏元数据 |
| 下位机 `[wota] fw crc32` | 下位机，从自己 W25Q 读回 | **5127 帧传输零字节丢失** |

这是比任何单行 "OK" 都硬的证据：如果传输中丢帧或错字节，最后一行的 CRC 不可能与第一行相同。

### 10.3 历史验证里程碑

| 日期 | 事件 |
|---|---|
| 11-24 | CAN 回环自测 PASS（500k） |
| 11-25 | 收发器回读路径故障诊断与结案；速率定 125k 并验证零错误 |
| 11-26 | 阶段 1 按键查询 PASS；阶段 2 分帧下发 + 落盘 PASS；KEY2 人工回滚 PASS；自动回滚 PASS |
| 12-02 | ZET6 上位机移植到板 B；双 C8T6 端到端跑通 |

---

## 11. 关键设计决策

这一节回答"为什么这样写"，因为代码注释里散落的理由比代码本身更值得沉淀。

| 现象 | 朴素做法 | 实际做法与理由 |
|---|---|---|
| W25Q 算 CRC | `Crc32_Flash(addr, len)` 直接解引用 | W25Q 是 SPI 外挂、不支持 XIP，`0x001000` 是**芯片内部地址**；直接解引用读到的是片内别处。必须 `W25q_Read` 分块读回再算 |
| 串口助手不发尾部 | 要求工具必须发 OTAE | 2 秒空闲自动收尾兜底；但收到过尾部就锁死该路径，防止坏数据被"扶正" |
| 尾部扫描 | 只看每包开头 12 字节 | 串口是流式的，尾部常与最后一段数据合并；必须整包滑动扫描 |
| 末帧补 0 | 按已落盘字节数裁剪 | 必须用已 Feed 字节数；否则扇区内尾巴没算进去，补 0 被写进固件 |
| 收齐 + 块满 | 两个分支各回一次 ACK | 互斥且收齐优先，否则上位机把第二个 ACK 当成下一块已确认 |
| CAN 取队列 | 查询处和 ACK 处各开一个 while | 只有一个接收队列，两处取会互相吞帧；统一在主循环一处取干净再分发 |
| 发送推进 | 一圈连发一整块 | 每圈最多一帧；否则期间取不到 ACK/串口数据，等价于卡死 |
| 跳转前清理 | 只设 PC | 必须停 SysTick、清 NVIC、停 DMA、DeInit SPI、设 VTOR、换 MSP；否则跳过去跑几秒就死 |
| 槽头写入时机 | 收到数据就写 | 最后写 = 提交点；查询只看头，不读数据区 |
| 上位机 CAN 驱动 | 从 APP 复制 | 宏名相同语义相反，必须用 ZET6 那份（过滤 0x581 / 发送 0x601） |

---

## 12. 已知边界与未验证项

### 12.1 尚未独立验证

- **复位后 Boot 搬运的完整日志**：12-02 日志里出现了 `[boot] jump to 0x08005000` 和后续 App 启动日志，但没有捕获到 `[apply] PENDING: applying new fw...` 这一段的完整输出。要确认搬运真正发生，需复位下位机后专门抓取 Boot 启动日志，或回读 `0x08005000` 的前几字节与新 bin 比对。这是整条自举链路唯一还没画句号的地方。
- 板 B 的串口实际接线按 USART1（PA9/PA10）处理；若硬件接在 USART2，需改 `.ioc`、`uart_app.c::s_huart[]` 绑定和中断入口三处。

### 12.2 已知边界（非 bug）

- 板 B 日志 `开始下发 25632B` → `下发完成 25635B` 多 3 字节：`5127 × 5 = 25635`，末帧补 3 字节；下位机按长度字段只取 25632B，CRC 一致。属显示层瑕疵。
- 空闲自动收尾的 CRC 是"自己读回自己算"，证明不了串口传输无丢字节；传一半断线也会被当完整固件。要堵这个洞需加长度预声明。
- 备份区语义见 §7.6，不能退回上一版。
- 无看门狗，崩溃后需人工复位。
- CAN 飞线对边沿敏感，回退方案 25k（PSC=80，三处同步）。
- 首测曾出现一次 `[apply] flag BAD, skip`，重跑正常，判为 SWD 复位抢在标志写稳定前的偶发时序，未改代码。

### 12.3 README 中的旧表述

`README.md` 的「工程结构」表仍写着 `host_computer_ZET6/` 是上位机、双 C8T6 方案"未实施"，且下载链接指向旧仓库名。这些是 11-26 的表述；本文和当前代码才是最新状态。

---

## 13. 代码索引

| 想找什么 | 去哪里 |
|---|---|
| 板 B 串口收尾 / 空闲自动收尾 | `host_computer_C8T6/Core/Src/main.c` → `HandleRx()` / main 循环 `OTA_IDLE_FLUSH_MS` 分支 |
| 板 B 读回 CRC | 同上 → `CalcSlotDataCrc()` |
| 板 B 分帧与 ACK | 同上 → `OtaCan_SendDataFrame()` / `OtaCan_OnAck()` |
| 下位机 KEY1 / KEY2 | `APP/Core/Src/main.c` 主循环的 key1/key2 段 |
| 下位机去重 | 同上 → `OtaCan_IsCurrentFw()` |
| 下位机收帧落盘 | 同上 → DATA 分支（第 533~627 行） |
| 下位机收尾 | `APP/Application/App/Boot_Loader/Boot_Loader.c` → `Boot_Loader_Finish()` |
| Boot 检查标志与跳转 | `Recieve/Application/App/Boot_Loader/Boot_Loader.c` → `Boot_Loader_BootWindow()` / `Boot_Loader_JumpToApp()` |
| 搬运与回滚 | `Recieve/Application/BSP/OTA/ota_apply.c` → `OtaApply_CheckAndApply()` / `ApplyPending()` / `ApplyRollback()` |
| CAN ID 与波特率 | 两侧 `Application/BSP/CAN/can_drv.h` |
| 槽 A 布局 | `host_computer_C8T6/Application/BSP/OTA/ota_slot.h` |
| 下位机 W25Q 布局 | `APP/Application/BSP/OTA/ota_w25q.h` |
| 更新标志 | `APP/Application/BSP/OTA/ota_flag.h` |
| 串口尾部结构 | `host_computer_C8T6/Application/BSP/OTA/ota_param.h` |
| 编译验证 | `Tools/verify_build.py` |
| 逐次改动原始记录 | `CHANGELOG.md` |
