---
type: 参考
tags:
  - 参考工程
  - STM32
  - FreeRTOS
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6_RTOS\00_cubemx_rtos_examples
---

# 00_cubemx_rtos_examples RTOS API 学习示例

## 干了什么

CubeMX + CMSIS-OS2（FreeRTOS V10.3.1 ST 中间件）的 RTOS API 练习集。当前启用的是「任务动态生命周期」示例：

- defaultTask 轮询按键：KEY_1 按下 → `xTaskCreate` 动态创建 LED_Task（保存句柄、判空防重复创建）；KEY_2 长按（KEY_HOLD）→ `vTaskDelete` 删除任务并熄灭 LED
- 另有注释掉的示例：3 个 `OLED_PrintfTask` 实例共用同一任务函数，通过结构体参数 `TaskPrintInfo`（X/Y/字号/字符串）区分，各自在 OLED 的一行上计数——「参数化任务实例化」模板

## 用到的东西

- CMSIS-OS2：`osThreadNew` / `osEventFlagsNew` / `osKernelStart`；原生 API：`xTaskCreate` / `vTaskDelete` / `vTaskDelay`
- 按键状态机由 TIM2 中断驱动（`Key_Tick` 挂在 `HAL_TIM_PeriodElapsedCallback`），支持 SINGLE/DOUBLE/LONG/REPEAT/HOLD 五种事件；按键引脚 PA11/PA12/PA15/PB3
- SSD1306 OLED 软件 I2C（PB8/PB9）、LED、Buzz、USART1
- TIM4 作 HAL 时基

## 值得留意的点

- `Key_Check` 读后清标志（KEY_HOLD 例外、持续保持），适合在任务里轮询消费；中断只置标志，不直接操作任务
- `OLED_PrintfTask` 里用 static 变量 `i` 做显示互斥是简化演示，多任务真抢 OLED 时应换互斥锁
- `main.c` 残留 BMP280/AHT20/DC01/MYADC/ESP8266 初始化的注释痕迹——从环境采集谱系分叉出来做 RTOS 练习的底子
- 与 [[00_examples FreeRTOS 裸移植最小模板]] 互为对照：CubeMX 集成 vs 手工移植

## 相关

- [[STM32F103C8T6_RTOS 工程总览]] · [[外设 Demo 合集]] · [[Environment_Collect 环境采集工程]]
