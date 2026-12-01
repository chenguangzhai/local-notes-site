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
created: 2026-12-01
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6\Boot_Loader_c8t6
---

# C8T6 BootLoader OTA 总览

`HAL/STM32F103C8T6/Boot_Loader_c8t6/`：STM32F103C8T6 的**两级 OTA 完整方案**——上位机经 CAN 下发固件，下位机先落盘外部 W25Q64，Boot 再搬运进片内 Flash，支持失败自动回滚与人工回滚。全链路已实机验证通过（握手、去重、分帧下发、落盘、搬运、确认、KEY2 回滚、崩溃自动回滚），端到端 22444B / 4489 帧零丢帧，CRC 在 reply / W25Q / 搬运后 / 源 bin 四处一致（`0x895B7C68`）。

这是 [[ZET6 Boot_Loader IAP 升级系统]]（串口 IAP）之后的第二代：通道换 CAN，落盘从「直接写片内」改为「先片外、后搬运」，新增标志状态机 + 备份回滚。与只练分层的 [[Boot_Loader 分层模板]] 在同一演进线上。

## 三个角色

| 角色 | 工程 | 地址 | 职责 |
|---|---|---|---|
| **Boot** | `Recieve/` | `0x08000000`，20KB | 上电查标志 → 搬运/回滚 → 跳 App；纯 UART 救砖通道兜底 |
| **App** | `APP/` | `0x08005000`，44KB | KEY1 发起查询、去重、CAN 分帧收 bin 写 W25Q、KEY2 人工回滚、启动时确认+备份 |
| **上位机** | `host_computer_ZET6/` | 独立板 `0x08000000` | 串口收 bin 进槽 A → CAN 应答查询 → 从槽 A 分帧发送 |

Boot 与 App 的职责分界一句话：**App 只写片外（W25Q），片内 Flash 只有 Boot 摆弄**。App 链接在 `0x08005000`，自己擦写自己所在的 bank 必 HardFault——这是架构约束，不是习惯。

## 端到端升级时序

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

## 数据流全景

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

## 分区布局（两块板各自的 W25Q，别混）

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

## 异常分支（这套设计的真正价值）

- **App 在确认前崩溃**（掉电、跑飞、HardFault）：标志停在 `APPLIED`，下次开机 Boot 从备份区恢复旧固件。实机测过：装入 23128B 测试固件故意 HardFault → 自动恢复 22444B 正式版。
- **搬运失败**：标志保持 `PENDING`，下次上电重试，不跳半截固件。
- **KEY2(PA1) 人工回滚**：写 `APPLIED` 标志后复位，走 Boot 同一条恢复链路。注意语义：备份 = 「最近一次确认过的固件」，刚升级完按 KEY2 只是重搬同一份，**不能退回上一版**。
- **下载中断电**：固件区写坏了也只影响 W25Q 上的候选固件，片内正在跑的系统毫发无损——「下载与执行分离」是架构级安全。
- **无看门狗**：崩溃后仍需人工复位，Boot 在下次开机时才回滚。

## 关键设计点

1. **两级搬运**：下载只碰片外，搬运在 Boot 里做完+校验才置 `APPLIED`——App 永远不会在自己运行时擦写自己。
2. **标志状态机**（`PENDING → APPLIED → 擦除`）是 Boot/App 的交接文书，详见 [[C8T6 OTA 标志状态机与备份回滚]]。
3. **块级 ACK 流控**（16 帧 × 5B = 80B/块）：块间静默窗正好容纳 W25Q 扇区擦写（最坏 400ms），FIFO 不会溢出，详见 [[C8T6 App CAN 升级会话]]。
4. **去重在下位机**：REPLY 带 len+crc，与片内比对一致就整场跳过，不碰 W25Q。
5. **CAN 配置**：125 kbit/s，PSC=16 / BS1=15TQ / BS2=2TQ，采样点 88.9%。改速率须三处同步（`.ioc` / `can.c` / `can_drv.h`，两侧都改）。

## 硬件接线（下位机板）

| 外设 | 引脚 |
|---|---|
| W25Q64 | SPI1（PA5/PA6/PA7）+ PB0(CS) |
| CAN | PB8/PB9，收发器 STB(PB7) 必须拉低 |
| KEY1 / KEY2 | PA0 / PA1，按下保持低电平 |
| 串口 | 日志口 115200 |

## 相关

- 拆解：[[C8T6 Boot 启动与跳转]] · [[C8T6 OTA 标志状态机与备份回滚]] · [[C8T6 App CAN 升级会话]] · [[C8T6 W25Q 落盘与校验]] · [[ZET6 上位机与双C8T6 改造方向]]
- 同系列：[[STM32F103C8T6 工程总览]] · [[ZET6 Boot_Loader IAP 升级系统]] · [[Boot_Loader 分层模板]]
