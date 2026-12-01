---
type: 参考
tags:
  - 参考工程
  - STM32
  - FreeRTOS
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6_RTOS\00_examples
---

# 00_examples FreeRTOS 裸移植最小模板

## 干了什么

学习 FreeRTOS 内核移植的最小模板。不用 CubeMX 中间件、不用 CMSIS 封装，内核源码手工放在 `Systeam/FreeRTOS/`（目录名系 "System" 拼写错误，沿用未改）。全工程只做一件事：一个任务里 500ms 周期翻转 LED。

## 用到的东西

- FreeRTOS V11.3.1 手工移植（`Systeam/FreeRTOS/` 下 inc/src，heap_4，Cortex-M 端口）
- 原生 API：`xTaskCreate` / `vTaskDelay` / `vTaskStartScheduler`，直接在 `main()` 里启动调度器
- TIM1 作 HAL 时基（SysTick 让给 RTOS tick）
- `Hardware/` 下有 Key/LED/Buzz 驱动，实际只用了 LED；`user/` 为空目录预留扩展

## 值得留意的点

- `FreeRTOSConfig.h` 是带完整注释的官方模板（configCPU_CLOCK_HZ=72MHz、configTICK_RATE_HZ=100），适合逐项学习配置
- 内核版本（V11.3.1）比 CubeMX 自带的 V10.3.1 新，与 [[00_cubemx_rtos_examples RTOS API 学习示例]] 对照可看出「手工移植」与「CubeMX 集成」两条路线
- 无任务间通信，纯单任务，是验证移植是否成功的最小用例

## 相关

- [[STM32F103C8T6_RTOS 工程总览]] · [[00_cubemx_rtos_examples RTOS API 学习示例]] · [[外设 Demo 合集]]
