---
type: 参考
tags:
  - STM32
  - Bootloader
  - IAP
  - OTA
  - C8T6
created: 2026-12-01
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6\Boot_Loader_c8t6\Recieve
---

# C8T6 Boot 启动与跳转

Boot（`Recieve/` 工程，`0x08000000`，20KB）是整套 OTA 的执行者：上电先查更新标志决定搬不搬运，再决定跳不跳 App，全程留一条串口救砖通道。主链路在 `Boot_Loader.c` 的 `Boot_Loader_BootWindow()`，与 [[ZET6 Boot_Loader IAP 升级系统]] 的 Boot 同源，但多了「查标志→搬运」一段。

## 上电决策树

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

## AppValid：什么算「看起来能跑」

只读 app 首两个 32 位字，不执行代码，对空白区也安全（`Boot_Loader_AppValid()`）：

| 判据 | 条件 | 拦住什么 |
|---|---|---|
| 初始 SP | `(sp & 0xFFFE0000) == 0x20000000` | SP 必须落在 SRAM |
| 复位向量 | `(rv & 0xFF000000) == 0x08000000` | 入口必须在 Flash |
| Thumb 位 | `rv & 1 == 1` | 缺 Thumb 位跳过去直接 HardFault |

全 0xFF 空片天然过不了——三个条件任一不满足就留在 OTA 等下载。

## JumpToApp：跳转前的七步清理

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

核心洞见：**CPU 只是把 PC 指过去，Boot 留下的东西全都还在**——SysTick 还在数、DMA 脱离 CPU 独立搬运、VTOR 还指着 Boot、MSP 还是 Boot 的栈。少清一项，症状都是「跳过去能跑几秒然后莫名其妙死」。这是 [[ZET6 Boot_Loader IAP 升级系统]] 里同一套七步的 SPI1 版（参考工程是 SPI2，本板 W25Q64 挂 SPI1，DeInit 对象不同）。

## 串口救砖通道（Boot 的 OTA 落盘）

App 无效或窗口期收到串口数据时，Boot 停在主循环收 bin，落盘走 `ota_app.c`（**写片内** Flash，与 App 侧写 W25Q 的 `ota_w25q` 是两套，对比见 [[C8T6 W25Q 落盘与校验]]）：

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

## 片内 Flash 三条硬件铁律

1. 写前必须先擦（Flash 只能 1→0，变回 1 只能整页擦）。
2. 擦除最小单位 = 1KB 页（C8T6 中容量），必须给页首地址。
3. 写按半字 = 2 字节，地址必须偶数；奇数长度补 0xFF 凑半字。

擦写期间 F1 单 bank 停 CPU 取指（20~40ms/页），但 UART DMA 仍在收——1KB 环缓冲在 115200 下约扛 460 字节，主机一口气灌 44KB 仍可能溢出，所以要分包慢发。

## 相关

- [[C8T6 BootLoader OTA 总览]] · [[C8T6 OTA 标志状态机与备份回滚]] · [[C8T6 W25Q 落盘与校验]]
- 前代：[[ZET6 Boot_Loader IAP 升级系统]]
