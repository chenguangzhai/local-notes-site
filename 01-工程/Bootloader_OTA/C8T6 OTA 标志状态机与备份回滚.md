---
type: 参考
tags:
  - STM32
  - Bootloader
  - OTA
  - 状态机
  - 回滚
  - W25Q64
  - C8T6
created: 2026-12-01
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6\Boot_Loader_c8t6\Recieve\Application\BSP\OTA
---

# C8T6 OTA 标志状态机与备份回滚

Boot 与 App 是两段各自独立运行的固件，靠 W25Q `0x000000` 扇区里的一张 20 字节**更新标志**交接工作。标志带着 `state` 字段构成状态机，配上 `0x200000` 的备份区，就是整套 OTA 可靠性的全部来源。代码两侧各有一份**逐字相同**的副本（`ota_flag.c/.h`、`ota_backup.c/.h`），改一边必须同步另一边——不同步的症状只是「永远不搬运」，不报错、极难查。

## 标志结构（OtaUpdateFlag_t，20 字节）

| 字段 | 含义 |
|---|---|
| `magic` | `0x54445055`（"UPDT" 小端），全 0xFF 空片不会命中 |
| `length` | 固件字节数（校验 1 ~ 1MB） |
| `crc32` | 固件区 `[0x100000, +length)` 的 CRC32 |
| `state` | `PENDING(1)` / `APPLIED(2)` |
| `self_crc` | **前 16 字节**的 CRC32，防「擦了还没写完」的半成品 |

`self_crc` 为什么要存在：擦标志→写标志之间断电，扇区里是写了一半的内容。光看 magic 会误判成有效标志，Boot 就会去搬一份可能不完整的固件；self_crc 认出这种半成品直接判 `BAD`。

## 状态机全貌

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

## Boot 侧分流：OtaApply_CheckAndApply

```mermaid
flowchart TD
    A["OtaFlag_Read"] --> B{"成色?"}
    B -->|"EMPTY 全0xFF"| C["返回 NOFLAG, 什么都不碰"]
    B -->|"BAD: magic/self_crc/state/length 不对"| D["打日志跳过, 返回 ERR"]
    B -->|"OK"| E{"state?"}
    E -->|"PENDING"| F["ApplyPending"]
    E -->|"APPLIED"| G["ApplyRollback"]
```

### PENDING 分支（装新固件）

```mermaid
flowchart TD
    A["1. 查备份是否可用(只打日志,<br/>备份动作在 App 确认时做)"] --> B["2. CopyAndVerify:<br/>W25Q 0x100000 → 片内 0x08005000"]
    B --> C["按 1KB 页: 读 W25Q → 擦页 → 写半字"]
    C --> D{"整段搬完<br/>Crc32_Flash == flag.crc32?"}
    D -->|"No"| E["返回 ERR, 标志保持 PENDING<br/>下次上电原样重试"]
    D -->|"Yes"| F["OtaFlag_SetState(APPLIED)<br/>等 App 确认"]
```

关键顺序：**搬完、校验过，才许改状态**。校验不过标志原地不动，重试成本只是一次搬运，绝不留下「写了半截还标成功」。

### APPLIED 分支（回滚）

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

## 备份区：头必须最后写

备份区结构：`0x200000` 独占扇区放 16B `OtaBackupHeader_t`（magic/length/crc32/self_crc），`0x201000` 起放数据。写序是整套设计里最讲究的一段：

```mermaid
flowchart TD
    A["OtaBackup_SaveFromFlash(flash_addr, length)"] --> B["1. 按 length 擦够 4KB 扇区"]
    B --> C["2. 逐 256B: 片内 memcpy → W25q_Write<br/>同步累计 CRC"]
    C --> D["3. 从 W25Q 整段读回再算 CRC<br/>与写前算的比对 —— 不信自己写的"]
    D -->|"不一致"| E["返回 BAD, 不写头<br/>备份视为不存在"]
    D -->|"一致"| F["4. 擦头扇区 → 写头<br/>头存在 = 备份完整可用"]
```

**头存在 == 备份完整**，与 `ota_flag` 的「标志最后写」是同一个洞见：把「完整性凭证」放在最后一步，中途断电只会得到一个「不存在」的干净状态，不会得到一个「看起来存在但内容残缺」的陷阱。

写成本：约 16KB 数据 + 1 头扇区，每个扇区擦 45ms，共约 225ms，只在升级确认时发生一次。

## 备份语义与 KEY2 人工回滚

App 启动时（`APP/main.c`）的确认序列：

1. 标志是 `APPLIED` → 说明「我是刚装上的新固件，此刻能跑起来已经证明了自己」→ 把**当前片内固件**（长度取标志里的）备份到 `0x200000`。
2. 无论备份成败，擦标志 = 确认。

由此得到两个必须记住的语义：

- **备份 = 最近一次确认过的固件**，不是「上一版」。升级 v3 并确认后备份区就是 v3 自己；这时按 KEY2 只是把 v3 重搬一遍（用来验证回滚链路），**不会退回 v2**。要退上一版得改备份时机（在装新版前先备份旧版）。
- **KEY2(PA1) 的实现**（App 里不能直接搬——App 正在自己取指的 bank 上擦写必 HardFault）：先校验备份头+数据 CRC，过了才写标志 `APPLIED` 再 `HAL_NVIC_SystemReset()`，复用 Boot 已验证的回滚链路。备份坏则不写不复位——「fail-safe 优先于一定回滚」。

## 实机验证记录

| 场景 | 结果 |
|---|---|
| 正常升级 | 22444B / crc `0x895B7C68`，四处 CRC 一致，`[app] confirmed` |
| KEY2 人工回滚 | `ROLLBACK: restoring 22444B` → crc 一致 → `rollback done` |
| 崩溃自动回滚 | 故意 HardFault 的 23128B 测试固件 → 下次开机恢复 22444B 正式版 |
| 首测偶发 | `[apply] flag BAD, skip` 重跑即好——判为 SWD 复位抢在标志写稳定前的时序，未改代码 |

已知边界：无看门狗，崩溃后需**人工复位**，Boot 在下次开机才回滚；这叫「崩溃自动回滚」，不叫「崩溃自动重启」。

## 相关

- [[C8T6 BootLoader OTA 总览]] · [[C8T6 Boot 启动与跳转]] · [[C8T6 App CAN 升级会话]] · [[C8T6 W25Q 落盘与校验]]
