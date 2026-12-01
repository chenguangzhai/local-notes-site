---
type: 参考
tags:
  - 参考工程
  - STM32
  - 传感器
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6\Environment_Collect
---

# Environment_Collect 环境采集工程

`HAL/STM32F103C8T6/Environment_Collect/`：**多传感器环境采集 + LoRa 上报节点**，采集端完整项目（不带显示，专注数据链路）。

## 干了什么

- 周期采集：PM2.5（DC01 串口）、温湿度（AHT20）、温度/气压/海拔（BMP280）、风速/风向（ADC PA0/PA1 计算）、光照（BH1750）
- TIM2 中断置 `Read_DataFlag`，主循环按标志读数据 → `LORA_Send()` 经 USART2 上报
- LoRa 帧格式：3 字节定点头（目标地址高/低 + 信道）+ 有效载荷，UART 透传式

## 用到的外设

- ADC1/ADC2 + DMA、I2C1（PB6/PB7）、TIM2、USART1 PA9/PA10（调试）、USART2 PA2/PA3（LoRa）、USART3（DC01）

## 模块结构

`Hardware/`：ADC（风速风向）/ AHT20_BMP280 / DC01 / LORA 等

## 值得留意的点

- 传感器集合最齐全的「采集端」参考，驱动与 [[LORA 与 ESP01S 无线上报工程]]、[[环境传感器显示系列 ADC-DC01-RS485]] 同源，本笔记是这条演进链的采集端定型版
- 风速风向换算逻辑在 `MYADC.c`，同 [[C8T6_WIFI_Damo 参考工程]]

## 相关

- [[STM32F103C8T6 工程总览]] · [[BH1750 光照驱动]] · [[LORA 与 ESP01S 无线上报工程]]
- [[Environment_Collect RTOS 环境采集工程]]（RTOS 化后继版：三任务 + 消息队列重构采集/上报）
- [[F407 Environment_Display 宿主机工程]]（LoRa 上报的接收端：F407 宿主机显示 + 报警 + 转上云）