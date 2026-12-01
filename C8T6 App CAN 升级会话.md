---
type: 参考
tags:
  - STM32
  - OTA
  - CAN
  - 状态机
  - C8T6
created: 2026-12-01
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6\Boot_Loader_c8t6\APP
---

# C8T6 App CAN 升级会话

App（`APP/` 工程）的 CAN 会话层负责升级的「下载段」：KEY1 发起查询、去重、分帧收数据落盘 W25Q、写标志、KEY2 人工回滚。代码集中在 `APP/Core/Src/main.c`，协议定义、块级流控、状态机都是在这里手写的（原设计的 ISO-TP/UDS 被砍成五种 opcode 的极简帧，差异见 [[C8T6 BootLoader OTA 总览]] 提到的方案文档 §14.6）。

## CAN 配置与 ID

| 项 | 值 |
|---|---|
| 速率 | **125 kbit/s**（PSC=16，BS1=15TQ，BS2=2TQ，SJW=1TQ，采样点 88.9%） |
| ID 方向 | `0x601` = 上位机→下位机，`0x581` = 下位机→上位机（UDS 惯例 `0x600/0x580 + node_id`） |
| 过滤器 | C8T6 只放行 `0x601`（精确匹配） |
| 引脚 | PB8/PB9，收发器 STB(**PB7**) 必须拉低 |

注意**发起方反转**：QUERY 是下位机在 `0x581` 上先发的，但方向约定没变——消息类型靠帧内 opcode 区分，两侧过滤器一行不用改。改速率必须三处同步：`.ioc` 的 `CAN.Prescaler` + `can.c` + `can_drv.h` 的 `CANDRV_EXPECT_BAUD`（少一处 `CanDrv_Init()` 返回 -6）。

## 帧格式（全部 8 字节标准帧）

| opcode | 名称 | 方向 | 载荷 |
|---|---|---|---|
| `0x10` | QUERY | C8T6→ZET6 | `B1`=版本，`B2~B7` 保留 |
| `0x11` | REPLY | ZET6→C8T6 | `B1`=有/无(1/0)，`B2B3`=len(uint16 LE)，`B4~B7`=crc32(LE) |
| `0x12` | UPDATE_REQ | C8T6→ZET6 | 回显 len + crc（上位机校验一致才发，防槽 A 被中途覆盖发错版本） |
| `0x13` | DATA | ZET6→C8T6 | `B1B2`=seq(uint16 LE)，`B3~B7`=**5B 数据** |
| `0x14` | ACK | C8T6→ZET6 | `B1B2`=已收最后一帧 seq，`B3`=0 正常/非 0 中止 |

为什么每帧只装 5 字节：CAN 上限 8 字节，B0 给 opcode、B1B2 给 seq，剩下恰好 5B。分帧数 = `ceil(len/5)`（22444B → 4489 帧）。

## 会话状态机（三态）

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

## DATA 帧处理：块级 ACK 流控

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

## 去重：不下载已经有的

收到 `0x11 REPLY(YES)` 后，先 `Crc32_Flash(0x08005000, len)` 与 REPLY 的 crc 比对（片内 XIP 直接解引用；W25Q 那种 SPI 外挂才不能这么读）。一致 → 打「已是当前固件，跳过下载」，整场结束，W25Q 一个字节都不碰。长度闸门：0 或 >44KB（`OTA_CAN_APP_MAX=45056`）直接拒收，防 CRC 越界读。

## 按键：防抖 + 边沿锁存

KEY1(PA0)/KEY2(PA1) 浮空输入、按下为低。为什么不直接读电平：机械抖动几毫秒内反复跳变会发一串查询帧；按住不放电平持续为低，靠 `s_key*_fired` 锁存保证只触发一次，松开（电平变化）才解锁。稳定 50ms 才确认。下载中（RECEIVING）两个键都不响应，防状态机被打断。

KEY2 语义与实现见 [[C8T6 OTA 标志状态机与备份回滚]]——写 `APPLIED` 标志后复位，不在 App 里直接搬。

## 实机数据

| 项 | 结果 |
|---|---|
| 端到端 | 22444B / crc `0x895B7C68` / 4489 帧，零丢帧 |
| 字节自洽 | `20480 + 1964 = 22444`（末帧裁剪生效） |
| 去重 | reply YES → 跳过下载，不碰 W25Q |
| 物理层 | 125k 飞线 `ESR=0x00000000`，TEC/REC/LEC 全 0 |

物理层排错经验（血泪版）：「对端报 tx OK + 本端一帧收」并不矛盾——CRC 过就会发 ACK，但自己驱动显性时读不回 RXD 会把整帧丢掉（`LEC=5` 几乎总指向收发器回读路径，本项目根因是坏的 VP230 模块）。飞线 125k 对边沿敏感，出现 `LEC≠0`/REC 上涨就回退 25k（PSC=80）。

## 相关

- [[C8T6 BootLoader OTA 总览]] · [[C8T6 OTA 标志状态机与备份回滚]] · [[C8T6 W25Q 落盘与校验]] · [[ZET6 上位机与双C8T6 改造方向]]
- 驱动层：`can_drv.c/.h`（CubeMX 管位时序与模式，驱动只做过滤器/收发/读回校验/自测）
