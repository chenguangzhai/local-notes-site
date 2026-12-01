---
type: 参考
tags:
  - 参考工程
  - STM32
  - 传感器
created: 2026-11-19
source:
  - D:\All_projects\STM32_Project\HAL\STM32F103C8T6\ADC
  - D:\All_projects\STM32_Project\HAL\STM32F103C8T6\DC01
  - D:\All_projects\STM32_Project\HAL\STM32F103C8T6\RS485
---

# 环境传感器显示系列 ADC-DC01-RS485

三个**同源代码的迭代版本**：本地 LCD 显示环境数据，逐步加传感器。合并为一篇笔记，不必分开查。

## 各版本差异

| 工程 | 新增内容 |
| ---- | -------- |
| `ADC/` | 基础版：LCD + BMP280 + AHT20 + DC01(PM2.5) + MYADC(风速风向)，PA0/PA1 ADC 输入 |
| `DC01/` | 同 ADC 版，重点打磨 DC01 粉尘传感器 UART 中断接收（`DC01_Get_PM2_5()`） |
| `RS485/` | 再加 **RS485 总线接口**（USART + 方向控制），自定义帧轮询，**无 Modbus 协议栈** |

## 共同功能

- 读 PM2.5、温湿度、气压、风速风向 → TFTLCD 分区显示
- 外设：ADC1/ADC2、I2C1 PB6/PB7、TIM2、USART1 PA9/PA10、USART2/USART3、PC13 LED

## 值得留意的点

- 这条链是「本地显示」路线；无线路线见 [[LORA 与 ESP01S 无线上报工程]]，最终汇流到 [[Environment_Collect 环境采集工程]]
- 若需要真正的 Modbus 主站实现，用 [[Modbus RTU 主站]]（Get_ready 里的版本更完整），不要参考 RS485 这份

## 相关

- [[STM32F103C8T6 工程总览]] · [[外设 Demo 合集]]