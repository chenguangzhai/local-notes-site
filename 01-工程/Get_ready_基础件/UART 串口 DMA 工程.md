---
type: 模块
tags:
  - STM32
  - UART
  - DMA
created: 2026-11-19
source: D:\All_projects\Get_ready\UART
---

# UART 串口 DMA 工程

`Get_ready/UART/`：STM32F103C8T6 CubeMX + CMake(EIDE) 串口驱动验证工程，是全工程串口层的底座。

## 硬件配置

- USART1 (PA9/PA10) = 日志输出，无 DMA
- USART2 (PA2/PA3) = 业务口，RX DMA 循环模式（DMA1_Channel6）
- 模块文件：`Hardware/UART/{uart_app.c, uart_app.h}`（早期 7 个文件已删，备份在 `_backup_20261029/`）
- 链接脚本 `_Min_Stack_Size = 0x800`（在 CubeMX → Project Manager → Linker Settings 改，否则重新生成会被覆盖回 0x400）

## 关键设计决策（2026-10-29）

1. **不用 `HAL_UART_Receive_DMA`**：HAL 出错时会进入中断风暴。改为手动 `HAL_DMA_Init` + 置 `CR3.DMAR` + IDLE 中断收帧。
2. **DMA 循环模式手动算 `pos`**：`pos = NDTR` 反推写指针，软件维护 `wr_total/rd_total` 单调计数。
3. **必须开 `UART_IT_ERR` 并清 ORE**：否则溢出后 RX 永久卡死。
4. **`UART_PORT_USE_IDLE_IRQ` 编译开关**：中断收帧 / 轮询收帧可切换。
5. 后续演进为**通道号接口**（`UART_LOG/UART_AT/UART_MB`），上层 Middle 层不再直接见 `huart2`，见 [[Get_ready 修改日志]] 11-06。

## 踩过的坑

- `printf("%s")` 回显会在二进制 0x00 处截断 → 用 `Uart_Write` 直写
- `wr_total/rd_total` 错位导致读到旧数据（10-30）
- **`Uart_FlushRx()` 只清计数不前移读指针**（11-18 重大 bug）：重连时旧字节残留污染新帧，表现为 MQTT CONNACK 返回非法码 13。修复：`s_rd[ch] = (s_rd[ch] + s_used[ch]) & mask`

## 相关

- [[ESP8266 AT 状态机]] · [[Modbus RTU 主站]] · [[Get_ready 项目总览]]
