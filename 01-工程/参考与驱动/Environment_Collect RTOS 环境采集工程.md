---
type: 参考
tags:
  - 参考工程
  - STM32
  - FreeRTOS
  - 传感器
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6_RTOS\Environment_Collect\1.0
---

# Environment_Collect RTOS 环境采集工程

## 干了什么

[[Environment_Collect 环境采集工程]]（裸机主循环版）的 RTOS 化重构：7 路传感器周期采集 + LoRa 上报，拆成「采集 / 上报 / 监控」三任务 + 消息队列，是本目录的核心工程。

## 任务架构（CMSIS-OS2 + FreeRTOS V10.3.1）

- **ReadTask**（AboveNormal，3s 周期）：`vTaskDelayUntil` 周期采集，`Read_Data()` 读完 7 路传感器后打包成 `SensorData_t` **值拷贝**快照投入 `sensorQueue`（深度 2，满则丢弃、绝不阻塞采集）
- **CommTask**（BelowNormal）：`osMessageQueueGet` 永久阻塞等数据，入队即唤醒、上报节奏自动跟随采集；双路输出——LoRa 上报（USART2 9600，帧格式与裸机版兼容）+ USART1 115200 printf 本地核对
- **MonitorTask**（Normal）：每 5s 打印堆余量（free / min-ever）+ `vTaskList` 任务状态表
- **LEDTask**：500ms 翻转心跳

## 用到的东西

- 外设：I2C1（AHT20 + BMP280 + BH1750）、USART2（LoRa 透传模组）、USART3（DC01 PM2.5）、USART1（调试）、ADC1/ADC2 + DMA（风速/风向）
- RTOS 机制：消息队列、`printfMutex` 互斥锁（在 usart.c 的 printf 重定向中加锁）、栈溢出钩子、任务统计
- 任务参数（栈、优先级、周期、队列深度）集中在 `App/App_Config.h`

## 值得留意的点（设计决策都写在源码注释里）

- **为什么用值拷贝而非共享全局变量**：`Read_Data` 内部有 osDelay 75ms/180ms 会让出 CPU，若 CommTask 此刻读全局变量会拿到「AHT20 已更新、光照还是上一轮」的撕裂数据
- **vTaskDelayUntil 欠账处理**：单轮采集超时（I2C 超时连锁）时主动重置时间锚点，避免调度器连续「追赶」独占 CPU
- 单轮采集约 255ms（AHT20 75ms + BH1750 180ms），故 `READ_TASK_PERIOD_MS` 不可小于该值
- **风速钳位**：4-20mA 传感器零点漂移会出现 -0.1 之类小负值，直接转 `(uint16_t)(x*100)` 会变 65526，上报前钳位到 0
- LoRa 温度取 AHT20 与 BMP280 均值（×100 传输），保持与裸机版上位机解析规则一致
- 传感器驱动与 [[BH1750 光照驱动]]、[[Environment_Collect 环境采集工程]] 同源，风速风向换算逻辑同 [[C8T6_WIFI_Damo 参考工程]]

## 相关

- [[Environment_Collect 环境采集工程]]（裸机前身）· [[STM32F103C8T6_RTOS 工程总览]] · [[LORA 与 ESP01S 无线上报工程]] · [[环境传感器显示系列 ADC-DC01-RS485]]
