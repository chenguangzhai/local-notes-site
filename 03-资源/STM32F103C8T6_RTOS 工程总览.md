---
type: MOC
tags:
  - MOC
  - STM32
  - FreeRTOS
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6_RTOS
---

# STM32F103C8T6_RTOS 工程总览

`D:\All_projects\STM32_Project\HAL\STM32F103C8T6_RTOS\` 共 3 个工程（2026-11-19 扫描）：从 FreeRTOS 学习模板到 RTOS 化的环境采集节点，是裸机工程 [[STM32F103C8T6 工程总览]] 的姊妹集。

## 工程索引

1. [[00_examples FreeRTOS 裸移植最小模板]] —— 手工移植 FreeRTOS V11.3.1，单任务闪灯，最小起步模板
2. [[00_cubemx_rtos_examples RTOS API 学习示例]] —— CubeMX + CMSIS-OS2，动态创建/删除任务、参数化任务实例、按键事件驱动
3. [[Environment_Collect RTOS 环境采集工程]] —— [[Environment_Collect 环境采集工程]] 的 RTOS 化：三任务 + 消息队列实现采集/上报分离，本目录核心工程

## 共性

- 均为 STM32F103C8T6 + HAL，CubeMX `.ioc` 配置，CMake + EIDE 构建
- FreeRTOS 占用 SysTick 后，HAL 时基改由硬件定时器承担（00_examples 用 TIM1，另两个用 TIM4）
- 传感器与裸机演进线同源（[[环境传感器显示系列 ADC-DC01-RS485]] → [[LORA 与 ESP01S 无线上报工程]] → [[Environment_Collect 环境采集工程]]），本目录是把同一套驱动搬进 RTOS 重构

## 相关

- [[STM32F103C8T6 工程总览]]（裸机姊妹集）· [[外设 Demo 合集]] · [[template_c8t6 起步模板]]
