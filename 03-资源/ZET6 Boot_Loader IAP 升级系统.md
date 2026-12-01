---
type: 参考
tags:
  - 参考工程
  - STM32
  - IAP
  - Bootloader
  - OTA
  - Python
created: 2026-11-19
updated: 2026-11-20
source: D:\All_projects\STM32_Project\HAL\STM32F103ZET6\Boot_Loader
---

# ZET6 Boot_Loader IAP 升级系统

## 干了什么

`HAL/STM32F103ZET6/Boot_Loader/`：**完整实现的串口 IAP/OTA 系统**，含四个子目录：`Boot_Loader/`（bootloader 本体）、`Application/`（App 模板）、`Tools/SerialAssist/`（工程专用上位机，Python）、`参考/`（Recieve 参考工程 + 原理图）。这是 [[Boot_Loader 分层模板]]（C8T6 版只练分层结构、IAP 未实现）的完成态。2026-11-20 真机跑通**全自动 OTA**：选 bin → SWD 复位 → 分块发送 → 落盘对账 → 复位跳新固件，全程不碰板子。

## Flash 分区（F103xE 大容量，页 = 2KB）

- `0x08000000 ~ 0x08007FFF`：bootloader 32KB
- `0x08008000 ~ 0x0807FFFF`：App 480KB（`APP_ADDR`）
- 分区只在 `flash_app.h` 的宏里定义，改分区只改一处

## Bootloader 流程（`Boot_Loader/Core/Src/main.c`）

1. `PrintResetCause()`：读 RCC->CSR 打印复位来源（POR/PIN/SFT/IWDG…）并清标志——用来区分「按键抖动多次复位」和「固件循环重启」
2. App 有效（`Boot_Loader_AppValid`）时开 **OTA 等待窗口**（`OTA_WAIT_MS`）：窗口内收到串口数据 → 留下升级；无数据 → 跳转 App。App 无效（空片）则无限等待固件
3. 升级循环：`Uart_Read` → `Ota_Feed`（攒满 2KB 自动擦一页写一页）；2 秒无新数据（`OTA_IDLE_FLUSH_MS`）→ `Ota_Flush` 写出不足一页的尾巴，否则「固件总是少最后一段」

## 关键模块

- **`Boot_Loader.c`**：
  - App 有效性 = 读两个 32 位字：初始 SP 必须落在 SRAM 区（`0x200xxxxx`）、复位向量必须在 Flash 区且带 Thumb 位；空白 Flash 全 0xFF 天然过不了
  - `JumpToApp` 七步清理（注释逐条解释了少一步的症状）：关总中断 → 停 SysTick → NVIC ICER/ICPR 全清 → `HAL_UART_AbortReceive` 停 DMA → 提前设 VTOR → `__set_MSP` 换栈 → 开中断跳转
- **`ota_app`**：只管「攒页 + 落盘」，`Ota_Init/Feed/Flush` 三件套；写失败会**锁死**（不再碰 Flash，防止反复擦写耗光寿命），须重新 `Ota_Init`
- **`flash_app`**：最简擦/写（先擦后写、页首对齐、半字写入、奇数长度补 0xFF），明确警告别擦 0x08000000 起的 32KB boot 区

## Application 子工程（App 模板）

- **向量表重定位 `SCB->VTOR = APP_ADDR` 放在 `HAL_Init()` 之前**——注释说明：HAL_Init 开 SysTick 时若 VTOR 还指着 0x08000000，SysTick 会跑进 boot 的向量表
- 含 W25Q128 自检（SPI2、片选 PB12、JEDEC ID 0xEF4018、擦扇区 0 写读回验），为外部 Flash 暂存固件留的 BSP

## Tools/SerialAssist 专用上位机（替代 SSCOM）

Python tkinter + pyserial，专治通用串口助手做不了 OTA 的痛点：

- **复位必须走 SWD，不是 DTR**——本机 COM 口是 DAP-Link（`VID_1FC9`，`interface: cmsis-dap`）的 CDC 虚拟串口，DTR/RTS 不接 NRST，脉冲是空操作。改调 EIDE 自带 OpenOCD：`-f interface/cmsis-dap.cfg -f target/stm32f1x.cfg -c "init; reset run; shutdown"`，约 0.44s 一次干净单脉冲（日志只出一组 `[rst] PIN/SFT`，按键抖动会出 2~3 组）
- **发完不能立刻复位**：不足一页的 tail 要等 boot 的空闲超时（约 3.5s）才落盘，提前复位 `sum` 停在页边界（14336 ≠ 14868）。正确做法是轮询已落盘字节数 == 文件大小再复位
- 解析 `[ota] page/tail ... sum: N` 还原真实进度，文件大小 vs `sum` 自动对账；日志按 `[boot]/[ota]/[rst]/ok/FAIL` 着色
- 固件分块发送（实测稳定组合：块 256B + 延时 1ms）；丢数据报 `✗ 少 N B` 时把延时调到 2ms
- 配套决策：固件串口日志改**纯 ASCII**（源码 UTF-8 汉字 3 字节被 SSCOM 按 GBK 2 字节拆 → `寮曡剼` 乱码，注释保留中文不受影响）
- PyInstaller 打包 exe 的两个坑：`--hidden-import serial.tools.list_ports_windows` 漏了则端口列表永远为空且不报错；onefile 下 `__file__` 指向临时目录，配置路径必须用 `sys.executable` 所在目录，否则每次关窗配置丢失

## 值得留意的点

- 全部设计决策写在源码注释里（为什么攒满页再写：擦 20~40ms vs 写 1~2ms，每 256B 就擦一次会慢 8 倍且寿命砍 1/8）
- `board.c` 的 `Board_Millis` / `Timer_Timeout` 与 C8T6 版 [[Boot_Loader 分层模板]] 同源（BSP 分层 + 节拍抽象）
- OTA 完成后 boot 停在循环里等复位，不做自动跳转/软复位——目前由上位机补一次 SWD 复位；彻底做法是 boot 侧实现「收完 → 校验 → 主动跳转」
- 分区改动要**五处同步**（16K→32K 时的清单）：boot 链接脚本、`flash_app.h::BOOT_SIZE`、App 链接脚本、App `main.c::APP_ADDR`（必须与 ORIGIN 一致否则一进中断即 HardFault）、`.eide/eide.yml` 的 `baseAddr`（漏改按 bin 烧录会写错地址）；烧录顺序必须先 boot 后 App
- 真机验证时间线（14,868 B）：5.5s 落盘一致 → 6.0s 升级完成 → 9.1s `[boot] jump to app` + W25Q 五项全过——第一次证明写进去的固件真的能启动

## 相关

- [[Boot_Loader 分层模板]]（C8T6 前身，仅分层练习）· [[STM32F103ZET6 工程总览]] · [[template_c8t6 起步模板]]
